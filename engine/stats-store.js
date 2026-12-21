/**
 * Persistent game-history and session-statistics store.
 * Exposes window.GameStatsStore.
 */
(function (root) {
  'use strict';

  const STORAGE_KEY = 'cao_game_history';
  const MAX_GAMES = 250;

  let activeGame = null;

  function storageGet(callback) {
    if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) {
      callback([]);
      return;
    }
    chrome.storage.local.get([STORAGE_KEY], (stored) => {
      const games = stored && Array.isArray(stored[STORAGE_KEY]) ? stored[STORAGE_KEY] : [];
      callback(games);
    });
  }

  function storageSet(games, callback) {
    if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) {
      if (callback) callback();
      return;
    }
    chrome.storage.local.set({ [STORAGE_KEY]: games }, () => {
      if (callback) callback();
    });
  }

  function startGame(meta = {}) {
    activeGame = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      startedAt: new Date().toISOString(),
      endedAt: null,
      site: meta.site || location.hostname || 'Unknown',
      adapter: meta.adapter || 'generic',
      result: '*',
      resultLabel: 'In progress',
      gradeCounts: { BEST: 0, EXCELLENT: 0, GOOD: 0, INACCURACY: 0, MISTAKE: 0, BLUNDER: 0 },
      moves: [],
      positions: 0
    };
    return activeGame;
  }

  function recordGrade(grade) {
    if (!activeGame || !grade) return;
    const key = String(grade.key || '').toUpperCase();
    if (!(key in activeGame.gradeCounts)) activeGame.gradeCounts[key] = 0;
    activeGame.gradeCounts[key] += 1;
    activeGame.moves.push({
      at: new Date().toISOString(),
      grade: key,
      fen: grade.fen || null
    });
  }

  function recordPosition(fen) {
    if (!activeGame) startGame();
    activeGame.positions += 1;
    if (activeGame.positions > 500) activeGame.positions = 500;
    activeGame.lastFen = fen || null;
  }

  function finishGame(info = null) {
    if (!activeGame) return;
    activeGame.endedAt = new Date().toISOString();
    activeGame.resultLabel = info && info.text ? info.text : 'Finished';
    if (info && info.hint === 'win_or_white') activeGame.result = '1-0';
    else if (info && info.hint === 'loss_or_black') activeGame.result = '0-1';
    else if (info && info.hint === 'draw') activeGame.result = '1/2-1/2';
    else activeGame.result = '*';

    storageGet((games) => {
      const finished = activeGame;
      activeGame = null;
      games.unshift(finished);
      storageSet(games.slice(0, MAX_GAMES));
    });
  }

  function getGames(callback) {
    storageGet((games) => callback(games));
  }

  function getStats(callback) {
    storageGet((games) => {
      let wins = 0;
      let losses = 0;
      let draws = 0;
      let moves = 0;
      let blunders = 0;
      const bySite = {};

      for (const game of games) {
        if (game.result === '1-0') wins += 1;
        else if (game.result === '0-1') losses += 1;
        else if (game.result === '1/2-1/2') draws += 1;
        moves += Array.isArray(game.moves) ? game.moves.length : 0;
        blunders += game.gradeCounts && typeof game.gradeCounts.BLUNDER === 'number'
          ? game.gradeCounts.BLUNDER
          : 0;
        const site = game.site || 'Unknown';
        bySite[site] = (bySite[site] || 0) + 1;
      }

      callback({
        games: games.length,
        wins,
        losses,
        draws,
        moves,
        blunders,
        bySite
      });
    });
  }

  function clear(callback) {
    storageSet([], () => {
      activeGame = null;
      if (callback) callback();
    });
  }

  root.GameStatsStore = {
    STORAGE_KEY,
    startGame,
    recordGrade,
    recordPosition,
    finishGame,
    getGames,
    getStats,
    clear
  };
})(typeof window !== 'undefined' ? window : globalThis);
