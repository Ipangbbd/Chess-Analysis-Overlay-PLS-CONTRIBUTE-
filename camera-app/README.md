# Chess Camera Analysis

Standalone mobile web-app prototype. It is intentionally separate from the Chrome extension and does not inject into or read Chess.com.

## Current milestone

- Rear-facing camera preview.
- Manual four-corner board alignment with a perspective-aware best-move arrow.
- Local Stockfish WASM analysis for a user-entered FEN.
- Position FEN validation and board-orientation controls.

**Automatic Chess.com board and piece recognition is not implemented yet.** The current vertical slice exercises the camera, alignment, engine, and overlay independently while vision recognition is developed.

## Run locally

Install the app's small QR-code dependency once, then start the server:

```powershell
cd camera-app
npm install
npm start
```

`npm start` prints the local `localhost` link, any detected LAN links, and a terminal QR code for the first detected LAN address. Open the localhost link on the developer computer or scan the QR code on a phone connected to the same Wi-Fi.

On a phone, `localhost` refers to the phone itself, not the developer computer. The generated LAN link makes the app reachable, but camera access in mobile browsers also requires a secure context. Configure HTTPS with a certificate trusted by the phone:

```powershell
$env:HOST = "0.0.0.0"
$env:CAMERA_APP_TLS_KEY = "C:\path\to\dev-key.pem"
$env:CAMERA_APP_TLS_CERT = "C:\path\to\dev-cert.pem"
npm start
```

The certificate must be valid for the computer's LAN hostname or IP address and trusted by the phone. With these variables set, `npm start` prints HTTPS links and a QR code. Do not expose this development server to an untrusted network.

### Temporary Android Chrome development workaround

For testing on a trusted local Wi-Fi network without installing a certificate:

1. Copy the exact `Phone link` origin printed by `npm start` (including `http://` and `:4173`).
2. On Android Chrome, open `chrome://flags/#unsafely-treat-insecure-origin-as-secure`.
3. Add that exact origin, enable the flag, and relaunch Chrome.
4. Reopen the phone link or scan its QR code, then grant camera permission.
5. When finished testing, remove the origin from the flag and restore the flag to its default setting.

This is a temporary development-only security override. Use it only on a trusted network; HTTPS with a certificate trusted by the phone is the proper long-term setup.

## Use the prototype

1. Start the camera and grant permission.
2. Aim at a Chess.com board shown on another screen.
3. Select **Set board corners**, then tap the four outer board corners clockwise, beginning with the top-left corner in the camera view. Keep the phone still after calibration; movement requires recalibration.
4. Choose which color is at the bottom of the screen.
5. Enter the position's six-field FEN and select **Analyze position**.
6. The best-move arrow and evaluation appear on the phone's camera preview.

The app does not infer a FEN from the camera yet. Use a known FEN while testing this milestone.

## Commands

```powershell
npm test
npm start
```

## Isolation

All app source, dependencies, engine assets, and tests are under `camera-app/`. The app does not load extension scripts, use extension APIs, or require changes to the root extension manifest.
