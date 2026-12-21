(function (global) {
  'use strict';

  const allowedHosts = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
  if (!allowedHosts.has(global.location.hostname)) {
    throw new Error('Detection harness only runs on localhost.');
  }

  const boardSelectors = ['cg-board', 'wc-chess-board', 'chess-board', '.board'];
  const overlaySelectors = ['.cao-svg-overlay', '.cao-eval-bar', '.cao-hud'];
  const startedAt = new Date().toISOString();
  const startTime = performance.now();
  const events = [];
  const seenResources = new Set();
  const maxEvents = 2500;
  let droppedEvents = 0;
  let lastBoardActivityAt = null;
  let lastBoardCount = null;
  let lastOverlayPresent = null;
  let mutationCounts = { childList: 0, attributes: 0, characterData: 0 };
  let boardMutationCount = 0;
  let overlayMutationCount = 0;
  let stopped = false;

  function elapsedMs() {
    return Math.round(performance.now() - startTime);
  }

  function record(type, details) {
    if (events.length === maxEvents) {
      events.shift();
      droppedEvents += 1;
    }
    events.push({ elapsedMs: elapsedMs(), type, ...details });
  }

  function matchingSelector(node, selectors) {
    if (!node || node.nodeType !== Node.ELEMENT_NODE) return null;
    for (const selector of selectors) {
      if (node.matches(selector) || node.closest(selector)) return selector;
    }
    return null;
  }

  function countMatches(selectors) {
    const matches = new Set();
    for (const selector of selectors) {
      for (const element of document.querySelectorAll(selector)) {
        matches.add(element);
      }
    }
    return matches.size;
  }

  function samplePage() {
    if (stopped) return;

    const boardCount = countMatches(boardSelectors);
    if (boardCount !== lastBoardCount) {
      record('board-presence', { count: boardCount });
      lastBoardCount = boardCount;
    }

    const overlayCount = countMatches(overlaySelectors);
    const overlayPresent = overlayCount > 0;
    if (overlayPresent !== lastOverlayPresent) {
      record('overlay-presence', { present: overlayPresent, count: overlayCount });
      lastOverlayPresent = overlayPresent;
    }

    for (const entry of performance.getEntriesByType('resource')) {
      let resourceUrl;
      try {
        resourceUrl = new URL(entry.name, global.location.href);
      } catch (_error) {
        continue;
      }

      if (!/^(chrome|moz|safari-web)-extension:$/.test(resourceUrl.protocol)) continue;
      const filename = resourceUrl.pathname.split('/').filter(Boolean).pop() || '';
      const key = `${resourceUrl.protocol}//${filename}`;
      if (seenResources.has(key)) continue;
      seenResources.add(key);
      record('extension-resource-visible', {
        protocol: resourceUrl.protocol,
        filename,
        initiatorType: entry.initiatorType || 'unknown'
      });
    }
  }

  const observer = new MutationObserver((records) => {
    for (const mutation of records) {
      mutationCounts[mutation.type] += 1;
      if (matchingSelector(mutation.target, boardSelectors)) {
        boardMutationCount += 1;
      }
      if (matchingSelector(mutation.target, overlaySelectors)) {
        overlayMutationCount += 1;
      }
    }
  });

  observer.observe(document.documentElement, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true
  });

  const sampleTimer = global.setInterval(samplePage, 1000);
  const reportTimer = global.setInterval(() => {
    if (stopped) return;

    if (boardMutationCount > 0) {
      const now = elapsedMs();
      record('board-dom-activity', {
        mutations: boardMutationCount,
        gapMs: lastBoardActivityAt === null ? null : now - lastBoardActivityAt
      });
      lastBoardActivityAt = now;
    }

    if (mutationCounts.childList || mutationCounts.attributes || mutationCounts.characterData) {
      record('dom-mutation-summary', {
        ...mutationCounts,
        boardMutations: boardMutationCount,
        overlayMutations: overlayMutationCount
      });
    }

    mutationCounts = { childList: 0, attributes: 0, characterData: 0 };
    boardMutationCount = 0;
    overlayMutationCount = 0;
  }, 1000);

  samplePage();

  global.ChessDetectionHarness = Object.freeze({
    get events() {
      return events.map((event) => ({ ...event }));
    },
    exportJSON() {
      return JSON.stringify({
        schemaVersion: 1,
        startedAt,
        origin: global.location.origin,
        droppedEvents,
        events
      }, null, 2);
    },
    clear() {
      events.length = 0;
      droppedEvents = 0;
    },
    stop() {
      if (stopped) return;
      stopped = true;
      observer.disconnect();
      global.clearInterval(sampleTimer);
      global.clearInterval(reportTimer);
      record('harness-stopped', {});
    }
  });

  console.info(
    '[Chess detection harness] Recording page-visible summaries in memory only. ' +
    'Use ChessDetectionHarness.events, .exportJSON(), or .stop().'
  );
})(window);
