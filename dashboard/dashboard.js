(function () {
  'use strict';

  let allGames = [];

  function formatDate(value) {
    if (!value) return 'Unknown';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? 'Unknown' : date.toLocaleString();
  }

  function markText(game) {
    const counts = game.gradeCounts || {};
    return [
      `${counts.BEST || 0} best`,
      `${counts.INACCURACY || 0} inaccuracies`,
      `${counts.MISTAKE || 0} mistakes`,
      `${counts.BLUNDER || 0} blunders`
    ].join(' / ');
  }

  function resultClass(result) {
    if (result === '1-0') return 'win';
    if (result === '0-1') return 'loss';
    return '';
  }

  function render() {
    const filter = document.getElementById('site-filter').value;
    const games = filter ? allGames.filter((game) => game.site === filter) : allGames;
    const body = document.getElementById('history-body');
    body.textContent = '';

    document.getElementById('empty-state').style.display = games.length ? 'none' : 'block';

    for (const game of games) {
      const row = document.createElement('tr');
      const cells = [
        formatDate(game.startedAt),
        game.site || 'Unknown',
        game.result || '*',
        String(Array.isArray(game.moves) ? game.moves.length : 0),
        markText(game)
      ];
      for (let i = 0; i < cells.length; i += 1) {
        const td = document.createElement('td');
        td.textContent = cells[i];
        if (i === 2) {
          td.className = `result ${resultClass(game.result)}`;
          td.title = game.resultLabel || '';
        }
        if (i === 4) td.className = 'marks';
        row.appendChild(td);
      }
      body.appendChild(row);
    }
  }

  function load() {
    chrome.storage.local.get(['cao_game_history'], (stored) => {
      allGames = stored && Array.isArray(stored.cao_game_history) ? stored.cao_game_history : [];

      let wins = 0;
      let losses = 0;
      let draws = 0;
      let moves = 0;
      let blunders = 0;
      const sites = new Set();

      for (const game of allGames) {
        if (game.result === '1-0') wins += 1;
        if (game.result === '0-1') losses += 1;
        if (game.result === '1/2-1/2') draws += 1;
        if (Array.isArray(game.moves)) moves += game.moves.length;
        if (game.gradeCounts) blunders += Number(game.gradeCounts.BLUNDER || 0);
        if (game.site) sites.add(game.site);
      }

      document.getElementById('stat-games').textContent = String(allGames.length);
      document.getElementById('stat-wins').textContent = String(wins);
      document.getElementById('stat-draws').textContent = String(draws);
      document.getElementById('stat-losses').textContent = String(losses);
      document.getElementById('stat-moves').textContent = String(moves);
      document.getElementById('stat-blunders').textContent = String(blunders);

      const filter = document.getElementById('site-filter');
      filter.textContent = '';
      const allOption = document.createElement('option');
      allOption.value = '';
      allOption.textContent = 'All sites';
      filter.appendChild(allOption);
      for (const site of Array.from(sites).sort()) {
        const option = document.createElement('option');
        option.value = site;
        option.textContent = site;
        filter.appendChild(option);
      }
      render();
    });
  }

  document.getElementById('site-filter').addEventListener('change', render);
  document.getElementById('clear-history').addEventListener('click', () => {
    if (!window.confirm('Clear all Chess Atelier game history?')) return;
    chrome.storage.local.set({ cao_game_history: [] }, () => load());
  });

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === 'local' && changes.cao_game_history) load();
  });

  load();
})();
