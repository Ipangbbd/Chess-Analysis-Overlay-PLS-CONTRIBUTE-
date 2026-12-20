/**
 * Hybrid Analysis Engine Bridge:
 *  - Local single-threaded Stockfish WASM via MV3 Blob Web Worker
 *  - Parallel Lichess Cloud Eval fast-path (400ms timeout)
 *  - Pure Win% probability math & move-quality classifier
 *
 * Exposes window.EngineBridge and window.EvalMath.
 */
(function (root) {
  'use strict';

  const CLOUD_EVAL_ENDPOINT = 'https://lichess.org/api/cloud-eval';
  const CLOUD_TIMEOUT_MS = 400;
  const WIN_PROB_COEFF = -0.00368208;

  const MOVE_GRADES = {
    BEST: { key: 'BEST', label: 'Best', icon: '★', color: '#22c55e' },
    EXCELLENT: { key: 'EXCELLENT', label: 'Excellent', icon: '!', color: '#10b981' },
    GOOD: { key: 'GOOD', label: 'Good', icon: '✓', color: '#3b82f6' },
    INACCURACY: { key: 'INACCURACY', label: 'Inaccuracy', icon: '?!', color: '#eab308' },
    MISTAKE: { key: 'MISTAKE', label: 'Mistake', icon: '?', color: '#f97316' },
    BLUNDER: { key: 'BLUNDER', label: 'Blunder', icon: '??', color: '#ef4444' }
  };

  /**
   * Convert centipawn score to Win% probability in [0, 100].
   * @param {number} cp Centipawns from the perspective being measured.
   * @returns {number}
   */
  function cpToWinPercent(cp) {
    const raw = 50 + 50 * (2 / (1 + Math.exp(WIN_PROB_COEFF * cp)) - 1);
    return Math.max(0, Math.min(100, raw));
  }

  /**
   * Convert a normalized score object ({ type: 'cp'|'mate', value: number }) to Win%.
   * @param {{ type: 'cp'|'mate', value: number }} score
   * @returns {number}
   */
  function scoreToWinPercent(score) {
    if (!score) return 50;
    if (score.type === 'mate') {
      return score.value > 0 ? 100 : 0;
    }
    return cpToWinPercent(score.value);
  }

  /**
   * Format a White-relative score for display in HUD / eval bar.
   * @param {{ type: 'cp'|'mate', value: number }} whiteScore
   * @returns {string}
   */
  function formatScore(whiteScore) {
    if (!whiteScore) return '0.0';
    if (whiteScore.type === 'mate') {
      const sign = whiteScore.value > 0 ? '+' : '-';
      return `${sign}M${Math.abs(whiteScore.value)}`;
    }
    const pawns = whiteScore.value / 100;
    const sign = pawns > 0 ? '+' : '';
    return `${sign}${pawns.toFixed(1)}`;
  }

  /**
   * Format a mover-relative or White-relative score as a pill label (e.g. "68%" or "M4").
   * @param {{ type: 'cp'|'mate', value: number }} score
   * @returns {string}
   */
  function formatPillLabel(score) {
    if (!score) return '50%';
    if (score.type === 'mate') {
      return score.value > 0 ? `M${score.value}` : `-M${Math.abs(score.value)}`;
    }
    return `${Math.round(cpToWinPercent(score.value))}%`;
  }

  /**
   * Convert a side-to-move UCI score into a White-relative score.
   * @param {{ type: 'cp'|'mate', value: number }} score
   * @param {'w'|'b'} activeColor
   * @returns {{ type: 'cp'|'mate', value: number }}
   */
  function toWhiteRelative(score, activeColor) {
    if (!score) return { type: 'cp', value: 0 };
    if (activeColor === 'w') return { type: score.type, value: score.value };
    return { type: score.type, value: score.value === 0 ? 0 : -score.value };
  }

  /**
   * Compute adaptive movetime (300ms-800ms) for ELO-calibrated mode.
   * @param {number} elo
   * @returns {number}
   */
  function eloToMoveTimeMs(elo) {
    const clamped = Math.max(1000, Math.min(2800, Number(elo) || 1600));
    const ratio = (clamped - 1000) / (2800 - 1000);
    return Math.round(300 + ratio * 500);
  }

  /**
   * Classify a played move by comparing Win% before vs after from the mover's perspective.
   * @param {object} params
   * @param {number} params.winBefore Mover's Win% of best line before move.
   * @param {number} params.winAfter Mover's Win% after move.
   * @param {boolean} [params.matchedBestMove] True if played move matched previous MultiPV 1.
   * @returns {{ key: string, label: string, icon: string, color: string, deltaW: number }}
   */
  function classifyMove({ winBefore, winAfter, matchedBestMove = false }) {
    const deltaW = winBefore - winAfter;
    let grade;
    if (matchedBestMove || deltaW <= 0) {
      grade = MOVE_GRADES.BEST;
    } else if (deltaW <= 2) {
      grade = MOVE_GRADES.EXCELLENT;
    } else if (deltaW <= 5) {
      grade = MOVE_GRADES.GOOD;
    } else if (deltaW <= 10) {
      grade = MOVE_GRADES.INACCURACY;
    } else if (deltaW <= 20) {
      grade = MOVE_GRADES.MISTAKE;
    } else {
      grade = MOVE_GRADES.BLUNDER;
    }
    return { ...grade, deltaW };
  }

  /**
   * Parse a single UCI "info ..." output line.
   * Returns null for non-score/non-pv lines.
   */
  function parseUciInfoLine(line, activeColor) {
    if (!line || !line.startsWith('info ')) return null;
    if (!line.includes(' pv ') || !line.includes(' score ')) return null;
    if (line.includes('upperbound') || line.includes('lowerbound')) return null;

    const depthMatch = line.match(/\bdepth\s+(\d+)/);
    const multiPvMatch = line.match(/\bmultipv\s+(\d+)/);
    const cpMatch = line.match(/\bscore\s+cp\s+(-?\d+)/);
    const mateMatch = line.match(/\bscore\s+mate\s+(-?\d+)/);
    const pvIndex = line.indexOf(' pv ');

    if (!depthMatch || pvIndex === -1) return null;
    const pvMoves = line.slice(pvIndex + 4).trim().split(/\s+/).filter(Boolean);
    if (pvMoves.length === 0) return null;

    let moverScore = null;
    if (mateMatch) {
      moverScore = { type: 'mate', value: parseInt(mateMatch[1], 10) };
    } else if (cpMatch) {
      moverScore = { type: 'cp', value: parseInt(cpMatch[1], 10) };
    } else {
      return null;
    }

    const whiteScore = toWhiteRelative(moverScore, activeColor);
    const moverWinPct = scoreToWinPercent(moverScore);
    const whiteWinPct = scoreToWinPercent(whiteScore);

    return {
      depth: parseInt(depthMatch[1], 10),
      multipv: multiPvMatch ? parseInt(multiPvMatch[1], 10) : 1,
      score: moverScore,
      whiteScore,
      moverWinPct,
      whiteWinPct,
      pv: pvMoves,
      source: 'LOCAL'
    };
  }

  /**
   * Parse Lichess Cloud Eval JSON into normalized lines.
   */
  function parseCloudEvalResponse(data, activeColor) {
    if (!data || !Array.isArray(data.pvs) || data.pvs.length === 0) return null;
    const depth = typeof data.depth === 'number' ? data.depth : 0;

    const lines = data.pvs.slice(0, 3).map((pvObj, idx) => {
      const pvMoves = typeof pvObj.moves === 'string'
        ? pvObj.moves.trim().split(/\s+/).filter(Boolean)
        : [];
      let whiteScore;
      if (typeof pvObj.mate === 'number') {
        whiteScore = { type: 'mate', value: pvObj.mate };
      } else {
        whiteScore = { type: 'cp', value: typeof pvObj.cp === 'number' ? pvObj.cp : 0 };
      }
      const moverScore = toWhiteRelative(whiteScore, activeColor);
      return {
        depth,
        multipv: idx + 1,
        score: moverScore,
        whiteScore,
        moverWinPct: scoreToWinPercent(moverScore),
        whiteWinPct: scoreToWinPercent(whiteScore),
        pv: pvMoves,
        source: 'CLOUD'
      };
    }).filter((l) => l.pv.length > 0);

    if (lines.length === 0) return null;
    return { depth, lines, source: 'CLOUD' };
  }

  /**
   * Manages the hybrid Stockfish WASM Blob Worker and Lichess Cloud Eval requests.
   */
  class EngineBridge {
    constructor(options = {}) {
      this.onUpdate = typeof options.onUpdate === 'function' ? options.onUpdate : () => {};
      this.onStatus = typeof options.onStatus === 'function' ? options.onStatus : () => {};

      this.worker = null;
      this.blobUrl = null;
      this.wasmBlobUrl = null;
      this.watchdogTimer = null;
      this.ready = false;
      this.initializing = false;
      this.receivedInfoForSearch = false;
      this.restartCount = 0;
      this.unavailableReason = null;

      this.multiPv = 3;
      this.currentSearchId = 0;
      this.activeFen = null;
      this.activeColor = 'w';
      this.activeLines = new Map();
      this.localMaxDepth = 0;
      this.cloudAppliedForSearch = 0;
      this.cloudAbortController = null;

      this.settings = {
        mode: 'max', // 'max' | 'elo'
        depth: 16,
        elo: 1600,
        useCloudCache: true,
        arrowCount: 3
      };

      this._initWorker();
    }

    async _initWorker() {
      if (this.initializing) return;
      if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.getURL) {
        this.unavailableReason = 'EXTENSION_CONTEXT_UNAVAILABLE';
        this.onStatus('CLOUD_ONLY', this.unavailableReason);
        return;
      }

      this.initializing = true;
      try {
        const jsUrl = chrome.runtime.getURL('lib/stockfish.js');
        const wasmUrl = chrome.runtime.getURL('lib/stockfish.wasm');

        // Fetch extension assets from the content script context, then construct
        // same-origin Blob URLs so the Worker never hits page CSP/CORS blocking
        // importScripts("chrome-extension://...") or cross-origin WASM fetch.
        const [jsRes, wasmRes] = await Promise.all([fetch(jsUrl), fetch(wasmUrl)]);
        if (!jsRes.ok) throw new Error(`Failed to load stockfish.js (${jsRes.status})`);
        if (!wasmRes.ok) throw new Error(`Failed to load stockfish.wasm (${wasmRes.status})`);

        const [jsCode, wasmBytes] = await Promise.all([jsRes.text(), wasmRes.arrayBuffer()]);

        this.wasmBlobUrl = URL.createObjectURL(new Blob([wasmBytes], { type: 'application/wasm' }));
        this.blobUrl = URL.createObjectURL(new Blob([jsCode], { type: 'application/javascript' }));

        // stockfish-nnue-16-single.js reads the WASM binary URL from location.hash
        const workerUrl = `${this.blobUrl}#${encodeURIComponent(this.wasmBlobUrl)}`;
        this.worker = new Worker(workerUrl);

        this.worker.onmessage = (event) => this._handleWorkerMessage(event.data);
        this.worker.onerror = (err) => {
          this.ready = false;
          this.unavailableReason = err && err.message ? err.message : 'WORKER_INIT_FAILED';
          this.onStatus('WORKER_ERROR', this.unavailableReason);
        };

        this._send('uci');
        this._send(`setoption name MultiPV value ${this.multiPv}`);
        this._send('setoption name Threads value 1');
        this._send('setoption name Hash value 32');
        this._send('isready');
      } catch (err) {
        this.ready = false;
        this.unavailableReason = err && err.message ? err.message : 'WORKER_CREATE_FAILED';
        this.onStatus('WORKER_ERROR', this.unavailableReason);
      } finally {
        this.initializing = false;
      }
    }

    _send(command) {
      if (this.worker) {
        this.worker.postMessage(command);
      }
    }

    _handleWorkerMessage(rawData) {
      const text = typeof rawData === 'string' ? rawData : String(rawData || '');
      const lines = text.split(/\r?\n/);

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;

        if (trimmed === 'readyok') {
          this.ready = true;
          this.unavailableReason = null;
          this.onStatus('READY', 'Local Stockfish ready');
          if (this.activeFen && this.cloudAppliedForSearch !== this.currentSearchId) {
            this._startLocalSearch(this.activeFen);
          }
          continue;
        }

        if (trimmed.startsWith('info ')) {
          if (this.cloudAppliedForSearch === this.currentSearchId) {
            continue;
          }
          const parsed = parseUciInfoLine(trimmed, this.activeColor);
          if (!parsed) continue;

          this.receivedInfoForSearch = true;
          if (parsed.depth > this.localMaxDepth) {
            this.localMaxDepth = parsed.depth;
          }
          this.activeLines.set(parsed.multipv, parsed);
          this._emitCurrentLines('LOCAL', false);
          continue;
        }

        if (trimmed.startsWith('bestmove ')) {
          this._clearWatchdog();
          if (this.cloudAppliedForSearch !== this.currentSearchId) {
            this._emitCurrentLines('LOCAL', true);
          }
        }
      }
    }

    _emitCurrentLines(source, isFinal) {
      const sorted = Array.from(this.activeLines.values())
        .sort((a, b) => a.multipv - b.multipv);

      if (sorted.length === 0) return;

      this.onUpdate({
        searchId: this.currentSearchId,
        fen: this.activeFen,
        activeColor: this.activeColor,
        depth: sorted[0].depth,
        source,
        isFinal,
        lines: sorted
      });
    }

    updateSettings(partialSettings) {
      this.settings = { ...this.settings, ...partialSettings };
      if (this.ready) {
        this._applyStrengthOptions();
      }
    }

    _applyStrengthOptions() {
      this._send(`setoption name MultiPV value ${this.multiPv}`);
      if (this.settings.mode === 'elo') {
        const elo = Math.max(1000, Math.min(2800, Number(this.settings.elo) || 1600));
        this._send('setoption name UCI_LimitStrength value true');
        this._send(`setoption name UCI_Elo value ${elo}`);
      } else {
        this._send('setoption name UCI_LimitStrength value false');
      }
    }

    _clearWatchdog() {
      if (this.watchdogTimer) {
        clearTimeout(this.watchdogTimer);
        this.watchdogTimer = null;
      }
    }

    _armWatchdog(timeoutMs) {
      this._clearWatchdog();
      const searchId = this.currentSearchId;
      this.watchdogTimer = setTimeout(() => {
        if (searchId !== this.currentSearchId) return;
        if (!this.receivedInfoForSearch && this.restartCount < 3) {
          // Worker silently stalled after several games — hard restart it automatically
          this.restartCount += 1;
          this.onStatus('WORKER_RESTART', `Auto-restarting engine (#${this.restartCount})`);
          this.restart();
          return;
        }
        if (this.ready && this.worker) {
          this._send('stop');
        }
      }, timeoutMs);
    }

    /**
     * Notify engine that a new game started so the transposition hash is flushed once.
     */
    newGame() {
      this.restartCount = 0;
      if (this.ready && this.worker) {
        this._send('stop');
        this._send('ucinewgame');
        this._send('isready');
      }
    }

    /**
     * Hard-restart the Blob Web Worker (used by auto-recovery and manual refresh button).
     */
    restart() {
      const fenToResume = this.activeFen;
      this.destroy();
      this.activeFen = fenToResume;
      this.cloudAppliedForSearch = 0;
      this.receivedInfoForSearch = false;
      this._initWorker();
    }

    stop() {
      this._clearWatchdog();
      if (this.cloudAbortController) {
        this.cloudAbortController.abort();
        this.cloudAbortController = null;
      }
      if (this.ready && this.worker) {
        this._send('stop');
      }
    }

    _startLocalSearch(fen) {
      if (!this.ready || !this.worker) return;
      this._clearWatchdog();
      this._send('stop');
      this._applyStrengthOptions();
      this._send(`position fen ${fen}`);

      if (this.settings.mode === 'elo') {
        const moveTime = eloToMoveTimeMs(this.settings.elo);
        this._send(`go movetime ${moveTime}`);
        this._armWatchdog(moveTime + 5000);
      } else {
        const depth = Math.max(1, Math.min(24, Number(this.settings.depth) || 16));
        this._send(`go depth ${depth}`);
        this._armWatchdog(15000 + Math.max(0, depth - 10) * 1500);
      }
    }

    async _queryCloudEval(fen, activeColor, searchId) {
      if (this.cloudAbortController) {
        this.cloudAbortController.abort();
      }
      const controller = new AbortController();
      this.cloudAbortController = controller;
      const timer = setTimeout(() => controller.abort(), CLOUD_TIMEOUT_MS);

      try {
        const url = `${CLOUD_EVAL_ENDPOINT}?fen=${encodeURIComponent(fen)}&multiPv=3`;
        const response = await fetch(url, {
          method: 'GET',
          signal: controller.signal,
          headers: { Accept: 'application/json' }
        });

        if (!response.ok) return;
        const data = await response.json();
        if (searchId !== this.currentSearchId) return;

        const parsed = parseCloudEvalResponse(data, activeColor);
        if (!parsed) return;

        if (parsed.depth > this.localMaxDepth || this.activeLines.size === 0) {
          this.cloudAppliedForSearch = searchId;
          this.activeLines.clear();
          for (const line of parsed.lines) {
            this.activeLines.set(line.multipv, line);
          }
          if (this.ready && this.worker) {
            this._send('stop');
          }
          this._emitCurrentLines('CLOUD', true);
        }
      } catch (_err) {
        // Timeout, abort, or network failure falls back silently to local Stockfish
      } finally {
        clearTimeout(timer);
        if (this.cloudAbortController === controller) {
          this.cloudAbortController = null;
        }
      }
    }

    /**
     * Begin analyzing a FEN string using Cloud Eval fast-path (when applicable) + local Stockfish.
     * @param {string} fen Validated FEN string.
     */
    analyze(fen) {
      if (!fen || typeof fen !== 'string') return;
      const parts = fen.trim().split(/\s+/);
      const activeColor = parts[1] === 'b' ? 'b' : 'w';

      this.currentSearchId += 1;
      const searchId = this.currentSearchId;

      this.activeFen = fen;
      this.activeColor = activeColor;
      this.activeLines.clear();
      this.localMaxDepth = 0;
      this.cloudAppliedForSearch = 0;
      this.receivedInfoForSearch = false;

      if (this.settings.useCloudCache && this.settings.mode === 'max') {
        this._queryCloudEval(fen, activeColor, searchId);
      }

      if (this.ready) {
        this._startLocalSearch(fen);
      } else if (!this.initializing && !this.worker) {
        this._initWorker();
      }
    }

    destroy() {
      this.stop();
      if (this.worker) {
        this.worker.terminate();
        this.worker = null;
      }
      if (this.blobUrl) {
        URL.revokeObjectURL(this.blobUrl);
        this.blobUrl = null;
      }
      if (this.wasmBlobUrl) {
        URL.revokeObjectURL(this.wasmBlobUrl);
        this.wasmBlobUrl = null;
      }
      this.ready = false;
    }
  }

  root.EvalMath = {
    cpToWinPercent,
    scoreToWinPercent,
    formatScore,
    formatPillLabel,
    toWhiteRelative,
    classifyMove,
    eloToMoveTimeMs,
    MOVE_GRADES
  };
  root.EngineBridge = EngineBridge;
})(typeof window !== 'undefined' ? window : globalThis);
