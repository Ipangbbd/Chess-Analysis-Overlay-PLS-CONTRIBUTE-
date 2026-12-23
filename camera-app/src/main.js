import { createBoardTransform, projectBoardPoint, squareCenter } from './geometry.js';
import { STARTING_FEN, validateFen } from './fen.js';
import { formatWhiteScore, StockfishEngine } from './stockfish-engine.js';

const elements = {
  stage: document.querySelector('#camera-stage'),
  video: document.querySelector('#camera-video'),
  canvas: document.querySelector('#analysis-canvas'),
  emptyCamera: document.querySelector('#empty-camera'),
  status: document.querySelector('#app-status'),
  statusDot: document.querySelector('#status-dot'),
  startCamera: document.querySelector('#start-camera'),
  stopCamera: document.querySelector('#stop-camera'),
  startCalibration: document.querySelector('#start-calibration'),
  resetCalibration: document.querySelector('#reset-calibration'),
  cornerHint: document.querySelector('#corner-hint'),
  cornerCount: document.querySelector('#corner-count'),
  orientation: document.querySelector('#orientation'),
  fenInput: document.querySelector('#fen-input'),
  analyze: document.querySelector('#analyze-position'),
  resetPosition: document.querySelector('#reset-position'),
  analysisBadge: document.querySelector('#analysis-badge'),
  evaluation: document.querySelector('#evaluation-value'),
  bestMove: document.querySelector('#best-move-value')
};

const state = {
  stream: null,
  calibrating: false,
  corners: [],
  transform: null,
  engine: null,
  bestLine: null,
  currentSearchId: 0
};

elements.fenInput.value = STARTING_FEN;

function setStatus(message, tone = 'idle') {
  elements.status.textContent = message;
  elements.statusDot.dataset.state = tone;
}

function getVideoRect() {
  const stageRect = elements.stage.getBoundingClientRect();
  const videoWidth = elements.video.videoWidth;
  const videoHeight = elements.video.videoHeight;
  if (!videoWidth || !videoHeight) return null;

  const scale = Math.min(stageRect.width / videoWidth, stageRect.height / videoHeight);
  const width = videoWidth * scale;
  const height = videoHeight * scale;
  return {
    left: (stageRect.width - width) / 2,
    top: (stageRect.height - height) / 2,
    width,
    height,
    stageWidth: stageRect.width,
    stageHeight: stageRect.height
  };
}

function resizeCanvas() {
  const rect = elements.stage.getBoundingClientRect();
  const pixelRatio = window.devicePixelRatio || 1;
  elements.canvas.width = Math.max(1, Math.round(rect.width * pixelRatio));
  elements.canvas.height = Math.max(1, Math.round(rect.height * pixelRatio));
  const context = elements.canvas.getContext('2d');
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  renderOverlay();
}

function normalizedToStage(point, videoRect) {
  return {
    x: videoRect.left + point.x * videoRect.width,
    y: videoRect.top + point.y * videoRect.height
  };
}

function drawArrow(context, start, end, size) {
  const angle = Math.atan2(end.y - start.y, end.x - start.x);
  const headLength = size * 2.2;
  context.save();
  context.strokeStyle = 'rgba(86, 191, 122, 0.93)';
  context.fillStyle = 'rgba(86, 191, 122, 0.93)';
  context.lineWidth = size;
  context.lineCap = 'round';
  context.shadowColor = 'rgba(0, 0, 0, 0.75)';
  context.shadowBlur = size * 1.2;
  context.beginPath();
  context.moveTo(start.x, start.y);
  context.lineTo(end.x - Math.cos(angle) * headLength * 0.55, end.y - Math.sin(angle) * headLength * 0.55);
  context.stroke();
  context.beginPath();
  context.moveTo(end.x, end.y);
  context.lineTo(
    end.x - headLength * Math.cos(angle - Math.PI / 6),
    end.y - headLength * Math.sin(angle - Math.PI / 6)
  );
  context.lineTo(
    end.x - headLength * Math.cos(angle + Math.PI / 6),
    end.y - headLength * Math.sin(angle + Math.PI / 6)
  );
  context.closePath();
  context.fill();
  context.restore();
}

function renderOverlay() {
  const context = elements.canvas.getContext('2d');
  const stageRect = elements.stage.getBoundingClientRect();
  const pixelRatio = window.devicePixelRatio || 1;
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  context.clearRect(0, 0, stageRect.width, stageRect.height);

  const videoRect = getVideoRect();
  if (!videoRect) return;

  const stageCorners = state.corners.map((corner) => normalizedToStage(corner, videoRect));
  if (stageCorners.length > 0) {
    context.save();
    context.lineWidth = 2;
    context.strokeStyle = 'rgba(229, 199, 121, 0.95)';
    context.fillStyle = 'rgba(229, 199, 121, 0.95)';
    context.shadowColor = 'rgba(0, 0, 0, 0.8)';
    context.shadowBlur = 5;
    context.beginPath();
    stageCorners.forEach((corner, index) => {
      if (index === 0) context.moveTo(corner.x, corner.y);
      else context.lineTo(corner.x, corner.y);
    });
    if (stageCorners.length === 4) {
      context.closePath();
      context.fillStyle = 'rgba(229, 199, 121, 0.09)';
      context.fill();
    }
    context.stroke();
    for (const corner of stageCorners) {
      context.beginPath();
      context.arc(corner.x, corner.y, 4, 0, Math.PI * 2);
      context.fillStyle = 'rgba(255, 224, 145, 0.98)';
      context.fill();
    }
    context.restore();
  }

  if (!state.transform || !state.bestLine || !state.bestLine.pv.length) return;
  const uci = state.bestLine.pv[0];
  if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) return;

  const orientation = elements.orientation.value;
  const from = squareCenter(uci.slice(0, 2), orientation);
  const to = squareCenter(uci.slice(2, 4), orientation);
  const projectedFrom = normalizedToStage(projectBoardPoint(state.transform, from.x, from.y), videoRect);
  const projectedTo = normalizedToStage(projectBoardPoint(state.transform, to.x, to.y), videoRect);
  drawArrow(context, projectedFrom, projectedTo, Math.max(3, videoRect.width / 105));
}

async function startCamera() {
  if (!window.isSecureContext) {
    const origin = window.location.origin;
    setStatus(`Camera blocked on ${origin}: Android Chrome requires HTTPS for LAN camera access. For local testing, add this exact origin at chrome://flags/#unsafely-treat-insecure-origin-as-secure, enable the flag, relaunch Chrome, then reopen this link. Remove the override after testing.`, 'error');
    return;
  }
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
    setStatus('This browser does not provide camera access. Open the app in a supported, up-to-date mobile browser.', 'error');
    return;
  }

  elements.startCamera.disabled = true;
  setStatus('Requesting camera permission…', 'working');
  try {
    state.stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 1920 },
        height: { ideal: 1080 }
      }
    });
    elements.video.srcObject = state.stream;
    await elements.video.play();
    elements.emptyCamera.hidden = true;
    elements.startCamera.disabled = true;
    elements.stopCamera.disabled = false;
    elements.startCalibration.disabled = false;
    elements.resetCalibration.disabled = false;
    resizeCanvas();
    setStatus('Camera is live. Set the four board corners to align the overlay.', 'ready');
  } catch (error) {
    if (state.stream) {
      for (const track of state.stream.getTracks()) track.stop();
      state.stream = null;
    }
    elements.video.srcObject = null;
    elements.startCamera.disabled = false;
    const message = error && error.name === 'NotAllowedError'
      ? 'Camera permission was denied. Allow camera access in the browser settings and try again.'
      : error && error.name === 'NotFoundError'
        ? 'No camera was found on this device.'
        : `Could not start the camera: ${error.message || 'unknown camera error'}`;
    setStatus(message, 'error');
  }
}

function stopCamera() {
  if (state.stream) {
    for (const track of state.stream.getTracks()) track.stop();
    state.stream = null;
  }
  elements.video.srcObject = null;
  elements.emptyCamera.hidden = false;
  elements.startCamera.disabled = false;
  elements.stopCamera.disabled = true;
  elements.startCalibration.disabled = true;
  state.calibrating = false;
  elements.cornerHint.hidden = true;
  setStatus('Camera is off. Start it when ready.');
  renderOverlay();
}

function beginCalibration() {
  if (!state.stream) {
    setStatus('Start the camera before setting board corners.', 'error');
    return;
  }
  state.corners = [];
  state.transform = null;
  state.bestLine = null;
  state.calibrating = true;
  elements.analysisBadge.hidden = true;
  elements.cornerHint.hidden = false;
  elements.cornerCount.textContent = '0 / 4 corners';
  setStatus('Tap the board corners clockwise, starting at the top-left in the camera view.', 'working');
  renderOverlay();
}

function handleCalibrationTap(event) {
  if (!state.calibrating) return;
  const videoRect = getVideoRect();
  if (!videoRect) return;

  const stageRect = elements.stage.getBoundingClientRect();
  const stageX = event.clientX - stageRect.left;
  const stageY = event.clientY - stageRect.top;
  const x = (stageX - videoRect.left) / videoRect.width;
  const y = (stageY - videoRect.top) / videoRect.height;
  if (x < 0 || x > 1 || y < 0 || y > 1) return;

  state.corners.push({ x, y });
  elements.cornerCount.textContent = `${state.corners.length} / 4 corners`;
  if (state.corners.length === 4) {
    try {
      state.transform = createBoardTransform(state.corners);
      state.calibrating = false;
      elements.cornerHint.hidden = true;
      setStatus('Board alignment saved. Enter a FEN to analyze and draw its best move.', 'ready');
    } catch (error) {
      state.corners = [];
      state.transform = null;
      elements.cornerCount.textContent = '0 / 4 corners';
      setStatus(error.message, 'error');
    }
  }
  renderOverlay();
}

function handleEngineStatus(tone, message) {
  setStatus(message, tone);
}

function handleEngineUpdate(update) {
  if (update.searchId !== state.currentSearchId) return;
  state.bestLine = update.lines[0] || null;
  if (state.bestLine) {
    elements.analysisBadge.hidden = false;
    elements.evaluation.textContent = formatWhiteScore(state.bestLine.whiteScore);
    const move = state.bestLine.pv[0] || '';
    elements.bestMove.textContent = move.length >= 4 ? `${move.slice(0, 2)} → ${move.slice(2, 4)}` : 'Best line found';
    setStatus(`Analysis updated at depth ${state.bestLine.depth}.`, 'ready');
  }
  renderOverlay();
}

async function analyzePosition() {
  let position;
  try {
    position = validateFen(elements.fenInput.value);
  } catch (error) {
    elements.analysisBadge.hidden = true;
    state.bestLine = null;
    renderOverlay();
    setStatus(error.message, 'error');
    return;
  }

  elements.analyze.disabled = true;
  elements.analysisBadge.hidden = false;
  elements.evaluation.textContent = '…';
  elements.bestMove.textContent = 'Preparing local engine';
  state.bestLine = null;
  renderOverlay();

  try {
    if (!state.engine) {
      state.engine = new StockfishEngine({
        onStatus: handleEngineStatus,
        onUpdate: handleEngineUpdate
      });
    }
    await state.engine.start();
    state.currentSearchId = state.engine.analyze(position.fen, position.activeColor);
    setStatus('Analyzing the confirmed FEN locally…', 'working');
  } catch (error) {
    setStatus(`Engine could not start: ${error.message}`, 'error');
    elements.bestMove.textContent = 'Engine unavailable';
  } finally {
    elements.analyze.disabled = false;
  }
}

elements.startCamera.addEventListener('click', startCamera);
elements.stopCamera.addEventListener('click', stopCamera);
elements.startCalibration.addEventListener('click', beginCalibration);
elements.resetCalibration.addEventListener('click', () => {
  state.calibrating = false;
  state.corners = [];
  state.transform = null;
  elements.cornerHint.hidden = true;
  renderOverlay();
  setStatus(state.stream ? 'Board alignment cleared.' : 'Camera is off. Start it when ready.', state.stream ? 'ready' : 'idle');
});
elements.stage.addEventListener('pointerdown', handleCalibrationTap);
elements.orientation.addEventListener('change', renderOverlay);
elements.analyze.addEventListener('click', analyzePosition);
elements.resetPosition.addEventListener('click', () => {
  elements.fenInput.value = STARTING_FEN;
  setStatus('Starting position loaded. Analyze it when ready.', 'ready');
});
window.addEventListener('resize', resizeCanvas);
window.addEventListener('orientationchange', resizeCanvas);
window.addEventListener('pagehide', () => {
  stopCamera();
  if (state.engine) state.engine.destroy();
});

resizeCanvas();
