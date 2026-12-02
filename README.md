# 🐧 Surfer: penguin surfing on the balance board

The TV shows the game (Three.js), the phone is taped to the balance board and steers via the gyroscope.

## Start

```
npm install
npm run dev        # dev server (Vite middleware)
npm run build && npm start   # production build
npm test           # unit tests (Vitest)
npm run typecheck
```

- **TV** (Fire TV / Silk, any browser): `http://<PC-IP>:8080` (the IP is printed at startup).
- **Phone**: scan the QR code on the TV (`https://<PC-IP>:8443/controller.html?s=CODE`).
  The certificate is self-signed (generated automatically in `certs/`). Confirm the warning once.
  HTTPS is required, otherwise iOS/Android won't allow the gyroscope.
- On first start, Windows asks for firewall permission for Node: allow "Private networks".

## Flow
1. Phone: tap "Let's go" (sensor permission), then set the phone down/tape it onto the board.
2. Calibrate (button on the phone or ▼ on the remote): hold the board level and still, then tilt it to the right and hold.
   This makes the mounting orientation of the phone irrelevant.
3. Tilt right and hold (or OK) → 90-second round: collect fish, dodge buoys/rocks.

Without a phone: arrow keys / remote control + Enter. `M` = sound on/off.

URL parameters on the TV: `?mode=normal` (harder, default is easy for kids), `?mute`, `?debug` (FPS/draw calls), `?q=low` (weaker devices).

Sound: all effects are synthesized live with WebAudio (no audio files). Browsers only allow audio after the first key press, so the TV shows "🔇 Press OK for sound" until then.

## Structure
- `server/hub.ts`: session/relay logic (tested), `server/index.ts`: HTTP+HTTPS+WS, certificate
- `src/controller/gyro.ts`: tilt math (gravity vector, independent of yaw/mounting)
- `src/controller/calibrator.ts`: 2-step calibration as a state machine
- `src/tv/game.ts`: game logic without rendering (spawning, collisions, timer)
- `src/tv/main.ts`, `ocean.ts`, `props.ts`, `characters/`: rendering
