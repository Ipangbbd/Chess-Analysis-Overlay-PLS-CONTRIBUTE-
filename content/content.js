/**
 * Main Controller, MutationObserver Coordinator, SVG Overlay & Atelier HUD Renderer.
 * Strict MV3 compliance: zero eval, zero remote JS, zero inline script injection, zero innerHTML.
 */
(function () {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  const MAX_HISTORY_POINTS = 32;

  const DEFAULT_SETTINGS = {
    enabled: true,
    mode: 'max',                 // 'max' | 'elo'
    depth: 16,                   // 12 | 16 | 20
    elo: 1600,                   // 1000..2800
    arrowCount: 3,               // 1 | 2 | 3
    arrowOpacity: 90,            // 40..100
    showEvalBar: true,
    showMoveBadges: true,
    showSparkline: true,
    useCloudCache: true,
    hideEnemyPercentages: false,
    hideEnemyArrows: false,
    rememberMe: true,
    autoPause: true
  };

  // Muted Staunton tournament palette (high contrast with subtle dark contour halos)
  const ARROW_STYLES = {
    1: { color: '#6ca67c', baseOpacity: 0.92, strokeWidth: 15, headLen: 34, headWidth: 34, offset: 0 },
    2: { color: '#7896b0', baseOpacity: 0.78, strokeWidth: 11.5, headLen: 28, headWidth: 28, offset: 7 },
    3: { color: '#c9985a', baseOpacity: 0.68, strokeWidth: 9.5, headLen: 25, headWidth: 25, offset: -7 }
  };

  const state = {
    settings: { ...DEFAULT_SETTINGS },
    arrowsVisible: true,
    collapsed: false,
    boardEl: null,
    containerEl: null,
    flipped: false,
    currentFen: null,
    activeColor: 'w',
    lastMove: null,
    moveHistorySan: [],
    evalHistory: [],        // Array of White Win% numbers (0..100) for sparkline
    lastRecordedFen: null,
    gradeCounts: { BEST: 0, INACCURACY: 0, MISTAKE: 0, BLUNDER: 0 },
    prevEval: null,         // { fen, activeColor, bestMoveUci, bestMoverWinPct }
    lastClassified: null,   // { toSq, grade, fen }
    latestAnalysis: null,
    engineStatus: 'INIT',
    tacticalInfo: { threats: [], motifs: [], material: { white: 0, black: 0, balance: 0 } }
  };

  let svgEl = null;
  let evalBarEl = null;
  let evalBarWhiteEl = null;
  let evalBarTopLabelEl = null;
  let evalBarBottomLabelEl = null;
  let hudEl = null;
  let hudRefs = {};
  let tracker = null;
  let engine = null;

  function getChessCtor() {
    if (typeof window.Chess === 'function') return window.Chess;
    if (window.chess && typeof window.chess.Chess === 'function') return window.chess.Chess;
    return null;
  }

  function squareToCenter(sq, flipped) {
    if (!sq || sq.length !== 2) return null;
    const f = FILES.indexOf(sq[0]);
    const r = parseInt(sq[1], 10) - 1;
    if (f < 0 || f > 7 || r < 0 || r > 7) return null;

    const col = flipped ? 7 - f : f;
    const row = flipped ? r : 7 - r;
    return {
      x: col * 100 + 50,
      y: row * 100 + 50,
      col,
      row
    };
  }

  function pvToSanList(fen, pvMoves, maxPlies) {
    if (!fen || !Array.isArray(pvMoves) || pvMoves.length === 0) return [];
    const slice = pvMoves.slice(0, maxPlies);
    const ChessCtor = getChessCtor();
    if (!ChessCtor) return slice;
    try {
      const game = new ChessCtor(fen);
      const out = [];
      for (const uci of slice) {
        if (!uci || uci.length < 4) break;
        const from = uci.slice(0, 2);
        const to = uci.slice(2, 4);
        const promotion = uci.length >= 5 ? uci[4] : undefined;
        const moved = game.move({ from, to, promotion });
        if (!moved) break;
        out.push(moved.san);
      }
      return out.length > 0 ? out : slice;
    } catch (_err) {
      return slice;
    }
  }

  function createSvgElement(tag, attrs = {}) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, String(v));
    }
    return el;
  }

  // --- Handmade Vector Illustrations & Icons ---
  function createKnightCrestSvg() {
    const svg = createSvgElement('svg', {
      viewBox: '0 0 24 24',
      class: 'cao-crest',
      fill: 'none'
    });
    // Fine circular seal
    svg.appendChild(createSvgElement('circle', {
      cx: '12', cy: '12', r: '10.6',
      stroke: 'currentColor', 'stroke-width': '1', opacity: '0.45'
    }));
    // Classic geometric Staunton knight silhouette
    svg.appendChild(createSvgElement('path', {
      d: 'M7.4 18.2h9.2v-1.6l-1.4-1.2c.2-2.2-.2-4.6-1.7-6.3.1-.7.2-1.4-.1-2.1-.6.3-1.2.6-1.8.8-.8-.1-1.5.1-2.2.5L7.6 10.6c-.4.4-.5 1-.2 1.4.3.4.9.5 1.4.3l1.3-.5c.3.9-.3 2.1-1.2 2.9l-.9.8v1.1l-.6 1.6z',
      fill: 'currentColor'
    }));
    // Subtle base rule
    svg.appendChild(createSvgElement('rect', {
      x: '6.8', y: '18.5', width: '10.4', height: '1.1', rx: '0.5', fill: 'currentColor', opacity: '0.8'
    }));
    return svg;
  }

  function createCornerTickSvg(posClass) {
    const svg = createSvgElement('svg', {
      viewBox: '0 0 8 8',
      class: `cao-hud-corner ${posClass}`,
      fill: 'none'
    });
    svg.appendChild(createSvgElement('path', {
      d: 'M0.75 7.25V0.75H7.25',
      stroke: '#c9a45c',
      'stroke-width': '1'
    }));
    return svg;
  }

  function createCheckerDivider() {
    const wrap = document.createElement('div');
    wrap.className = 'cao-divider';

    const left = document.createElement('span');
    left.className = 'cao-divider-line';

    const motif = createSvgElement('svg', {
      viewBox: '0 0 12 12',
      class: 'cao-divider-motif',
      fill: 'currentColor'
    });
    motif.appendChild(createSvgElement('rect', {
      x: '6', y: '1.2', width: '3.2', height: '3.2', transform: 'rotate(45 6 1.2)', opacity: '0.9'
    }));
    motif.appendChild(createSvgElement('rect', {
      x: '6', y: '6', width: '3.2', height: '3.2', transform: 'rotate(45 6 6)', opacity: '0.45'
    }));

    const right = document.createElement('span');
    right.className = 'cao-divider-line';

    wrap.appendChild(left);
    wrap.appendChild(motif);
    wrap.appendChild(right);
    return wrap;
  }

  function createEyeIcon(visible) {
    const svg = createSvgElement('svg', {
      viewBox: '0 0 24 24', width: '13', height: '13',
      fill: 'none', stroke: 'currentColor', 'stroke-width': '1.8',
      'stroke-linecap': 'round', 'stroke-linejoin': 'round'
    });
    if (visible) {
      svg.appendChild(createSvgElement('path', { d: 'M1.8 12s3.8-7 10.2-7 10.2 7 10.2 7-3.8 7-10.2 7S1.8 12 1.8 12z' }));
      svg.appendChild(createSvgElement('circle', { cx: '12', cy: '12', r: '2.8' }));
    } else {
      svg.appendChild(createSvgElement('path', { d: 'M17.9 17.9A10 10 0 0 1 12 19c-6.4 0-10.2-7-10.2-7a18 18 0 0 1 4.4-5.2' }));
      svg.appendChild(createSvgElement('path', { d: 'M9.8 5.2A9 9 0 0 1 12 5c6.4 0 10.2 7 10.2 7a18 18 0 0 1-2.2 3.1' }));
      svg.appendChild(createSvgElement('line', { x1: '3', y1: '3', x2: '21', y2: '21' }));
    }
    return svg;
  }

  function createCopyIcon(copied) {
    const svg = createSvgElement('svg', {
      viewBox: '0 0 24 24', width: '12', height: '12',
      fill: 'none', stroke: 'currentColor', 'stroke-width': '1.9',
      'stroke-linecap': 'round', 'stroke-linejoin': 'round'
    });
    if (copied) {
      svg.appendChild(createSvgElement('polyline', { points: '4.5 12.5 9.5 17.5 19.5 7' }));
    } else {
      svg.appendChild(createSvgElement('rect', { x: '9', y: '9', width: '11', height: '11', rx: '2' }));
      svg.appendChild(createSvgElement('path', { d: 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1' }));
    }
    return svg;
  }

  function createRefreshIcon() {
    const svg = createSvgElement('svg', {
      viewBox: '0 0 24 24', width: '12', height: '12',
      fill: 'none', stroke: 'currentColor', 'stroke-width': '1.9',
      'stroke-linecap': 'round', 'stroke-linejoin': 'round'
    });
    svg.appendChild(createSvgElement('path', { d: 'M20 11a8.1 8.1 0 0 0-15.5-2M4 5v4h4' }));
    svg.appendChild(createSvgElement('path', { d: 'M4 13a8.1 8.1 0 0 0 15.5 2m.5 4v-4h-4' }));
    return svg;
  }

  function createCollapseIcon(collapsed) {
    const svg = createSvgElement('svg', {
      viewBox: '0 0 24 24', width: '12', height: '12',
      fill: 'none', stroke: 'currentColor', 'stroke-width': '2',
      'stroke-linecap': 'round', 'stroke-linejoin': 'round'
    });
    if (collapsed) {
      svg.appendChild(createSvgElement('polyline', { points: '6 9 12 15 18 9' }));
    } else {
      svg.appendChild(createSvgElement('polyline', { points: '18 15 12 9 6 15' }));
    }
    return svg;
  }

  // --- Turn Helpers ---
  function isPlayerTurn() {
    const playerColor = state.flipped ? 'b' : 'w';
    return state.activeColor === playerColor;
  }

  function shouldShowMovePercentages() {
    if (!state.settings.hideEnemyPercentages) return true;
    return isPlayerTurn();
  }

  function shouldShowArrows() {
    if (!state.arrowsVisible) return false;
    if (state.settings.hideEnemyArrows && !isPlayerTurn()) return false;
    return true;
  }

  function calculateTacticalInfo(fen) {
    const ChessCtor = getChessCtor();
    if (!ChessCtor || !fen) {
      return { threats: [], motifs: [], material: { white: 0, black: 0, balance: 0 } };
    }

    try {
      const game = new ChessCtor(fen);
      const values = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
      let white = 0;
      let black = 0;
      const board = typeof game.board === 'function' ? game.board() : [];
      for (const row of board) {
        for (const piece of row) {
          if (!piece) continue;
          const value = values[piece.type] || 0;
          if (piece.color === 'w') white += value;
          else black += value;
        }
      }

      const moves = typeof game.moves === 'function'
        ? game.moves({ verbose: true })
        : [];
      const threats = [];
      const motifs = [];
      for (const move of moves) {
        if (move.san && move.san.includes('#')) {
          threats.push(`Mate ${move.san}`);
        } else if (move.san && move.san.includes('+')) {
          motifs.push('Check');
          threats.push(`Check ${move.san}`);
        }
        if (move.captured) {
          const gain = (values[move.captured] || 0) - (values[move.piece] || 0) * 0.15;
          if (gain >= 2) threats.push(`Capture ${move.san}`);
        }
        if (move.flags && String(move.flags).includes('p')) motifs.push('Promotion');
        if (move.san && move.san.startsWith('O-O')) motifs.push('Castle');
      }

      if (moves.some((move) => move.captured && move.piece === 'n')) motifs.push('Knight Exchange');
      if (moves.some((move) => move.captured && move.captured === 'q')) motifs.push('Queen Capture');
      if (game.in_check && game.in_check()) motifs.push(game.turn() === 'w' ? 'White in Check' : 'Black in Check');
      if (threats.length === 0) threats.push('No forcing move');

      return {
        threats: Array.from(new Set(threats)).slice(0, 4),
        motifs: Array.from(new Set(motifs)).slice(0, 5),
        material: { white, black, balance: white - black }
      };
    } catch (_err) {
      return { threats: [], motifs: [], material: { white: 0, black: 0, balance: 0 } };
    }
  }

  // --- Overlay DOM Injection ---
  function ensureOverlayElements(boardEl, containerEl) {
    const hostEl = containerEl || boardEl;
    if (!hostEl) return;

    const computedPos = window.getComputedStyle(hostEl).position;
    if (computedPos === 'static') {
      hostEl.style.position = 'relative';
    }

    if (!svgEl || svgEl.parentElement !== hostEl) {
      if (svgEl && svgEl.parentElement) svgEl.remove();
      svgEl = createSvgElement('svg', {
        class: 'cao-svg-overlay',
        viewBox: '0 0 800 800',
        preserveAspectRatio: 'none'
      });
      hostEl.appendChild(svgEl);
    }

    if (!evalBarEl || evalBarEl.parentElement !== hostEl) {
      if (evalBarEl && evalBarEl.parentElement) evalBarEl.remove();
      evalBarEl = document.createElement('div');
      evalBarEl.className = 'cao-eval-bar';

      evalBarWhiteEl = document.createElement('div');
      evalBarWhiteEl.className = 'cao-eval-bar-white';

      const midline = document.createElement('div');
      midline.className = 'cao-eval-bar-midline';

      evalBarTopLabelEl = document.createElement('span');
      evalBarTopLabelEl.className = 'cao-eval-bar-label cao-top';
      evalBarBottomLabelEl = document.createElement('span');
      evalBarBottomLabelEl.className = 'cao-eval-bar-label cao-bottom';

      evalBarEl.appendChild(evalBarWhiteEl);
      evalBarEl.appendChild(midline);
      evalBarEl.appendChild(evalBarTopLabelEl);
      evalBarEl.appendChild(evalBarBottomLabelEl);
      hostEl.appendChild(evalBarEl);
    }

    if (!hudEl || !document.body.contains(hudEl)) {
      buildHud();
    }
  }

  function buildHud() {
    if (hudEl) hudEl.remove();

    hudEl = document.createElement('div');
    hudEl.className = 'cao-hud';
    if (state.collapsed) hudEl.classList.add('cao-collapsed');

    // Delicate corner vector brackets
    hudEl.appendChild(createCornerTickSvg('cao-tl'));
    hudEl.appendChild(createCornerTickSvg('cao-tr'));
    hudEl.appendChild(createCornerTickSvg('cao-bl'));
    hudEl.appendChild(createCornerTickSvg('cao-br'));

    // Header (drag handle)
    const header = document.createElement('div');
    header.className = 'cao-hud-header';

    const brand = document.createElement('div');
    brand.className = 'cao-hud-brand';
    brand.appendChild(createKnightCrestSvg());

    const titleWrap = document.createElement('div');
    titleWrap.className = 'cao-hud-title-wrap';
    const dot = document.createElement('span');
    dot.className = 'cao-status-dot';
    const titleText = document.createElement('span');
    titleText.className = 'cao-hud-title';
    titleText.textContent = 'Atelier';
    const collapsedEval = document.createElement('span');
    collapsedEval.className = 'cao-collapsed-eval';
    collapsedEval.textContent = '0.0';
    titleWrap.appendChild(titleText);
    titleWrap.appendChild(dot);
    titleWrap.appendChild(collapsedEval);
    brand.appendChild(titleWrap);

    const actions = document.createElement('div');
    actions.className = 'cao-hud-actions';

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'cao-icon-btn';
    copyBtn.title = 'Copy FEN';
    copyBtn.appendChild(createCopyIcon(false));
    copyBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!state.currentFen || !navigator.clipboard) return;
      navigator.clipboard.writeText(state.currentFen).then(() => {
        copyBtn.textContent = '';
        copyBtn.appendChild(createCopyIcon(true));
        copyBtn.classList.add('cao-active');
        setTimeout(() => {
          copyBtn.textContent = '';
          copyBtn.appendChild(createCopyIcon(false));
          copyBtn.classList.remove('cao-active');
        }, 1200);
      }).catch(() => {});
    });

    const refreshBtn = document.createElement('button');
    refreshBtn.type = 'button';
    refreshBtn.className = 'cao-icon-btn';
    refreshBtn.title = 'Rescan board';
    refreshBtn.appendChild(createRefreshIcon());
    refreshBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (tracker) tracker.scanNow(true);
    });

    const eyeBtn = document.createElement('button');
    eyeBtn.type = 'button';
    eyeBtn.className = `cao-icon-btn${state.arrowsVisible ? ' cao-active' : ''}`;
    eyeBtn.title = 'Toggle Arrows';
    eyeBtn.appendChild(createEyeIcon(state.arrowsVisible));
    eyeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      state.arrowsVisible = !state.arrowsVisible;
      eyeBtn.classList.toggle('cao-active', state.arrowsVisible);
      eyeBtn.textContent = '';
      eyeBtn.appendChild(createEyeIcon(state.arrowsVisible));
      renderSvgOverlay();
    });

    const collapseBtn = document.createElement('button');
    collapseBtn.type = 'button';
    collapseBtn.className = 'cao-icon-btn';
    collapseBtn.title = 'Minimize / Expand';
    collapseBtn.appendChild(createCollapseIcon(state.collapsed));
    collapseBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      state.collapsed = !state.collapsed;
      hudEl.classList.toggle('cao-collapsed', state.collapsed);
      collapseBtn.textContent = '';
      collapseBtn.appendChild(createCollapseIcon(state.collapsed));
    });

    actions.appendChild(copyBtn);
    actions.appendChild(refreshBtn);
    actions.appendChild(eyeBtn);
    actions.appendChild(collapseBtn);
    header.appendChild(brand);
    header.appendChild(actions);

    // Body
    const body = document.createElement('div');
    body.className = 'cao-hud-body';

    const openingBadge = document.createElement('div');
    openingBadge.className = 'cao-opening-badge';
    openingBadge.textContent = 'Awaiting chessboard…';

    const intelGrid = document.createElement('div');
    intelGrid.className = 'cao-intel-grid';
    const threatCard = document.createElement('div');
    threatCard.className = 'cao-intel-card';
    const threatLabel = document.createElement('span');
    threatLabel.className = 'cao-intel-label';
    threatLabel.textContent = 'Threat Radar';
    const threatValue = document.createElement('span');
    threatValue.className = 'cao-intel-value';
    threatValue.textContent = 'Scanning';
    threatCard.appendChild(threatLabel);
    threatCard.appendChild(threatValue);

    const motifCard = document.createElement('div');
    motifCard.className = 'cao-intel-card';
    const motifLabel = document.createElement('span');
    motifLabel.className = 'cao-intel-label';
    motifLabel.textContent = 'Motifs';
    const motifValue = document.createElement('span');
    motifValue.className = 'cao-intel-value';
    motifValue.textContent = '—';
    motifCard.appendChild(motifLabel);
    motifCard.appendChild(motifValue);

    const materialCard = document.createElement('div');
    materialCard.className = 'cao-intel-card';
    const materialLabel = document.createElement('span');
    materialLabel.className = 'cao-intel-label';
    materialLabel.textContent = 'Material';
    const materialValue = document.createElement('span');
    materialValue.className = 'cao-intel-value';
    materialValue.textContent = '0 - 0';
    materialCard.appendChild(materialLabel);
    materialCard.appendChild(materialValue);
    intelGrid.appendChild(threatCard);
    intelGrid.appendChild(motifCard);
    intelGrid.appendChild(materialCard);

    const evalRow = document.createElement('div');
    evalRow.className = 'cao-eval-row';

    const evalScore = document.createElement('div');
    evalScore.className = 'cao-eval-score';
    evalScore.textContent = '0.0';

    const evalMeta = document.createElement('div');
    evalMeta.className = 'cao-eval-meta';
    const winSplit = document.createElement('div');
    winSplit.className = 'cao-win-split';
    winSplit.textContent = '50% / 50%';
    const depthLabel = document.createElement('div');
    depthLabel.className = 'cao-depth-label';
    depthLabel.textContent = 'Depth —';
    evalMeta.appendChild(winSplit);
    evalMeta.appendChild(depthLabel);

    evalRow.appendChild(evalScore);
    evalRow.appendChild(evalMeta);

    // Eval history sparkline
    const sparkWrap = document.createElement('div');
    sparkWrap.className = 'cao-spark-wrap';
    const sparkSvg = createSvgElement('svg', {
      viewBox: '0 0 220 26',
      preserveAspectRatio: 'none',
      class: 'cao-spark-svg'
    });
    sparkWrap.appendChild(sparkSvg);

    // Turn button with ivory/ebony swatch
    const turnBtn = document.createElement('button');
    turnBtn.type = 'button';
    turnBtn.className = 'cao-turn-btn';
    const turnLeft = document.createElement('span');
    turnLeft.className = 'cao-turn-left';
    const turnSwatch = document.createElement('span');
    turnSwatch.className = 'cao-turn-swatch cao-white';
    const turnLabel = document.createElement('span');
    turnLabel.textContent = 'White to move';
    turnLeft.appendChild(turnSwatch);
    turnLeft.appendChild(turnLabel);
    const turnHint = document.createElement('span');
    turnHint.className = 'cao-turn-hint';
    turnHint.textContent = 'Flip';
    turnBtn.appendChild(turnLeft);
    turnBtn.appendChild(turnHint);
    turnBtn.addEventListener('click', () => {
      if (!tracker) return;
      const nextTurn = state.activeColor === 'w' ? 'b' : 'w';
      tracker.setManualTurn(nextTurn);
    });

    const linesList = document.createElement('div');
    linesList.className = 'cao-lines-list';

    // Session move-quality counters
    const statsRow = document.createElement('div');
    statsRow.className = 'cao-stats-row';
    const statsGroup = document.createElement('div');
    statsGroup.className = 'cao-stats-group';
    const bestChip = makeStatChip('#6ca67c', '0');
    const inaccChip = makeStatChip('#c9a45c', '0');
    const mistChip = makeStatChip('#c97d4d', '0');
    const blundChip = makeStatChip('#b85c52', '0');
    statsGroup.appendChild(bestChip.el);
    statsGroup.appendChild(inaccChip.el);
    statsGroup.appendChild(mistChip.el);
    statsGroup.appendChild(blundChip.el);

    const movesLabel = document.createElement('span');
    movesLabel.textContent = '0 ply';
    statsRow.appendChild(statsGroup);
    statsRow.appendChild(movesLabel);

    body.appendChild(openingBadge);
    body.appendChild(intelGrid);
    body.appendChild(evalRow);
    body.appendChild(sparkWrap);
    body.appendChild(createCheckerDivider());
    body.appendChild(turnBtn);
    body.appendChild(linesList);
    body.appendChild(statsRow);

    hudEl.appendChild(header);
    hudEl.appendChild(body);
    document.body.appendChild(hudEl);

    hudRefs = {
      dot,
      collapsedEval,
      eyeBtn,
      openingBadge,
      threatValue,
      motifValue,
      materialValue,
      evalScore,
      winSplit,
      depthLabel,
      sparkWrap,
      sparkSvg,
      turnSwatch,
      turnLabel,
      linesList,
      bestCount: bestChip.countEl,
      inaccCount: inaccChip.countEl,
      mistCount: mistChip.countEl,
      blundCount: blundChip.countEl,
      movesLabel
    };

    makeDraggable(hudEl, header);
  }

  function makeStatChip(color, initial) {
    const el = document.createElement('span');
    el.className = 'cao-stat-chip';
    const dot = document.createElement('span');
    dot.className = 'cao-stat-dot';
    dot.style.background = color;
    const countEl = document.createElement('span');
    countEl.textContent = initial;
    el.appendChild(dot);
    el.appendChild(countEl);
    return { el, countEl };
  }

  function makeDraggable(panel, handle) {
    let dragging = false;
    let offsetX = 0;
    let offsetY = 0;

    handle.addEventListener('mousedown', (e) => {
      if (e.target.closest('button')) return;
      dragging = true;
      const rect = panel.getBoundingClientRect();
      offsetX = e.clientX - rect.left;
      offsetY = e.clientY - rect.top;
      panel.style.right = 'auto';
      panel.style.left = `${rect.left}px`;
      panel.style.top = `${rect.top}px`;
      e.preventDefault();
    });

    window.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      const x = Math.max(8, Math.min(window.innerWidth - panel.offsetWidth - 8, e.clientX - offsetX));
      const y = Math.max(8, Math.min(window.innerHeight - panel.offsetHeight - 8, e.clientY - offsetY));
      panel.style.left = `${x}px`;
      panel.style.top = `${y}px`;
    });

    window.addEventListener('mouseup', () => {
      dragging = false;
    });
  }

  function updateVisibility() {
    const enabled = Boolean(state.settings.enabled);
    if (svgEl) svgEl.classList.toggle('cao-hidden', !enabled);
    if (evalBarEl) evalBarEl.classList.toggle('cao-hidden', !enabled || !state.settings.showEvalBar);
    if (hudEl) hudEl.classList.toggle('cao-hidden', !enabled);
    if (hudRefs.sparkWrap) {
      hudRefs.sparkWrap.classList.toggle('cao-hidden', !state.settings.showSparkline);
    }
  }

  // --- SVG Rendering (800x800 Percentage Coordinate Space) ---
  function renderSvgOverlay() {
    if (!svgEl) return;
    while (svgEl.firstChild) {
      svgEl.removeChild(svgEl.firstChild);
    }
    if (!state.settings.enabled) return;

    const lines = state.latestAnalysis && Array.isArray(state.latestAnalysis.lines)
      ? state.latestAnalysis.lines
      : [];

    if (shouldShowArrows() && lines.length > 0) {
      const maxArrows = Math.max(1, Math.min(3, Number(state.settings.arrowCount) || 3));
      const userAlpha = Math.max(0.4, Math.min(1, (Number(state.settings.arrowOpacity) || 90) / 100));
      const toRender = lines.slice(0, maxArrows).reverse();

      const fromCounts = new Map();
      for (const line of lines.slice(0, maxArrows)) {
        const uci = line.pv[0];
        if (!uci || uci.length < 4) continue;
        const from = uci.slice(0, 2);
        fromCounts.set(from, (fromCounts.get(from) || 0) + 1);
      }

      for (const line of toRender) {
        const uci = line.pv[0];
        if (!uci || uci.length < 4) continue;
        const fromSq = uci.slice(0, 2);
        const toSq = uci.slice(2, 4);
        const style = ARROW_STYLES[line.multipv] || ARROW_STYLES[3];
        const useOffset = (fromCounts.get(fromSq) || 0) > 1 ? style.offset : 0;

        drawArrowWithPill(fromSq, toSq, style, style.baseOpacity * userAlpha, useOffset, line);
      }
    }

    if (state.settings.showMoveBadges && state.lastClassified && state.lastClassified.toSq) {
      drawMoveBadge(state.lastClassified.toSq, state.lastClassified.grade);
    }
  }

  function drawArrowWithPill(fromSq, toSq, style, opacity, offsetPx, line) {
    const start = squareToCenter(fromSq, state.flipped);
    const end = squareToCenter(toSq, state.flipped);
    if (!start || !end) return;

    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const len = Math.hypot(dx, dy);
    if (len < 1) return;

    const ux = dx / len;
    const uy = dy / len;
    const px = -uy;
    const py = ux;

    const ox = px * offsetPx;
    const oy = py * offsetPx;

    const shaftStartX = start.x + ox + ux * 16;
    const shaftStartY = start.y + oy + uy * 16;
    const tipX = end.x + ox - ux * 10;
    const tipY = end.y + oy - uy * 10;
    const shaftEndX = tipX - ux * style.headLen;
    const shaftEndY = tipY - uy * style.headLen;

    const leftX = shaftEndX + px * (style.headWidth / 2);
    const leftY = shaftEndY + py * (style.headWidth / 2);
    const rightX = shaftEndX - px * (style.headWidth / 2);
    const rightY = shaftEndY - py * (style.headWidth / 2);

    const group = createSvgElement('g', { opacity: opacity.toFixed(2) });

    // Subtle dark contour for legibility on both light & dark squares
    group.appendChild(createSvgElement('line', {
      x1: shaftStartX.toFixed(1), y1: shaftStartY.toFixed(1),
      x2: shaftEndX.toFixed(1), y2: shaftEndY.toFixed(1),
      stroke: 'rgba(18, 14, 11, 0.55)',
      'stroke-width': style.strokeWidth + 4,
      'stroke-linecap': 'round'
    }));

    group.appendChild(createSvgElement('line', {
      x1: shaftStartX.toFixed(1), y1: shaftStartY.toFixed(1),
      x2: shaftEndX.toFixed(1), y2: shaftEndY.toFixed(1),
      stroke: style.color,
      'stroke-width': style.strokeWidth,
      'stroke-linecap': 'round'
    }));

    group.appendChild(createSvgElement('polygon', {
      points: `${tipX.toFixed(1)},${tipY.toFixed(1)} ${leftX.toFixed(1)},${leftY.toFixed(1)} ${rightX.toFixed(1)},${rightY.toFixed(1)}`,
      fill: style.color,
      stroke: 'rgba(18, 14, 11, 0.55)',
      'stroke-width': 2.2,
      'stroke-linejoin': 'round'
    }));

    svgEl.appendChild(group);

    if (!shouldShowMovePercentages()) return;

    const pillLabel = window.EvalMath.formatPillLabel(line.score);
    const pillW = Math.max(54, pillLabel.length * 12 + 18);
    const pillH = 26;
    const pillCenterX = Math.max(pillW / 2 + 4, Math.min(800 - pillW / 2 - 4, end.x - ux * 36 + ox));
    const pillCenterY = Math.max(pillH / 2 + 4, Math.min(800 - pillH / 2 - 4, end.y - uy * 36 + oy));

    const pillRect = createSvgElement('rect', {
      x: (pillCenterX - pillW / 2).toFixed(1),
      y: (pillCenterY - pillH / 2).toFixed(1),
      width: pillW,
      height: pillH,
      rx: 13,
      ry: 13,
      fill: '#1b1612',
      stroke: style.color,
      'stroke-width': 2.6
    });

    const pillText = createSvgElement('text', {
      x: pillCenterX.toFixed(1),
      y: (pillCenterY + 0.5).toFixed(1),
      class: 'cao-pill-text'
    });
    pillText.textContent = pillLabel;

    svgEl.appendChild(pillRect);
    svgEl.appendChild(pillText);
  }

  function drawMoveBadge(toSq, grade) {
    if (!grade) return;
    const center = squareToCenter(toSq, state.flipped);
    if (!center) return;

    const bx = Math.min(778, center.x + 30);
    const by = Math.max(22, center.y - 30);

    const g = createSvgElement('g', {});
    const title = createSvgElement('title', {});
    title.textContent = `${grade.label} (${grade.deltaW.toFixed(1)}% Win% loss)`;
    g.appendChild(title);

    g.appendChild(createSvgElement('circle', {
      cx: bx, cy: by, r: 17.5,
      fill: grade.color,
      stroke: '#171310',
      'stroke-width': 2.8
    }));

    const text = createSvgElement('text', {
      x: bx, y: by + 0.5,
      class: 'cao-badge-text'
    });
    text.textContent = grade.icon;

    g.appendChild(text);
    svgEl.appendChild(g);
  }

  // --- Eval Sparkline ---
  function renderSparkline() {
    const svg = hudRefs.sparkSvg;
    if (!svg) return;
    while (svg.firstChild) svg.removeChild(svg.firstChild);

    const w = 220;
    const h = 26;
    // Equal-position brass dashed midline
    svg.appendChild(createSvgElement('line', {
      x1: 0, y1: h / 2, x2: w, y2: h / 2,
      stroke: 'rgba(201, 164, 92, 0.28)',
      'stroke-width': 0.8,
      'stroke-dasharray': '2 2'
    }));

    const pts = state.evalHistory;
    if (pts.length < 2) return;

    const step = w / Math.max(1, pts.length - 1);
    const coords = pts.map((wp, idx) => {
      const x = idx * step;
      const y = h - 2 - ((Math.max(0, Math.min(100, wp)) / 100) * (h - 4));
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });

    const areaPoints = `0,${h / 2} ${coords.join(' ')} ${w},${h / 2}`;
    svg.appendChild(createSvgElement('polygon', {
      points: areaPoints,
      fill: 'rgba(201, 164, 92, 0.16)'
    }));

    svg.appendChild(createSvgElement('polyline', {
      points: coords.join(' '),
      fill: 'none',
      stroke: '#c9a45c',
      'stroke-width': 1.4,
      'stroke-linejoin': 'round',
      'stroke-linecap': 'round'
    }));

    const lastWp = pts[pts.length - 1];
    const lastY = h - 2 - ((Math.max(0, Math.min(100, lastWp)) / 100) * (h - 4));
    svg.appendChild(createSvgElement('circle', {
      cx: w, cy: lastY.toFixed(1), r: 2.3,
      fill: '#f2eadc', stroke: '#c9a45c', 'stroke-width': 1
    }));
  }

  function renderEvalBarAndHud() {
    if (!hudEl || !evalBarEl) return;

    evalBarEl.classList.toggle('cao-flipped', state.flipped);

    const who = isPlayerTurn() ? 'You' : 'Opp';
    const colorName = state.activeColor === 'w' ? 'White' : 'Black';
    hudRefs.turnSwatch.classList.toggle('cao-white', state.activeColor === 'w');
    hudRefs.turnSwatch.classList.toggle('cao-black', state.activeColor === 'b');
    hudRefs.turnLabel.textContent = `${colorName} · ${who}`;

    const opening = window.ChessOpenings
      ? window.ChessOpenings.lookup({ fen: state.currentFen, moves: state.moveHistorySan })
      : null;
    if (opening) {
      hudRefs.openingBadge.textContent = `${opening.eco} — ${opening.name}`;
    } else if (state.currentFen) {
      hudRefs.openingBadge.textContent = 'Middlegame / Custom';
    }

    const tactical = state.tacticalInfo || { threats: [], motifs: [], material: { white: 0, black: 0 } };
    hudRefs.threatValue.textContent = tactical.threats.length ? tactical.threats.slice(0, 2).join(' · ') : 'Scanning';
    hudRefs.motifValue.textContent = tactical.motifs.length ? tactical.motifs.join(' · ') : '—';
    hudRefs.materialValue.textContent = `${tactical.material.white} - ${tactical.material.black}`;

    hudRefs.bestCount.textContent = String(state.gradeCounts.BEST);
    hudRefs.inaccCount.textContent = String(state.gradeCounts.INACCURACY);
    hudRefs.mistCount.textContent = String(state.gradeCounts.MISTAKE);
    hudRefs.blundCount.textContent = String(state.gradeCounts.BLUNDER);
    hudRefs.movesLabel.textContent = `${state.evalHistory.length} ply`;

    renderSparkline();

    const analysis = state.latestAnalysis;
    if (!analysis || !analysis.lines || analysis.lines.length === 0) return;

    const top = analysis.lines[0];
    const whiteWin = Math.round(top.whiteWinPct);
    const blackWin = 100 - whiteWin;
    const scoreText = window.EvalMath.formatScore(top.whiteScore);

    evalBarWhiteEl.style.height = `${Math.max(2, Math.min(98, top.whiteWinPct)).toFixed(1)}%`;
    evalBarTopLabelEl.textContent = state.flipped
      ? (top.whiteWinPct >= 50 ? scoreText : '')
      : (top.whiteWinPct < 50 ? scoreText : '');
    evalBarBottomLabelEl.textContent = state.flipped
      ? (top.whiteWinPct < 50 ? scoreText : '')
      : (top.whiteWinPct >= 50 ? scoreText : '');

    hudRefs.evalScore.textContent = scoreText;
    hudRefs.collapsedEval.textContent = scoreText;
    hudRefs.winSplit.textContent = `${whiteWin}% / ${blackWin}%`;
    const sourceTag = analysis.source === 'CLOUD' ? 'Cloud' : 'Local';
    hudRefs.depthLabel.textContent = `${sourceTag} · D${analysis.depth}`;

    const showMovePct = shouldShowMovePercentages();
    hudRefs.linesList.textContent = '';
    const maxArrows = Math.max(1, Math.min(3, Number(state.settings.arrowCount) || 3));
    for (const line of analysis.lines.slice(0, maxArrows)) {
      const row = document.createElement('div');
      row.className = `cao-line-item cao-pv-${line.multipv}`;

      const sanList = pvToSanList(analysis.fen, line.pv, 4);
      const main = document.createElement('div');
      main.className = 'cao-line-main';

      const rankEl = document.createElement('span');
      rankEl.className = 'cao-line-rank';
      rankEl.textContent = `${line.multipv}.`;

      const moveEl = document.createElement('span');
      moveEl.className = 'cao-line-move';
      moveEl.textContent = sanList[0] || '';

      main.appendChild(rankEl);
      main.appendChild(moveEl);

      if (sanList.length > 1) {
        const contEl = document.createElement('span');
        contEl.className = 'cao-line-cont';
        contEl.textContent = sanList.slice(1).join(' ');
        main.appendChild(contEl);
      }

      row.appendChild(main);

      if (showMovePct) {
        const winEl = document.createElement('span');
        winEl.className = 'cao-line-win';
        winEl.textContent = window.EvalMath.formatPillLabel(line.score);
        row.appendChild(winEl);
      }

      hudRefs.linesList.appendChild(row);
    }
  }

  function updateEngineStatusDot(status, detail) {
    state.engineStatus = status;
    console.info('[CAO] Engine status:', status, detail || '');
    if (!hudRefs.dot) return;
    hudRefs.dot.classList.remove('cao-ready', 'cao-cloud', 'cao-error');
    if (status === 'READY') {
      hudRefs.dot.classList.add('cao-ready');
      hudRefs.dot.title = 'Stockfish WASM ready';
    } else if (status === 'CLOUD_ONLY') {
      hudRefs.dot.classList.add('cao-cloud');
      hudRefs.dot.title = 'Cloud Eval mode';
    } else if (status === 'WORKER_ERROR') {
      hudRefs.dot.classList.add('cao-error');
      hudRefs.dot.title = `Local Stockfish unavailable: ${detail || 'see console'}`;
      if (hudRefs.depthLabel && !state.latestAnalysis) {
        hudRefs.depthLabel.textContent = 'Engine err';
      }
    }
  }

  // --- Board & Engine Event Handlers ---
  function handleBoardChange(event) {
    state.boardEl = event.boardEl;
    state.containerEl = event.containerEl;
    state.flipped = event.flipped;
    state.activeColor = event.activeColor;
    state.lastMove = event.lastMove;

    state.tacticalInfo = calculateTacticalInfo(event.fen);

    if (window.GameStatsStore) {
      if (event.isNewGameStart) {
        window.GameStatsStore.startGame({
          site: location.hostname,
          adapter: event.adapterName
        });
        if (engine) engine.newGame();
      }
      window.GameStatsStore.recordPosition(event.fen);
    }

    if (event.gameOver) {
      if (state.settings.autoPause && engine) engine.stop();
      if (window.GameStatsStore) {
        window.GameStatsStore.finishGame(event.gameOverInfo);
      }
    }

    ensureOverlayElements(event.boardEl, event.containerEl);
    updateVisibility();

    // Reset session sparkline & counters when a fresh starting position is detected
    if (
      event.placement === 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR' &&
      state.evalHistory.length > 1
    ) {
      state.evalHistory = [];
      state.lastRecordedFen = null;
      state.gradeCounts = { BEST: 0, INACCURACY: 0, MISTAKE: 0, BLUNDER: 0 };
      state.lastClassified = null;
      state.prevEval = null;
    }

    const fenChanged = event.fen !== state.currentFen;
    if (fenChanged) {
      if (
        state.latestAnalysis &&
        state.latestAnalysis.lines &&
        state.latestAnalysis.lines.length > 0 &&
        event.placementChanged
      ) {
        const prevTop = state.latestAnalysis.lines[0];
        state.prevEval = {
          fen: state.latestAnalysis.fen,
          activeColor: state.latestAnalysis.activeColor,
          bestMoveUci: prevTop.pv[0] || null,
          bestMoverWinPct: prevTop.moverWinPct
        };
        state.lastClassified = null;
      } else if (!event.placementChanged) {
        state.prevEval = null;
      }

      state.currentFen = event.fen;
      state.latestAnalysis = null;
      renderEvalBarAndHud();
      renderSvgOverlay();

      if (state.settings.enabled && engine) {
        engine.analyze(event.fen);
      }
    } else {
      renderEvalBarAndHud();
      renderSvgOverlay();
    }
  }

  function handleEngineUpdate(result) {
    if (result.fen !== state.currentFen) return;
    state.latestAnalysis = result;

    if (result.lines.length > 0) {
      const top = result.lines[0];

      // Update eval history once per FEN (update last point in-place as depth climbs)
      if (state.lastRecordedFen !== result.fen) {
        state.lastRecordedFen = result.fen;
        state.evalHistory.push(top.whiteWinPct);
        if (state.evalHistory.length > MAX_HISTORY_POINTS) {
          state.evalHistory.shift();
        }
      } else if (state.evalHistory.length > 0) {
        state.evalHistory[state.evalHistory.length - 1] = top.whiteWinPct;
      }

      // Classify last played move once per FEN
      if (state.prevEval && state.lastMove && state.lastMove.to) {
        const winAfterForPrevMover =
          state.prevEval.activeColor === result.activeColor
            ? top.moverWinPct
            : 100 - top.moverWinPct;

        const playedUci =
          state.lastMove.from && state.lastMove.to
            ? `${state.lastMove.from}${state.lastMove.to}`
            : null;
        const matchedBestMove = Boolean(
          playedUci &&
          state.prevEval.bestMoveUci &&
          state.prevEval.bestMoveUci.startsWith(playedUci)
        );

        const grade = window.EvalMath.classifyMove({
          winBefore: state.prevEval.bestMoverWinPct,
          winAfter: winAfterForPrevMover,
          matchedBestMove
        });

        const alreadyCountedForFen = state.lastClassified && state.lastClassified.fen === result.fen;
        if (!alreadyCountedForFen && (result.isFinal || result.depth >= 10)) {
          if (grade.key in state.gradeCounts) {
            state.gradeCounts[grade.key] += 1;
          }
          state.lastClassified = { toSq: state.lastMove.to, grade, fen: result.fen };
          if (window.GameStatsStore) {
            window.GameStatsStore.recordGrade({ ...grade, fen: result.fen });
          }
        } else if (!alreadyCountedForFen) {
          state.lastClassified = { toSq: state.lastMove.to, grade, fen: null };
        }
      }
    }

    renderEvalBarAndHud();
    renderSvgOverlay();
  }

  function applySettings(newSettings, shouldReanalyze = false) {
    const prev = state.settings;
    state.settings = { ...DEFAULT_SETTINGS, ...newSettings };

    if (engine) {
      engine.updateSettings({
        mode: state.settings.mode,
        depth: state.settings.depth,
        elo: state.settings.elo,
        useCloudCache: state.settings.useCloudCache,
        arrowCount: state.settings.arrowCount
      });
    }

    updateVisibility();
    renderEvalBarAndHud();
    renderSvgOverlay();

    const engineParamChanged =
      prev.mode !== state.settings.mode ||
      prev.depth !== state.settings.depth ||
      prev.elo !== state.settings.elo ||
      prev.useCloudCache !== state.settings.useCloudCache ||
      prev.enabled !== state.settings.enabled;

    if (!state.settings.enabled && engine) {
      engine.stop();
    } else if ((shouldReanalyze || engineParamChanged) && state.currentFen && engine) {
      engine.analyze(state.currentFen);
    }
  }

  function loadSettingsAndStart() {
    console.info('[CAO] Booting Chess Atelier v3.0');
    buildHud();
    if (hudRefs.openingBadge) {
      hudRefs.openingBadge.textContent = 'Awaiting chessboard…';
    }

    engine = new window.EngineBridge({
      onUpdate: handleEngineUpdate,
      onStatus: updateEngineStatusDot
    });

    tracker = new window.BoardTracker({
      onBoardFound: ({ boardEl, containerEl, adapterName }) => {
        console.info('[CAO] Attached board via adapter:', adapterName);
        state.boardEl = boardEl;
        state.containerEl = containerEl;
        ensureOverlayElements(boardEl, containerEl);
        if (hudRefs.openingBadge && !state.currentFen) {
          hudRefs.openingBadge.textContent = `Ready · ${adapterName}`;
        }
        updateVisibility();
      },
      onChange: handleBoardChange
    });

    const startTracker = () => {
      applySettings(state.settings, false);
      tracker.start();
    };

    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get(DEFAULT_SETTINGS, (stored) => {
        state.settings = { ...DEFAULT_SETTINGS, ...stored };
        startTracker();
      });

      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== 'local') return;
        const next = { ...state.settings };
        for (const [key, change] of Object.entries(changes)) {
          if (key in DEFAULT_SETTINGS) {
            next[key] = change.newValue;
          }
        }
        applySettings(next, false);
      });
    } else {
      startTracker();
    }

    document.addEventListener('visibilitychange', () => {
      if (document.hidden && state.settings.autoPause && engine) {
        engine.stop();
      } else if (!document.hidden && state.settings.autoPause && engine && state.currentFen) {
        engine.analyze(state.currentFen);
      }
    });
  }

  loadSettingsAndStart();
})();
