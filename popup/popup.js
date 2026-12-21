(function () {
  'use strict';

  const DEFAULT_SETTINGS = {
    enabled: true,
    mode: 'max',
    depth: 16,
    elo: 1600,
    arrowCount: 3,
    arrowOpacity: 90,
    showEvalBar: true,
    showMoveBadges: true,
    showSparkline: true,
    useCloudCache: true,
    hideEnemyPercentages: false,
    hideEnemyArrows: false,
    rememberMe: true,
    autoPause: true
  };

  let current = { ...DEFAULT_SETTINGS };

  const els = {
    enabled: document.getElementById('enabled'),
    controls: document.getElementById('controls'),
    depthGroup: document.getElementById('depth-group'),
    eloGroup: document.getElementById('elo-group'),
    elo: document.getElementById('elo'),
    eloValue: document.getElementById('elo-value'),
    arrowOpacity: document.getElementById('arrowOpacity'),
    opacityValue: document.getElementById('opacity-value'),
    showEvalBar: document.getElementById('showEvalBar'),
    showMoveBadges: document.getElementById('showMoveBadges'),
    showSparkline: document.getElementById('showSparkline'),
    useCloudCache: document.getElementById('useCloudCache'),
    hideEnemyPercentages: document.getElementById('hideEnemyPercentages'),
    hideEnemyArrows: document.getElementById('hideEnemyArrows'),
    rememberMe: document.getElementById('rememberMe'),
    autoPause: document.getElementById('autoPause'),
    dashboardBtn: document.getElementById('dashboard-btn'),
    resetBtn: document.getElementById('reset-btn'),
    saveStatus: document.getElementById('save-status'),
    modeButtons: Array.from(document.querySelectorAll('[data-mode]')),
    depthButtons: Array.from(document.querySelectorAll('[data-depth]')),
    arrowButtons: Array.from(document.querySelectorAll('[data-arrows]'))
  };

  function renderUI() {
    els.enabled.checked = Boolean(current.enabled);
    els.controls.classList.toggle('disabled', !current.enabled);

    els.depthGroup.classList.toggle('hidden', current.mode !== 'max');
    els.eloGroup.classList.toggle('hidden', current.mode !== 'elo');

    els.elo.value = String(current.elo);
    els.eloValue.textContent = String(current.elo);

    els.arrowOpacity.value = String(current.arrowOpacity);
    els.opacityValue.textContent = `${current.arrowOpacity}%`;

    els.showEvalBar.checked = Boolean(current.showEvalBar);
    els.showMoveBadges.checked = Boolean(current.showMoveBadges);
    els.showSparkline.checked = Boolean(current.showSparkline);
    els.useCloudCache.checked = Boolean(current.useCloudCache);
    els.hideEnemyPercentages.checked = Boolean(current.hideEnemyPercentages);
    els.hideEnemyArrows.checked = Boolean(current.hideEnemyArrows);
    els.rememberMe.checked = Boolean(current.rememberMe);
    els.autoPause.checked = Boolean(current.autoPause);

    for (const btn of els.modeButtons) {
      btn.classList.toggle('active', btn.dataset.mode === current.mode);
    }
    for (const btn of els.depthButtons) {
      btn.classList.toggle('active', Number(btn.dataset.depth) === Number(current.depth));
    }
    for (const btn of els.arrowButtons) {
      btn.classList.toggle('active', Number(btn.dataset.arrows) === Number(current.arrowCount));
    }
  }

  let statusTimer = null;
  function flashSaved(msg = 'Saved & synced') {
    els.saveStatus.textContent = msg;
    if (statusTimer) clearTimeout(statusTimer);
    statusTimer = setTimeout(() => {
      els.saveStatus.textContent = 'Synced live';
    }, 1200);
  }

  function updateSetting(patch, statusMsg) {
    current = { ...current, ...patch };
    renderUI();
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.set(patch, () => flashSaved(statusMsg));
    }
  }

  function bindEvents() {
    els.enabled.addEventListener('change', () => updateSetting({ enabled: els.enabled.checked }));

    for (const btn of els.modeButtons) {
      btn.addEventListener('click', () => updateSetting({ mode: btn.dataset.mode }));
    }
    for (const btn of els.depthButtons) {
      btn.addEventListener('click', () => updateSetting({ depth: Number(btn.dataset.depth) }));
    }
    for (const btn of els.arrowButtons) {
      btn.addEventListener('click', () => updateSetting({ arrowCount: Number(btn.dataset.arrows) }));
    }

    els.elo.addEventListener('input', () => {
      els.eloValue.textContent = els.elo.value;
    });
    els.elo.addEventListener('change', () => {
      updateSetting({ elo: Number(els.elo.value) });
    });

    els.arrowOpacity.addEventListener('input', () => {
      els.opacityValue.textContent = `${els.arrowOpacity.value}%`;
    });
    els.arrowOpacity.addEventListener('change', () => {
      updateSetting({ arrowOpacity: Number(els.arrowOpacity.value) });
    });

    els.showEvalBar.addEventListener('change', () => updateSetting({ showEvalBar: els.showEvalBar.checked }));
    els.showMoveBadges.addEventListener('change', () => updateSetting({ showMoveBadges: els.showMoveBadges.checked }));
    els.showSparkline.addEventListener('change', () => updateSetting({ showSparkline: els.showSparkline.checked }));
    els.useCloudCache.addEventListener('change', () => updateSetting({ useCloudCache: els.useCloudCache.checked }));
    els.hideEnemyPercentages.addEventListener('change', () => updateSetting({ hideEnemyPercentages: els.hideEnemyPercentages.checked }));
    els.hideEnemyArrows.addEventListener('change', () => updateSetting({ hideEnemyArrows: els.hideEnemyArrows.checked }));
    els.rememberMe.addEventListener('change', () => updateSetting({ rememberMe: els.rememberMe.checked }));
    els.autoPause.addEventListener('change', () => updateSetting({ autoPause: els.autoPause.checked }));

    els.dashboardBtn.addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'OPEN_DASHBOARD' });
    });

    els.resetBtn.addEventListener('click', () => {
      updateSetting({ ...DEFAULT_SETTINGS }, 'Defaults restored');
    });
  }

  function init() {
    bindEvents();
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get(DEFAULT_SETTINGS, (stored) => {
        current = { ...DEFAULT_SETTINGS, ...stored };
        renderUI();
      });
    } else {
      renderUI();
    }
  }

  init();
})();
