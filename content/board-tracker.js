/**
 * Site-Specific DOM Scraper & Chess State Machine.
 * Supports Lichess (cg-board) and Chess.com (wc-chess-board / .board).
 * Infers active turn, tracks castling rights, detects en passant targets,
 * debounces DOM mutations (120ms), and validates FENs via chess.js.
 *
 * Exposes window.BoardTracker.
 */
(function (root) {
  'use strict';

  const STARTING_PLACEMENT = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';
  const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  const DEBOUNCE_MS = 120;

  const LICHESS_PIECE_MAP = {
    pawn: 'p',
    knight: 'n',
    bishop: 'b',
    rook: 'r',
    queen: 'q',
    king: 'k'
  };

  function getChessCtor() {
    if (typeof root.Chess === 'function') return root.Chess;
    if (root.chess && typeof root.chess.Chess === 'function') return root.chess.Chess;
    return null;
  }

  function coordsToSquare(fileIdx, rankIdx) {
    if (fileIdx < 0 || fileIdx > 7 || rankIdx < 0 || rankIdx > 7) return null;
    return FILES[fileIdx] + String(rankIdx + 1);
  }

  function parseTransformXY(element) {
    const inline = element.style && element.style.transform ? element.style.transform : '';
    const computed = inline || (root.getComputedStyle ? root.getComputedStyle(element).transform : '');
    if (!computed || computed === 'none') return { x: 0, y: 0 };

    const translateMatch = computed.match(/translate(?:3d)?\(\s*(-?[\d.]+)px\s*,\s*(-?[\d.]+)px/);
    if (translateMatch) {
      return {
        x: parseFloat(translateMatch[1]),
        y: parseFloat(translateMatch[2])
      };
    }

    const matrixMatch = computed.match(/matrix\(\s*[^,]+,\s*[^,]+,\s*[^,]+,\s*[^,]+,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\)/);
    if (matrixMatch) {
      return {
        x: parseFloat(matrixMatch[1]),
        y: parseFloat(matrixMatch[2])
      };
    }

    return null;
  }

  function buildPlacementFromGrid(grid) {
    const rows = [];
    for (let rank = 7; rank >= 0; rank--) {
      let empty = 0;
      let rowStr = '';
      for (let file = 0; file < 8; file++) {
        const piece = grid[rank][file];
        if (!piece) {
          empty += 1;
        } else {
          if (empty > 0) {
            rowStr += String(empty);
            empty = 0;
          }
          rowStr += piece;
        }
      }
      if (empty > 0) rowStr += String(empty);
      rows.push(rowStr);
    }
    return rows.join('/');
  }

  function countPieces(grid) {
    let total = 0;
    let whiteKings = 0;
    let blackKings = 0;
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const p = grid[r][f];
        if (!p) continue;
        total += 1;
        if (p === 'K') whiteKings += 1;
        if (p === 'k') blackKings += 1;
      }
    }
    return { total, whiteKings, blackKings };
  }

  function getPieceAt(grid, sq) {
    if (!sq || sq.length !== 2) return null;
    const f = FILES.indexOf(sq[0]);
    const r = parseInt(sq[1], 10) - 1;
    if (f < 0 || f > 7 || r < 0 || r > 7) return null;
    return grid[r][f];
  }

  function isWhitePiece(pieceChar) {
    return Boolean(pieceChar) && pieceChar === pieceChar.toUpperCase();
  }

  function pickLargestVisible(elements) {
    let best = null;
    let bestArea = 0;
    for (const el of elements) {
      const rect = el.getBoundingClientRect();
      if (!rect || rect.width < 100 || rect.height < 100) continue;
      const area = rect.width * rect.height;
      if (area > bestArea) {
        bestArea = area;
        best = el;
      }
    }
    return best;
  }

  // --- Lichess Adapter ---
  const LichessAdapter = {
    name: 'lichess',
    findBoard() {
      const board = pickLargestVisible(document.querySelectorAll('cg-board'));
      if (!board) return null;
      const wrap = board.closest('.cg-wrap') || board.parentElement;
      return {
        boardEl: board,
        containerEl: wrap || board,
        adapter: this
      };
    },
    isFlipped(boardEl, containerEl) {
      if (containerEl && containerEl.classList.contains('orientation-black')) return true;
      if (boardEl.closest('.orientation-black')) return true;
      return false;
    },
    scrape(boardEl, containerEl) {
      // Skip transient drag/animation states so mid-flight pieces never corrupt the FEN
      if (boardEl.querySelector('piece.dragging, piece.anim, piece.ghost')) {
        return { transient: true };
      }

      const rect = boardEl.getBoundingClientRect();
      if (!rect || rect.width < 32 || rect.height < 32) return null;
      const sqSize = rect.width / 8;
      const flipped = this.isFlipped(boardEl, containerEl);

      const grid = Array.from({ length: 8 }, () => Array(8).fill(null));
      const pieceEls = boardEl.querySelectorAll('piece');

      for (const el of pieceEls) {
        if (el.classList.contains('ghost') || el.classList.contains('dragging')) continue;
        if (el.style && el.style.visibility === 'hidden') continue;

        const isWhite = el.classList.contains('white');
        const isBlack = el.classList.contains('black');
        if (!isWhite && !isBlack) continue;

        let role = null;
        for (const key of Object.keys(LICHESS_PIECE_MAP)) {
          if (el.classList.contains(key)) {
            role = LICHESS_PIECE_MAP[key];
            break;
          }
        }
        if (!role) continue;

        const xy = parseTransformXY(el);
        if (!xy) continue;

        const col = Math.round(xy.x / sqSize);
        const row = Math.round(xy.y / sqSize);
        if (col < 0 || col > 7 || row < 0 || row > 7) continue;

        const fileIdx = flipped ? 7 - col : col;
        const rankIdx = flipped ? row : 7 - row;
        grid[rankIdx][fileIdx] = isWhite ? role.toUpperCase() : role;
      }

      const lastMoveEls = boardEl.querySelectorAll('square.last-move');
      const highlightSquares = [];
      for (const sqEl of lastMoveEls) {
        const xy = parseTransformXY(sqEl);
        if (!xy) continue;
        const col = Math.round(xy.x / sqSize);
        const row = Math.round(xy.y / sqSize);
        if (col < 0 || col > 7 || row < 0 || row > 7) continue;
        const fileIdx = flipped ? 7 - col : col;
        const rankIdx = flipped ? row : 7 - row;
        const sq = coordsToSquare(fileIdx, rankIdx);
        if (sq && !highlightSquares.includes(sq)) highlightSquares.push(sq);
      }

      return { grid, flipped, highlightSquares };
    }
  };

  // --- Chess.com Adapter ---
  const ChessComAdapter = {
    name: 'chesscom',
    findBoard() {
      const candidates = [
        ...document.querySelectorAll('wc-chess-board'),
        ...document.querySelectorAll('chess-board'),
        ...document.querySelectorAll('.board')
      ];
      const board = pickLargestVisible(candidates);
      if (!board) return null;
      return {
        boardEl: board,
        containerEl: board,
        adapter: this
      };
    },
    isFlipped(boardEl, containerEl) {
      if (boardEl.classList.contains('flipped')) return true;
      if (containerEl && containerEl.classList.contains('flipped')) return true;
      if (boardEl.closest('.flipped')) return true;
      return false;
    },
    _parseSquareClass(el) {
      for (const cls of el.classList) {
        const match = cls.match(/^square-([1-8])([1-8])$/);
        if (match) {
          const fileIdx = parseInt(match[1], 10) - 1;
          const rankIdx = parseInt(match[2], 10) - 1;
          return { fileIdx, rankIdx, sq: coordsToSquare(fileIdx, rankIdx) };
        }
      }
      return null;
    },
    _parsePieceCode(el) {
      for (const cls of el.classList) {
        const match = cls.match(/^([wb])([pnbrqk])$/);
        if (match) {
          return match[1] === 'w' ? match[2].toUpperCase() : match[2];
        }
      }
      return null;
    },
    scrape(boardEl, containerEl) {
      // Skip while a piece is being dragged/hovered with the cursor so a missing
      // or mid-flight piece never emits a corrupted FEN in bullet games.
      if (boardEl.querySelector('.piece.dragging, .dragging')) {
        return { transient: true };
      }

      const flipped = this.isFlipped(boardEl, containerEl);
      const grid = Array.from({ length: 8 }, () => Array(8).fill(null));
      const pieceEls = boardEl.querySelectorAll('.piece');

      for (const el of pieceEls) {
        if (el.style && el.style.visibility === 'hidden') continue;
        const piece = this._parsePieceCode(el);
        const pos = this._parseSquareClass(el);
        if (!piece || !pos) continue;
        grid[pos.rankIdx][pos.fileIdx] = piece;
      }

      const highlightEls = boardEl.querySelectorAll('.highlight');
      const highlightSquares = [];
      for (const hEl of highlightEls) {
        // Ignore hover/premove/selected/check/hint highlights so cursor activity
        // cannot corrupt last-move detection or flip the inferred turn.
        const clsText = hEl.className || '';
        if (/\b(hover|hint|premove|selected|check|test-highlight|arrow)\b/i.test(clsText)) {
          continue;
        }
        const pos = this._parseSquareClass(hEl);
        if (pos && pos.sq && !highlightSquares.includes(pos.sq)) {
          highlightSquares.push(pos.sq);
        }
      }

      return { grid, flipped, highlightSquares };
    }
  };

  // --- Universal / 247chess / Generic Adapter ---
  const UNICODE_PIECE_MAP = {
    '♔': 'K', '♕': 'Q', '♖': 'R', '♗': 'B', '♘': 'N', '♙': 'P',
    '♚': 'k', '♛': 'q', '♜': 'r', '♝': 'b', '♞': 'n', '♟': 'p'
  };

  function parsePieceFromTextOrAttrs(el) {
    if (!el) return null;

    // 1. data-piece / data-type
    const dataPiece = el.getAttribute && (el.getAttribute('data-piece') || el.getAttribute('data-role'));
    if (dataPiece) {
      const m = dataPiece.trim().match(/^([wb])[_-]?([pnbrqk])$/i);
      if (m) return m[1].toLowerCase() === 'w' ? m[2].toUpperCase() : m[2].toLowerCase();
    }

    // 2. Class name like wp, bk, wP, white-pawn, black_queen
    const cls = typeof el.className === 'string' ? el.className : '';
    const shortMatch = cls.match(/\b([wb])([pnbrqk])\b/);
    if (shortMatch) {
      return shortMatch[1] === 'w' ? shortMatch[2].toUpperCase() : shortMatch[2];
    }
    const longMatch = cls.match(/\b(white|black)[_-]?(pawn|knight|bishop|rook|queen|king)\b/i);
    if (longMatch) {
      const role = LICHESS_PIECE_MAP[longMatch[2].toLowerCase()];
      return longMatch[1].toLowerCase() === 'white' ? role.toUpperCase() : role;
    }

    // 3. <img> src / alt filename (common on 247chess, chessgames, etc.)
    const img = el.tagName === 'IMG' ? el : (el.querySelector && el.querySelector('img'));
    if (img) {
      const src = `${img.getAttribute('src') || ''} ${img.getAttribute('alt') || ''}`;
      const imgShort = src.match(/(?:^|[^a-zA-Z])([wb])[_-]?([PNBRQKpnbrqk])(?:\.(?:png|svg|gif|webp)|[^a-zA-Z]|$)/);
      if (imgShort) {
        return imgShort[1].toLowerCase() === 'w' ? imgShort[2].toUpperCase() : imgShort[2].toLowerCase();
      }
      const imgLong = src.match(/(white|black)[_-]?(pawn|knight|bishop|rook|queen|king)/i);
      if (imgLong) {
        const role = LICHESS_PIECE_MAP[imgLong[2].toLowerCase()];
        return imgLong[1].toLowerCase() === 'white' ? role.toUpperCase() : role;
      }
    }

    // 4. Unicode chess piece character
    const text = (el.textContent || '').trim();
    if (text.length === 1 && UNICODE_PIECE_MAP[text]) {
      return UNICODE_PIECE_MAP[text];
    }

    return null;
  }

  function parseSquareFromEl(el, rect, flipped) {
    if (!el) return null;
    const dataSq = el.getAttribute && (el.getAttribute('data-square') || el.getAttribute('data-coord'));
    if (dataSq && /^[a-h][1-8]$/i.test(dataSq.trim())) {
      const s = dataSq.trim().toLowerCase();
      return { fileIdx: FILES.indexOf(s[0]), rankIdx: parseInt(s[1], 10) - 1, sq: s };
    }

    const cls = typeof el.className === 'string' ? el.className : '';
    const numSq = cls.match(/\bsquare-([1-8])([1-8])\b/);
    if (numSq) {
      const fileIdx = parseInt(numSq[1], 10) - 1;
      const rankIdx = parseInt(numSq[2], 10) - 1;
      return { fileIdx, rankIdx, sq: coordsToSquare(fileIdx, rankIdx) };
    }
    const algSq = cls.match(/\b(?:square[-_]|sq[-_])?([a-h][1-8])\b/i);
    if (algSq) {
      const s = algSq[1].toLowerCase();
      return { fileIdx: FILES.indexOf(s[0]), rankIdx: parseInt(s[1], 10) - 1, sq: s };
    }

    if (rect && rect.width >= 100 && rect.height >= 100) {
      const elRect = el.getBoundingClientRect();
      if (elRect.width > 0 && elRect.height > 0) {
        const cx = elRect.left + elRect.width / 2 - rect.left;
        const cy = elRect.top + elRect.height / 2 - rect.top;
        const col = Math.floor((cx / rect.width) * 8);
        const row = Math.floor((cy / rect.height) * 8);
        if (col >= 0 && col <= 7 && row >= 0 && row <= 7) {
          const fileIdx = flipped ? 7 - col : col;
          const rankIdx = flipped ? row : 7 - row;
          return { fileIdx, rankIdx, sq: coordsToSquare(fileIdx, rankIdx) };
        }
      }
    }

    return null;
  }

  const GenericAdapter = {
    name: 'generic',
    _looksLikeBoard(el) {
      if (!el) return false;
      const rect = el.getBoundingClientRect();
      if (!rect || rect.width < 160 || rect.height < 160) return false;
      const ratio = rect.width / rect.height;
      if (ratio < 0.72 || ratio > 1.38) return false;

      // Require evidence of chess squares or pieces
      const sqCount = el.querySelectorAll('[data-square], [data-coord], .square').length;
      if (sqCount >= 64) return true;
      const pieceCount = el.querySelectorAll('[data-piece], .piece, img[src*="king" i], img[src*="pawn" i], img[src*="wk" i], img[src*="bk" i]').length;
      if (pieceCount >= 2) return true;
      return false;
    },
    findBoard() {
      const selectors = [
        '[data-board]',
        '.chessboard',
        '.chess-board',
        '#board',
        '#chessboard',
        '#chess-board',
        '.board-layout-chessboard',
        '.game-board',
        'table.chess',
        'div[class*="chessboard" i]',
        'div[class*="chess-board" i]'
      ];
      const candidates = [];
      for (const sel of selectors) {
        try {
          for (const el of document.querySelectorAll(sel)) {
            if (this._looksLikeBoard(el)) candidates.push(el);
          }
        } catch (_err) {
          // Ignore selector quirks
        }
      }
      const board = pickLargestVisible(candidates);
      if (!board) return null;
      const hostName = (location && location.hostname) ? location.hostname : '';
      return {
        boardEl: board,
        containerEl: board,
        adapter: {
          ...this,
          name: /247chess/i.test(hostName) ? '247chess' : 'generic'
        }
      };
    },
    isFlipped(boardEl) {
      const cls = `${boardEl.className || ''} ${boardEl.parentElement ? boardEl.parentElement.className : ''}`;
      return /\b(flipped|orientation-black|black-bottom|reverse)\b/i.test(cls);
    },
    scrape(boardEl) {
      const rect = boardEl.getBoundingClientRect();
      if (!rect || rect.width < 100 || rect.height < 100) return null;
      const flipped = this.isFlipped(boardEl);
      const grid = Array.from({ length: 8 }, () => Array(8).fill(null));
      const highlightSquares = [];

      // First try explicit piece elements
      const pieceNodes = boardEl.querySelectorAll('[data-piece], .piece, img');
      let foundPieces = 0;
      for (const el of pieceNodes) {
        const piece = parsePieceFromTextOrAttrs(el);
        if (!piece) continue;
        const pos = parseSquareFromEl(el, rect, flipped);
        if (!pos) continue;
        grid[pos.rankIdx][pos.fileIdx] = piece;
        foundPieces += 1;
      }

      // Fallback: inspect square cells (supports Unicode chess boards & tables)
      if (foundPieces < 2) {
        const sqNodes = boardEl.querySelectorAll('[data-square], [data-coord], .square, td');
        for (const sqEl of sqNodes) {
          const piece = parsePieceFromTextOrAttrs(sqEl);
          if (!piece) continue;
          const pos = parseSquareFromEl(sqEl, rect, flipped);
          if (!pos) continue;
          grid[pos.rankIdx][pos.fileIdx] = piece;
        }
      }

      const hlNodes = boardEl.querySelectorAll('.last-move, .lastmove, .highlight, [data-highlight="true"]');
      for (const hEl of hlNodes) {
        const clsText = typeof hEl.className === 'string' ? hEl.className : '';
        if (/\b(hover|hint|premove|selected|check)\b/i.test(clsText)) continue;
        const pos = parseSquareFromEl(hEl, rect, flipped);
        if (pos && pos.sq && !highlightSquares.includes(pos.sq)) {
          highlightSquares.push(pos.sq);
        }
      }

      return { grid, flipped, highlightSquares };
    }
  };

  function detectGameOverFromDom(adapterName) {
    const checkModal = (selectors, regex) => {
      for (const sel of selectors) {
        const nodes = document.querySelectorAll(sel);
        for (const node of nodes) {
          const style = root.getComputedStyle ? root.getComputedStyle(node) : null;
          if (style && (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0')) {
            continue;
          }
          const txt = (node.textContent || '').trim();
          if (txt && regex.test(txt)) {
            return txt;
          }
        }
      }
      return null;
    };

    const endRegex = /\b(checkmate|stalemate|game over|you won|you lost|drawn?|resign(?:ed|ation)|time\s*out|aborted|agreement|insufficient material|repetition|victory|defeat)\b/i;

    if (adapterName === 'chesscom') {
      const txt = checkModal([
        '.game-over-modal-content',
        '.game-over-header-component',
        '.board-modal-container .header-title-component',
        '.game-result',
        '[data-cy="game-over-modal"]'
      ], endRegex);
      if (txt) return parseResultLabel(txt);
    }

    if (adapterName === 'lichess') {
      const txt = checkModal([
        '.rcontrols .follow-up',
        '.result-wrap .result',
        '.result-wrap .status',
        '.game__meta .status'
      ], endRegex);
      if (txt) return parseResultLabel(txt);
    }

    const genericTxt = checkModal([
      '.game-over',
      '#game-over',
      '.gameover',
      '.modal-game-over',
      '.end-screen',
      '.result-modal'
    ], endRegex);
    if (genericTxt) return parseResultLabel(genericTxt);

    return null;
  }

  function parseResultLabel(text) {
    if (/you won|victory|white won|1-0/i.test(text)) return { over: true, text, hint: 'win_or_white' };
    if (/you lost|defeat|black won|0-1/i.test(text)) return { over: true, text, hint: 'loss_or_black' };
    if (/stalemate|drawn?|1\/2|repetition|insufficient|agreement/i.test(text)) return { over: true, text, hint: 'draw' };
    return { over: true, text, hint: 'ended' };
  }

  const ADAPTERS = [LichessAdapter, ChessComAdapter, GenericAdapter];

  class BoardTracker {
    constructor(options = {}) {
      this.onChange = typeof options.onChange === 'function' ? options.onChange : () => {};
      this.onBoardFound = typeof options.onBoardFound === 'function' ? options.onBoardFound : () => {};

      this.boardEl = null;
      this.containerEl = null;
      this.adapter = null;

      this.boardObserver = null;
      this.discoveryObserver = null;
      this.pollTimer = null;
      this.debounceTimer = null;

      // Stateful tracking across moves
      this.castling = { K: true, Q: true, k: true, q: true };
      this.lastPlacement = null;
      this.lastActiveColor = 'w';
      this.lastEmittedFen = null;
      this.lastEmittedFlipped = null;
      this.lastEmittedGameOver = false;
      this.lastMove = null; // { from: string | null, to: string | null }
      this.manualTurnOverride = null; // 'w' | 'b' | null
    }

    /**
     * Force full teardown of stale board reference, re-discover board, and emit immediately.
     * Fixes silent stall after several games on SPA sites (Chess.com / Lichess / 247chess).
     */
    forceReattach() {
      if (this.boardObserver) {
        this.boardObserver.disconnect();
        this.boardObserver = null;
      }
      this.boardEl = null;
      this.containerEl = null;
      this.adapter = null;
      this.lastEmittedFen = null;
      this.lastEmittedFlipped = null;
      this.lastEmittedGameOver = false;
      this.manualTurnOverride = null;
      return this._tryAttachBoard();
    }

    start() {
      this._tryAttachBoard();
      if (document.body) {
        this.discoveryObserver = new MutationObserver(() => {
          if (!this.boardEl || !document.contains(this.boardEl)) {
            this._tryAttachBoard();
          }
        });
        this.discoveryObserver.observe(document.body, {
          childList: true,
          subtree: true
        });
      }

      // Lightweight periodic check handles SPA board swaps and transform-only updates
      if (this.pollTimer) clearInterval(this.pollTimer);
      this.pollTimer = setInterval(() => {
        if (!this.boardEl || !document.contains(this.boardEl)) {
          this._tryAttachBoard();
          return;
        }
        const rect = this.boardEl.getBoundingClientRect();
        if (!rect || rect.width < 100) {
          this._tryAttachBoard();
          return;
        }
        this.scanNow(false);
      }, 400);
    }

    _tryAttachBoard() {
      for (const adapter of ADAPTERS) {
        const found = adapter.findBoard();
        if (found) {
          this.boardEl = found.boardEl;
          this.containerEl = found.containerEl;
          this.adapter = found.adapter;
          this.onBoardFound({
            boardEl: this.boardEl,
            containerEl: this.containerEl,
            adapterName: this.adapter.name
          });
          this._observeBoard();
          this.scanNow(true);
          return true;
        }
      }
      return false;
    }

    _isOwnOverlayNode(node) {
      if (!node || node.nodeType !== 1) return false;
      return Boolean(node.closest && node.closest('.cao-svg-overlay, .cao-eval-bar'));
    }

    _observeBoard() {
      if (this.boardObserver) {
        this.boardObserver.disconnect();
      }
      this.boardObserver = new MutationObserver((mutations) => {
        const hasBoardMutation = mutations.some((m) => !this._isOwnOverlayNode(m.target));
        if (hasBoardMutation) {
          this._scheduleScan();
        }
      });
      this.boardObserver.observe(this.boardEl, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class', 'style']
      });

      if (this.containerEl && this.containerEl !== this.boardEl) {
        this.boardObserver.observe(this.containerEl, {
          attributes: true,
          attributeFilter: ['class']
        });
      }
    }

    _scheduleScan() {
      if (this.debounceTimer) clearTimeout(this.debounceTimer);
      this.debounceTimer = setTimeout(() => {
        this.debounceTimer = null;
        this.scanNow(false);
      }, DEBOUNCE_MS);
    }

    setManualTurn(turn) {
      if (turn === 'w' || turn === 'b') {
        this.manualTurnOverride = turn;
      } else {
        this.manualTurnOverride = null;
      }
      this.scanNow(true);
    }

    resetState() {
      this.castling = { K: true, Q: true, k: true, q: true };
      this.manualTurnOverride = null;
      this.lastMove = null;
    }

    _updateCastlingRights(grid, placement) {
      if (placement === STARTING_PLACEMENT) {
        this.castling = { K: true, Q: true, k: true, q: true };
        return;
      }
      if (getPieceAt(grid, 'e1') !== 'K') {
        this.castling.K = false;
        this.castling.Q = false;
      }
      if (getPieceAt(grid, 'h1') !== 'R') this.castling.K = false;
      if (getPieceAt(grid, 'a1') !== 'R') this.castling.Q = false;

      if (getPieceAt(grid, 'e8') !== 'k') {
        this.castling.k = false;
        this.castling.q = false;
      }
      if (getPieceAt(grid, 'h8') !== 'r') this.castling.k = false;
      if (getPieceAt(grid, 'a8') !== 'r') this.castling.q = false;
    }

    _formatCastlingString() {
      let s = '';
      if (this.castling.K) s += 'K';
      if (this.castling.Q) s += 'Q';
      if (this.castling.k) s += 'k';
      if (this.castling.q) s += 'q';
      return s || '-';
    }

    _inferLastMove(grid, highlightSquares) {
      if (!Array.isArray(highlightSquares) || highlightSquares.length < 2) {
        return { from: null, to: null };
      }

      // The destination square currently holds a piece; origin square is typically empty.
      const occupied = [];
      const empty = [];
      for (const sq of highlightSquares) {
        if (getPieceAt(grid, sq)) {
          occupied.push(sq);
        } else {
          empty.push(sq);
        }
      }

      if (occupied.length === 1 && empty.length >= 1) {
        return { from: empty[0], to: occupied[0] };
      }

      // Handle castling or ambiguous highlight order (keep first/last occupied)
      if (occupied.length >= 2) {
        return { from: occupied[0], to: occupied[occupied.length - 1] };
      }

      return { from: null, to: null };
    }

    _inferTurn(grid, lastMove, placement, placementChanged) {
      if (this.manualTurnOverride === 'w' || this.manualTurnOverride === 'b') {
        return this.manualTurnOverride;
      }
      if (placement === STARTING_PLACEMENT) {
        return 'w';
      }
      if (lastMove && lastMove.to) {
        const pieceOnTo = getPieceAt(grid, lastMove.to);
        if (pieceOnTo) {
          return isWhitePiece(pieceOnTo) ? 'b' : 'w';
        }
      }
      // Avoid flipping turn back to White when highlights are momentarily ambiguous
      if (!placementChanged && this.lastActiveColor) {
        return this.lastActiveColor;
      }
      return this.lastActiveColor === 'w' ? 'b' : 'w';
    }

    _detectEnPassant(grid, lastMove) {
      if (!lastMove || !lastMove.from || !lastMove.to) return '-';
      const piece = getPieceAt(grid, lastMove.to);
      if (!piece || piece.toLowerCase() !== 'p') return '-';

      const fromFile = lastMove.from[0];
      const toFile = lastMove.to[0];
      if (fromFile !== toFile) return '-';

      const fromRank = parseInt(lastMove.from[1], 10);
      const toRank = parseInt(lastMove.to[1], 10);

      if (piece === 'P' && fromRank === 2 && toRank === 4) {
        return `${toFile}3`;
      }
      if (piece === 'p' && fromRank === 7 && toRank === 5) {
        return `${toFile}6`;
      }
      return '-';
    }

    _validateFen(fen) {
      const ChessCtor = getChessCtor();
      if (!ChessCtor) return true;
      try {
        // Throws or returns invalid in different chess.js builds
        const game = new ChessCtor(fen);
        return typeof game.fen === 'function';
      } catch (_err) {
        return false;
      }
    }

    _checkGameOver(fen, adapterName) {
      const ChessCtor = getChessCtor();
      if (ChessCtor) {
        try {
          const game = new ChessCtor(fen);
          if (typeof game.in_checkmate === 'function' && game.in_checkmate()) {
            const winner = game.turn() === 'w' ? 'black' : 'white';
            return { over: true, text: 'Checkmate', hint: winner === 'white' ? 'win_or_white' : 'loss_or_black' };
          }
          if (typeof game.in_stalemate === 'function' && game.in_stalemate()) {
            return { over: true, text: 'Stalemate', hint: 'draw' };
          }
          if (typeof game.insufficient_material === 'function' && game.insufficient_material()) {
            return { over: true, text: 'Draw (Insufficient Material)', hint: 'draw' };
          }
        } catch (_err) {
          // Ignore terminal check errors on synthetic FENs
        }
      }
      return detectGameOverFromDom(adapterName);
    }

    scanNow(forceEmit = false) {
      try {
        if (!this.boardEl || !document.contains(this.boardEl)) {
          this._tryAttachBoard();
          return;
        }

        const snapshot = this.adapter.scrape(this.boardEl, this.containerEl);
        if (!snapshot) return;

        // Piece drag/animation in progress — retry shortly once the piece settles
        if (snapshot.transient) {
          this._scheduleScan();
          return;
        }

        const { grid, flipped, highlightSquares } = snapshot;
        const counts = countPieces(grid);

        // Silently discard transient mid-drag or corrupt states
        if (counts.total > 32 || counts.whiteKings !== 1 || counts.blackKings !== 1) {
          return;
        }

        const placement = buildPlacementFromGrid(grid);
        const placementChanged = placement !== this.lastPlacement;
        const isNewGameStart = placement === STARTING_PLACEMENT && this.lastPlacement !== STARTING_PLACEMENT;

        if (isNewGameStart) {
          this.resetState();
        }

        this._updateCastlingRights(grid, placement);
        const lastMove = this._inferLastMove(grid, highlightSquares);
        const activeColor = this._inferTurn(grid, lastMove, placement, placementChanged);
        const castlingStr = this._formatCastlingString();
        const enPassant = this._detectEnPassant(grid, lastMove);

        let fen = `${placement} ${activeColor} ${castlingStr} ${enPassant} 0 1`;

        // Validate FEN; if en-passant caused rejection, fall back to '-'
        if (!this._validateFen(fen)) {
          fen = `${placement} ${activeColor} ${castlingStr} - 0 1`;
          if (!this._validateFen(fen)) {
            return;
          }
        }

        const gameOverInfo = isNewGameStart ? null : this._checkGameOver(fen, this.adapter.name);
        const gameOver = Boolean(gameOverInfo && gameOverInfo.over);

        if (
          !forceEmit &&
          fen === this.lastEmittedFen &&
          flipped === this.lastEmittedFlipped &&
          gameOver === this.lastEmittedGameOver
        ) {
          return;
        }

        const previousFen = this.lastEmittedFen;
        this.lastPlacement = placement;
        this.lastActiveColor = activeColor;
        this.lastMove = lastMove;
        this.lastEmittedFen = fen;
        this.lastEmittedFlipped = flipped;
        this.lastEmittedGameOver = gameOver;

        this.onChange({
          fen,
          previousFen,
          placement,
          placementChanged,
          isNewGameStart,
          activeColor,
          castling: castlingStr,
          enPassant,
          flipped,
          lastMove,
          gameOver,
          gameOverInfo,
          boardEl: this.boardEl,
          containerEl: this.containerEl,
          adapterName: this.adapter.name
        });
      } catch (err) {
        console.warn('[CAO] scanNow error recovered:', err && err.message ? err.message : err);
      }
    }

    destroy() {
      if (this.pollTimer) {
        clearInterval(this.pollTimer);
        this.pollTimer = null;
      }
      if (this.debounceTimer) {
        clearTimeout(this.debounceTimer);
        this.debounceTimer = null;
      }
      if (this.boardObserver) {
        this.boardObserver.disconnect();
        this.boardObserver = null;
      }
      if (this.discoveryObserver) {
        this.discoveryObserver.disconnect();
        this.discoveryObserver = null;
      }
    }
  }

  root.BoardTracker = BoardTracker;
})(typeof window !== 'undefined' ? window : globalThis);
