# Standalone Camera Chess Analysis Web App: Build Plan

This plan describes an independently built phone web app that looks at a Chess.com board displayed on another screen and draws chess analysis over the phone's live camera preview. It is not a plan to add camera features to the Chrome extension.

## Current implementation baseline

The initial `camera-app/` prototype now has its own static app shell, mobile camera preview, manual four-corner perspective calibration, FEN validation, and local Stockfish analysis with a best-move arrow/evaluation overlay. Its first vertical slice deliberately accepts a user-entered FEN; automatic Chess.com board detection, piece recognition, and move tracking remain future phases. The phone must remain still after manual calibration, or the user must recalibrate.

## 1. Repository boundary and app layout

Create a top-level `camera-app/` directory. Keep all app-owned source, configuration, tests, and app documentation there:

```text
camera-app/
├── package.json
├── index.html
├── public/
│   └── models/                 # Only app-owned/licensed model assets
├── src/
│   ├── app/                    # App startup, lifecycle, top-level state
│   ├── camera/                 # Camera permission, stream, frame capture
│   ├── vision/                 # Board detection, calibration, piece recognition
│   ├── chess/                  # Position state, move validation, FEN
│   ├── engine/                 # Portable web-app engine integration
│   ├── overlay/                # Perspective-aware drawing and HUD
│   └── ui/                     # Setup, status, controls, correction flows
├── tests/
│   ├── fixtures/               # Licensed or project-created test images
│   ├── unit/
│   └── integration/
└── README.md                   # App-specific development and run instructions
```

The exact framework and build tool should be selected during the first phase based on the repository's existing conventions and mobile-browser requirements. Do not copy this tree mechanically if the chosen framework has a clearer standard layout.

### Separation rules

- App-specific dependencies belong in `camera-app/package.json`.
- App source imports only app-owned modules and explicitly approved standalone dependencies.
- Do not add app entry points or camera code to the extension manifest or extension folders.
- Do not assume extension globals such as `window.EngineBridge`, `window.Chess`, or `chrome.runtime`.
- Do not modify the extension as a shortcut to make the app run.
- If shared code becomes worthwhile, define and review a specific shared-package boundary in a later change; do not create an implicit cross-project dependency.

## 2. Phase 0 — Confirm technical choices and test scope

### Work

1. Confirm supported phone browsers and minimum device expectations.
2. Select the initial supported Chess.com board and piece themes.
3. Decide whether vision and engine processing must run entirely on-device for the MVP. Default to on-device processing and no frame uploads.
4. Evaluate candidate board-detection and piece-recognition approaches against representative screenshots and camera captures before committing to a model or library.
5. Check licenses for all candidate models, libraries, engine assets, and test fixtures.
6. Define initial accuracy and overlay-alignment targets after the test set and approach are known.
7. Document the secure camera setup for development: phone `localhost` is not the developer computer; camera access requires HTTPS or a browser-recognized secure origin.

### Deliverables

- Chosen app framework and build approach.
- A small, documented test set covering board themes, orientations, angles, and lighting.
- A selected or short-listed vision approach with licensing notes.
- Measurable initial recognition and overlay-alignment targets.

### Exit checks

- The team can explain how the app will receive camera frames and how it will run on a phone.
- The proposed vision approach can distinguish the required piece classes on representative images.
- There is a documented route to test camera access from a phone without relying on the extension.

## 3. Phase 1 — Create the isolated app shell

### Work

1. Create `camera-app/` with an independent manifest, entry page, source folders, test runner, and app README.
2. Add a minimal mobile layout with a camera-preview region, status area, and setup controls.
3. Add a basic development and production build that does not read or modify the extension manifest.
4. Add repository checks or scripts that make app-specific tests runnable from `camera-app/`.
5. Verify the app can be served to a phone over a supported secure origin.

### Deliverables

- App shell with its own install/build/test commands.
- App setup instructions, including HTTPS or deployment requirements for camera testing.

### Exit checks

- The app builds and its tests run independently.
- Loading the extension and running the app are separate operations.
- No extension source or manifest changes are required.

## 4. Phase 2 — Camera access and preview

### Work

1. Request camera permission only after the user presses a start-camera control.
2. Request a rear-facing camera when the browser supports that constraint; provide camera selection if multiple devices are available.
3. Render the camera stream responsively without cropping away the board unexpectedly.
4. Handle permission denial, missing cameras, unavailable devices, stream errors, and stop/restart lifecycle.
5. Add a clear privacy notice: explain whether frames stay on-device and do not upload them by default.
6. Add a camera test page or harness inside `camera-app/` if it helps test device behavior without coupling to the extension's detection harness.

### Deliverables

- Reliable phone camera preview and controls.
- Visible recovery states for camera setup errors.

### Exit checks

- A user can start, stop, and restart the rear camera on each supported phone/browser.
- Permission and device failures show useful recovery actions.
- The preview remains usable in portrait and landscape layouts.

## 5. Phase 3 — Board detection and calibration

### Work

1. Detect candidate board regions in captured frames.
2. Select the board region and estimate its four corners.
3. Determine grid orientation, including whether the board is rotated 180 degrees.
4. Compute a perspective mapping between the board's canonical 8-by-8 grid and the camera image.
5. Draw a calibration outline and square grid over the preview.
6. Allow user-guided corner/orientation correction when automatic calibration is uncertain.
7. Smooth corner updates across frames to prevent jitter, while allowing recalibration when the phone or screen moves.
8. Handle partial framing and reject board candidates that do not meet minimum geometry/confidence checks.

### Deliverables

- Stable board outline, orientation, and square-to-camera coordinate mapping.
- User correction controls for calibration failures.

### Exit checks

- Board corners and square centers remain aligned within the agreed image-space tolerance on the test set.
- Moving the phone slightly does not cause persistent overlay jumping.
- The app signals when the board is out of frame or calibration is lost.

## 6. Phase 4 — Piece recognition and position confidence

### Work

1. Sample or rectify each of the 64 square regions using the calibrated board mapping.
2. Classify each square as empty or as one of the twelve colored chess piece classes.
3. Attach confidence values to square classifications and the whole-board position.
4. Test supported Chess.com board/piece themes, both board orientations, and common display/camera conditions.
5. Ignore or defer frames with hands, animations, motion blur, glare, or other transient obstructions.
6. Require position stability over an appropriate interval before accepting a new position.
7. Show uncertain squares and offer rescan or manual correction rather than silently forcing a piece identity.

### Deliverables

- Position recognizer with documented supported themes and measured performance.
- Review/correction UI for low-confidence positions.

### Exit checks

- Recognition meets the initial measured target on a held-out test set, not just development examples.
- Uncertain positions are visibly marked and are not passed to the engine as confirmed positions.
- Board rotation and piece-color assignment are tested explicitly.

## 7. Phase 5 — Chess state, move tracking, and FEN

### Work

1. Represent the accepted board position independently from the vision output.
2. Validate piece placement and candidate moves with a chess rules library.
3. Compare successive stable positions and determine whether they represent a legal move, a reset, or a recognition error.
4. Track side to move and game history.
5. Ask the user for initial side to move or other state that cannot be determined from the board image.
6. Maintain castling rights and en-passant state from tracked history; do not infer them from a still image.
7. Generate and validate FEN only when the required position state is known.
8. Provide reset-game, undo/correction, and reinitialize-position controls.

### Deliverables

- Reliable transition from camera recognition to validated chess state and FEN.
- UI for required metadata and correction workflows.

### Exit checks

- Correctly recognized legal moves update the tracked game and FEN.
- Illegal or ambiguous transitions do not overwrite the last confirmed state.
- Side to move and special-move metadata are never silently guessed when they affect correctness.

## 8. Phase 6 — Standalone engine integration

### Work

1. Define a small app-facing analysis interface: submit a validated FEN, receive evaluation and principal variations, cancel stale searches, and report engine status.
2. Bundle or configure a web-compatible Stockfish build and its required assets inside the app's own build.
3. Implement an app-specific worker/bootstrap that loads assets using app URLs rather than Chrome extension URLs or `chrome.runtime`.
4. Port or independently implement the required score normalization and move display behavior.
5. Preserve appropriate depth/strength settings and analysis options from the extension where desired.
6. Debounce searches so repeated camera frames do not trigger duplicate engine work.
7. Clearly report engine startup, working, complete, and failure states.
8. Test engine initialization and searches on supported phones, including memory and thermal behavior.

### Deliverables

- Camera app can analyze a validated FEN without running the extension.
- Engine integration has clear lifecycle, cancellation, and failure reporting.

### Exit checks

- A known test FEN returns valid lines and evaluation on each supported browser class.
- A new position cancels or supersedes stale analysis.
- Engine errors do not leave old arrows presented as current analysis.

## 9. Phase 7 — Perspective-aware analysis overlay

### Work

1. Create a canvas or equivalent overlay layer positioned over the live video.
2. Map chess squares and engine moves into canonical board coordinates.
3. Transform arrows and board-anchored indicators through the current perspective mapping.
4. Render selected extension-inspired elements: best-move arrows, evaluation, and compact analysis HUD.
5. Keep controls accessible without covering important board squares.
6. Update overlay geometry as camera tracking changes and hide or mark it stale when calibration is lost.
7. Clearly distinguish current-position analysis from analysis that is loading or belongs to the previous position.
8. Test overlay alignment at different phone-to-screen distances, angles, and orientations.

### Deliverables

- Live camera preview with analysis graphics aligned to the Chess.com board.
- Responsive controls and visible stale/lost-calibration states.

### Exit checks

- Arrow endpoints align with the intended source and destination squares within the agreed tolerance.
- Overlays track modest camera movement without excessive jitter.
- No analysis is displayed as current while the board state is uncertain or stale.

## 10. Phase 8 — End-to-end testing and hardening

### Work

1. Build a repeatable test matrix: device/browser, board theme, piece set, board orientation, camera angle, lighting, and move type.
2. Test normal moves, captures, promotions, castling, en passant, undo/reset, and interrupted/ambiguous frames.
3. Measure board detection, piece recognition, move-transition accuracy, engine latency, and overlay alignment separately.
4. Test screen artifacts such as moiré, glare, flicker, scaling, and Chess.com animations.
5. Test camera permission revocation, switching cameras, backgrounding the browser, and returning to the app.
6. Add performance controls such as frame sampling and analysis debouncing if device testing demonstrates a need.
7. Ensure app errors are visible and recoverable; avoid treating missing recognition or engine output as success.
8. Verify production builds include all required model/engine assets and do not depend on development-server behavior.

### Deliverables

- End-to-end test report with measured results and known limitations.
- Production build and app-specific installation/run documentation.

### Exit checks

- The acceptance goals in `camera-analysis-web-app-goals.md` are met or explicitly revised based on measured results.
- Unsupported scenarios and recovery steps are documented.
- The app can be built, tested, and run without changing or loading the extension.

## 11. Suggested initial MVP boundary

For the first end-to-end milestone, limit support to:

- One phone browser and a small set of tested devices.
- A Chess.com board displayed on a separate screen.
- A limited, explicitly documented set of board and piece themes.
- A user-confirmed initial position and orientation.
- Stable-position recognition with manual correction.
- Local engine analysis of confirmed positions.
- Best-move arrows and a compact evaluation display in the phone camera preview.

Defer broad theme support, automatic game-state inference from arbitrary midgames, physical-board recognition, and advanced HUD features until this narrow path is reliable.
