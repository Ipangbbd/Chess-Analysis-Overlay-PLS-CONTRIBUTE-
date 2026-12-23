const STOCKFISH_JS_URL = new URL('../vendor/stockfish.js', import.meta.url);
const STOCKFISH_WASM_URL = new URL('../vendor/stockfish.wasm', import.meta.url);
const READY_TIMEOUT_MS = 20000;

function parseInfoLine(line, activeColor) {
  if (!line.startsWith('info ') || !line.includes(' pv ') || !line.includes(' score ')) {
    return null;
  }
  if (line.includes('upperbound') || line.includes('lowerbound')) {
    return null;
  }

  const depth = line.match(/\bdepth\s+(\d+)/);
  const multipv = line.match(/\bmultipv\s+(\d+)/);
  const cp = line.match(/\bscore\s+cp\s+(-?\d+)/);
  const mate = line.match(/\bscore\s+mate\s+(-?\d+)/);
  const pvStart = line.indexOf(' pv ');
  const pv = line.slice(pvStart + 4).trim().split(/\s+/).filter(Boolean);
  const score = mate
    ? { type: 'mate', value: Number(mate[1]) }
    : cp
      ? { type: 'cp', value: Number(cp[1]) }
      : null;

  if (!depth || !score || pv.length === 0) return null;

  const whiteScore = activeColor === 'w'
    ? score
    : { ...score, value: -score.value };
  return {
    depth: Number(depth[1]),
    multipv: multipv ? Number(multipv[1]) : 1,
    score,
    whiteScore,
    pv
  };
}

export function formatWhiteScore(score) {
  if (score.type === 'mate') {
    return `${score.value > 0 ? '+' : '-'}M${Math.abs(score.value)}`;
  }
  const pawns = score.value / 100;
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(1)}`;
}

export class StockfishEngine {
  constructor({ onStatus = () => {}, onUpdate = () => {} } = {}) {
    this.onStatus = onStatus;
    this.onUpdate = onUpdate;
    this.worker = null;
    this.scriptBlobUrl = null;
    this.wasmBlobUrl = null;
    this.readyPromise = null;
    this.readyResolve = null;
    this.readyReject = null;
    this.ready = false;
    this.searchId = 0;
    this.currentSearch = null;
    this.pendingSearch = null;
    this.searching = false;
    this.lines = new Map();
  }

  async start() {
    if (this.ready) return;
    if (this.readyPromise) return this.readyPromise;

    this.onStatus('working', 'Loading the local chess engine…');
    this.readyPromise = this.initialize();
    try {
      await this.readyPromise;
    } catch (error) {
      this.readyPromise = null;
      throw error;
    }
  }

  async initialize() {
    let readyTimer;
    try {
      const [jsResponse, wasmResponse] = await Promise.all([
        fetch(STOCKFISH_JS_URL),
        fetch(STOCKFISH_WASM_URL)
      ]);
      if (!jsResponse.ok) throw new Error(`Could not load the Stockfish worker (${jsResponse.status}).`);
      if (!wasmResponse.ok) throw new Error(`Could not load the Stockfish engine (${wasmResponse.status}).`);

      const [script, wasm] = await Promise.all([
        jsResponse.text(),
        wasmResponse.arrayBuffer()
      ]);
      this.wasmBlobUrl = URL.createObjectURL(new Blob([wasm], { type: 'application/wasm' }));
      this.scriptBlobUrl = URL.createObjectURL(new Blob([script], { type: 'application/javascript' }));
      this.worker = new Worker(`${this.scriptBlobUrl}#${encodeURIComponent(this.wasmBlobUrl)}`);

      const readyPromise = new Promise((resolve, reject) => {
        this.readyResolve = resolve;
        this.readyReject = reject;
        readyTimer = setTimeout(() => reject(new Error('The chess engine did not become ready in time.')), READY_TIMEOUT_MS);
      });

      this.worker.onmessage = (event) => this.handleMessage(event.data);
      this.worker.onerror = (event) => {
        const error = new Error(event.message || 'The chess engine worker failed.');
        this.onStatus('error', error.message);
        if (this.readyReject) this.readyReject(error);
      };

      this.worker.postMessage('uci');
      this.worker.postMessage('setoption name Threads value 1');
      this.worker.postMessage('setoption name Hash value 16');
      this.worker.postMessage('setoption name MultiPV value 3');
      this.worker.postMessage('isready');
      await readyPromise;
      this.ready = true;
      this.onStatus('ready', 'Local Stockfish is ready.');
      if (this.pendingSearch) {
        const request = this.pendingSearch;
        this.pendingSearch = null;
        this.launchSearch(request);
      }
    } catch (error) {
      this.destroy();
      this.onStatus('error', error.message);
      throw error;
    } finally {
      clearTimeout(readyTimer);
    }
  }

  handleMessage(rawData) {
    const text = typeof rawData === 'string' ? rawData : String(rawData || '');
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed === 'readyok') {
        if (this.readyResolve) {
          this.readyResolve();
          this.readyResolve = null;
          this.readyReject = null;
        }
        return;
      }
      if (trimmed.startsWith('info ')) {
        if (this.pendingSearch || !this.currentSearch) continue;
        const parsed = parseInfoLine(trimmed, this.currentSearch.activeColor);
        if (!parsed) continue;
        this.lines.set(parsed.multipv, parsed);
        this.onUpdate({
          searchId: this.currentSearch.id,
          fen: this.currentSearch.fen,
          lines: Array.from(this.lines.values()).sort((a, b) => a.multipv - b.multipv)
        });
        continue;
      }
      if (trimmed.startsWith('bestmove ')) {
        this.searching = false;
        if (this.pendingSearch) {
          const request = this.pendingSearch;
          this.pendingSearch = null;
          this.launchSearch(request);
          continue;
        }
        const depth = Math.max(0, ...Array.from(this.lines.values(), (line) => line.depth));
        if (depth > 0) this.onStatus('ready', `Analysis complete at depth ${depth}.`);
      }
    }
  }

  analyze(fen, activeColor) {
    const request = {
      id: ++this.searchId,
      fen,
      activeColor
    };
    if (!this.ready) {
      this.pendingSearch = request;
    } else if (this.searching) {
      this.pendingSearch = request;
      this.worker.postMessage('stop');
    } else {
      this.launchSearch(request);
    }
    return request.id;
  }

  launchSearch(request) {
    this.currentSearch = request;
    this.lines.clear();
    this.worker.postMessage(`position fen ${request.fen}`);
    this.worker.postMessage('go depth 14');
    this.searching = true;
    this.onStatus('working', 'Analyzing the confirmed FEN locally…');
  }

  destroy() {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    if (this.scriptBlobUrl) {
      URL.revokeObjectURL(this.scriptBlobUrl);
      this.scriptBlobUrl = null;
    }
    if (this.wasmBlobUrl) {
      URL.revokeObjectURL(this.wasmBlobUrl);
      this.wasmBlobUrl = null;
    }
    this.pendingSearch = null;
    this.currentSearch = null;
    this.searching = false;
    this.ready = false;
  }
}
