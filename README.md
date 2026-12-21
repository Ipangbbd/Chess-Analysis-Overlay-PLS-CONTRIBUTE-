# Chess Analysis Overlay (Chrome Extension — Manifest V3)

Non-blocking SVG & dark-glass HUD analysis overlay for Lichess (`analysis`/`study`), Chess.com, and `localhost` test boards.

## Features

- **4-Layer Pipeline**
  1. `content/board-tracker.js`: Site-specific DOM adapters (`cg-board` for Lichess, `wc-chess-board` / `.board` for Chess.com), automatic turn inference from last-move highlights, castling rights tracking, en passant detection, `120ms` debounced `MutationObserver`, and `chess.js` FEN validation.
  2. `engine/engine-bridge.js`: MV3 Blob Web Worker running single-threaded `stockfish.wasm` (no `SharedArrayBuffer` / COOP / COEP required) with MultiPV 3, `Max Analysis` (depth `12`/`16`/`20`) and `ELO Calibrated` (`UCI_LimitStrength` + `UCI_Elo` `1000–2800`), plus parallel Lichess Cloud Eval fast-path (`400ms` timeout).
  3. `engine/openings.js` + `EvalMath`: Win% conversion, move-quality classification (`Best`, `Excellent`, `Good`, `Inaccuracy`, `Mistake`, `Blunder`), and ~130+ ECO opening lines.
  4. `content/content.js` + `content/overlay.css`: Percentage-based `800×800` SVG overlay (`pointer-events: none`), MultiPV arrows with overlap offset, Win%/mate pills, move-quality badges, animated vertical eval bar, and draggable mini-HUD.
- **Popup (`popup/`)**: Dark-mode settings UI with live sync, Remember Me, Auto-Pause, and Dashboard access.
- **Game Intelligence**: Persistent game history, move-grade stats, material balance, threat radar, and tactical motifs.
- **Atelier Dashboard (`dashboard/`)**: Cross-site game summary, result filtering, history table, and archive clearing.

## Directory Structure

```text
chess-analysis-overlay/
├── manifest.json
├── popup/
│   ├── popup.html
│   ├── popup.css
│   └── popup.js
├── dashboard/
│   ├── dashboard.html
│   ├── dashboard.css
│   └── dashboard.js
├── content/
│   ├── content.js
│   ├── board-tracker.js
│   └── overlay.css
├── engine/
│   ├── engine-bridge.js
│   ├── openings.js
│   └── stats-store.js
├── lib/
│   ├── chess.min.js        (chess.js 0.10.3 UMD/global)
│   ├── stockfish.js        (stockfish@16.0.0 single-threaded JS loader)
│   └── stockfish.wasm      (stockfish@16.0.0 single-threaded WASM binary)
└── README.md
```

## Library Assets (`lib/`)

The three bundled libraries are already downloaded in `lib/`. To re-download or refresh them:

### Windows PowerShell

```powershell
New-Item -ItemType Directory -Force -Path "lib" | Out-Null
Invoke-WebRequest -Uri "https://cdnjs.cloudflare.com/ajax/libs/chess.js/0.10.3/chess.min.js" -OutFile "lib/chess.min.js" -UseBasicParsing
Invoke-WebRequest -Uri "https://cdn.jsdelivr.net/npm/stockfish@16.0.0/src/stockfish-nnue-16-single.js" -OutFile "lib/stockfish.js" -UseBasicParsing
Invoke-WebRequest -Uri "https://cdn.jsdelivr.net/npm/stockfish@16.0.0/src/stockfish-nnue-16-single.wasm" -OutFile "lib/stockfish.wasm" -UseBasicParsing
```

### macOS / Linux (`curl`)

```bash
mkdir -p lib
curl -L -o lib/chess.min.js "https://cdnjs.cloudflare.com/ajax/libs/chess.js/0.10.3/chess.min.js"
curl -L -o lib/stockfish.js "https://cdn.jsdelivr.net/npm/stockfish@16.0.0/src/stockfish-nnue-16-single.js"
curl -L -o lib/stockfish.wasm "https://cdn.jsdelivr.net/npm/stockfish@16.0.0/src/stockfish-nnue-16-single.wasm"
```

## Installation in Chrome

1. Open `chrome://extensions` in Google Chrome (or any Chromium browser).
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked**.
4. Select the `chess-analysis-overlay` folder (the folder containing `manifest.json`).
5. Navigate to a Lichess analysis/study board (`https://lichess.org/...`), a Chess.com analysis board (`https://www.chess.com/...`), or a local board on `http://localhost/...`.
6. Click the extension toolbar icon to configure **Master Toggle**, **Engine Mode**, **Depth / Target ELO**, **Arrows Count**, **Eval Bar**, **Move Badges**, and **Lichess Cloud Cache**.

## Notes & Troubleshooting

- **Manual Turn Override:** If you jump mid-game via FEN/PGN without a last-move highlight, click the **Turn: White / Black** button inside the floating mini-HUD.
- **MV3 Security:** Zero remote JS execution, zero `eval()`, zero inline `<script>` tags.
- **Single-threaded WASM:** `stockfish-nnue-16-single.js` reads the WASM binary URL from `location.hash`, which `engine/engine-bridge.js` passes on the Blob Worker URL (`${blobUrl}#${encodeURIComponent(wasmUrl)}`).

## Local Detection Testing

`testing/detection-harness.js` is an optional, standalone observer for a locally hosted test board. It does not change the extension, send network requests, or save data. It records only aggregate DOM mutation counts, board/overlay presence, timing between board DOM activity, and extension-resource filenames visible to the page. It does not record moves, positions, page text, or player information.

To run it, open your clone on `localhost` or `127.0.0.1`, open DevTools, create a **Sources → Snippets** snippet with the contents of `testing/detection-harness.js`, and run it. After exercising the test board:

```js
ChessDetectionHarness.events
ChessDetectionHarness.exportJSON()
ChessDetectionHarness.stop()
```

The harness is intentionally limited to signals visible from the page's JavaScript context. Browser isolation may prevent extension resources from appearing in page performance entries, and board DOM activity is only a rough timing proxy—not a verified move log or a substitute for browser-level telemetry. The in-memory log is capped at 2,500 events; older entries are discarded and counted in `droppedEvents`.
