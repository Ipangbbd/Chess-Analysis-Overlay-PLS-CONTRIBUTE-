# Standalone Camera Chess Analysis Web App: Goals

## Purpose

Build a separate, mobile-friendly web app that uses a phone's back camera to view a Chess.com board displayed on another screen. The app recognizes the board position, analyzes it with a chess engine, and draws analysis graphics over the live camera preview.

The app is a camera-based companion. It does not inject scripts into Chess.com, read the browser page, or change the Chess.com screen. Arrows and evaluation appear on the phone.

## Intended user flow

1. The user opens the standalone app in a mobile browser.
2. The user grants camera permission and selects the rear-facing camera.
3. The app shows a live preview and instructions for framing the Chess.com board on a computer or other screen.
4. The user aligns the board and confirms its orientation, if needed.
5. The app detects the board, recognizes the pieces, and presents the detected position for confirmation.
6. The app analyzes the position and overlays best-move arrows, evaluation, and other supported HUD information on the phone's camera preview.
7. After a move is made on the displayed Chess.com board, the app detects the changed position, validates it against the tracked game, and refreshes the analysis.
8. If the board cannot be read confidently, the app indicates the uncertainty and offers a way to retry or correct the position.

## Product goals

### Primary goals

- Provide the useful analysis experience of the existing extension in a standalone phone web app.
- Recognize a Chess.com board from a live camera feed without relying on website DOM access, browser-extension APIs, or extension state.
- Keep the analysis overlay visually aligned with the board in the camera preview, including when the phone or screen is slightly angled.
- Analyze only a stable, validated position; do not present guessed or stale positions as if they were certain.
- Track the game over time so moves update the position and analysis rather than treating every frame as an unrelated board.
- Keep the first implementation bounded to Chess.com boards displayed on another screen. Expand to physical boards or other chess sites only as separate future work.

### Secondary goals

- Prefer local camera processing and local engine analysis where practical.
- Make camera permission, board alignment, scan confidence, analysis state, and recovery actions clear to the user.
- Support common Chess.com board and piece themes, with a documented path for adding more.
- Keep the app installable as a PWA if the chosen framework and browser support allow it.

## Explicit non-goals for the first version

- Injecting the overlay into the Chess.com page or changing what appears on the computer screen.
- Reading Chess.com account data, game APIs, page DOM, or network traffic.
- Supporting every physical chessboard, chess set, lighting setup, or camera angle.
- Automatically determining all game metadata from one image. A single board image does not reveal whose turn it is or all castling rights.
- Replacing or modifying the existing Chrome extension as part of the initial web-app implementation.
- Requiring a cloud vision service or uploading camera frames. Any future remote processing must be explicitly designed, disclosed, and opt-in.

## Scope and separation from the extension

The app must live in its own top-level `camera-app/` directory, with its own entry point, dependency manifest, source tree, tests, and setup instructions. It must build and run independently of the extension.

The first implementation should not:

- Add camera-app source files to the extension's `content/`, `engine/`, `popup/`, or `background/` directories.
- Change `manifest.json` to add camera-app behavior.
- Depend on `chrome.runtime`, extension-only resource URLs, or extension storage.
- Import extension content scripts or rely on globals created by them.
- Change extension behavior as a side effect of building or running the app.

The current extension's analysis and evaluation behavior can guide the app. Any shared code must be a deliberate, separately reviewed decision; the initial goal is clear isolation, not opportunistic code sharing.

## Core functional requirements

### Camera and board setup

- Request camera access only after a clear user action.
- Prefer the rear camera and provide a camera-switch control when available.
- Show actionable framing guidance and the detected board boundary.
- Handle camera denial, no camera, device changes, and video startup failures visibly.
- Allow the user to confirm board orientation and side to move when inference is uncertain.

### Position recognition and tracking

- Detect the board boundary and map its image coordinates to the 8-by-8 square grid.
- Recognize each square as empty or containing a piece and identify the piece color and type.
- Track confidence at the square and position level.
- Wait for hands or transient visual changes to clear before accepting a new position.
- Validate candidate positions and transitions with chess rules.
- Track turn, castling rights, and other FEN state that cannot be inferred reliably from pixels alone.
- Provide correction/retry controls instead of silently accepting a low-confidence position.

### Analysis and overlay

- Convert accepted positions into valid FEN and analyze them with a bundled or otherwise explicitly configured chess engine.
- Present the best-move arrow or arrows, evaluation, and selected equivalent HUD information from the extension.
- Map overlay coordinates through the detected board geometry so graphics align with the perspective of the screen in the camera image.
- Avoid running a new engine search for every camera frame. Analyze after a stable, accepted position change.
- Clearly show when the app is calibrating, recognizing, analyzing, ready, or unable to read the position.

## Quality and acceptance goals

The first release is acceptable when:

- It runs from the `camera-app/` directory without loading or modifying the extension.
- On a supported phone/browser, the user can grant camera access and see a live rear-camera preview.
- The user can frame a supported Chess.com board shown on another screen and confirm the detected starting position.
- For a documented set of supported board/piece themes and test positions, recognition produces the correct piece placement and orientation at a target accuracy agreed before implementation.
- A confirmed legal position produces the same analysis result format and core evaluation behavior intended by the extension.
- Overlay arrows land on their intended squares in the live preview, including at a modest camera angle.
- A move produces an updated position and analysis; transient occlusion does not immediately create a false move.
- Low-confidence reads, unsupported positions, camera failures, and engine failures are visible and recoverable.
- Test coverage includes recognition, game-state/FEN handling, coordinate mapping, and independent app startup.

Numeric recognition and alignment targets should be set after collecting representative test images and selecting the vision approach. They should not be claimed before measurement.

## Main risks and constraints

- **Visual variation:** Chess.com board colors, piece sets, animations, screen scaling, and display quality affect recognition.
- **Camera artifacts:** Glare, moiré patterns, refresh flicker, blur, perspective, and low light can make squares or pieces hard to read.
- **Position metadata:** Side to move, castling rights, and en-passant state are not always visible in a still image.
- **Overlay stability:** Camera movement and noisy corner detection can make arrows jitter unless board geometry is smoothed and periodically recalibrated.
- **Mobile performance:** Vision and engine analysis compete for CPU/GPU, battery, and thermal budget.
- **Secure camera context:** Browser camera access requires a secure context. On a phone, `localhost` refers to the phone itself, not the developer's computer. Local-network development generally needs HTTPS configured for the phone, or the app must be served from an HTTPS deployment.
- **Model and asset licensing:** Any vision model, chess engine, or third-party assets must have licenses compatible with the intended distribution.
