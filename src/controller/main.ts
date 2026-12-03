import { WsTransport } from '../shared/transport';
import type { AnyMsg, GamePhase } from '../shared/protocol';
import { boardAngles, DEFAULT_TUNING, gravityFromEuler, shape, type Calibration, type Tuning, type Vec3 } from './gyro';
import { Calibrator, type CalibUpdate } from './calibrator';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

// ---------- Session ----------
const code = (new URLSearchParams(location.search).get('s') ?? '').toUpperCase();
if (!code) showError('Kein Spiel-Code gefunden.<br/>Scanne bitte den QR-Code auf dem Fernseher.');

const net = new WsTransport(() => ({ t: 'join', code }));
let tvConnected = false;
let gamePhase: GamePhase = 'lobby';
let paused = false;

net.onStatus((open) => { if (!open) setStatus(false, 'Verbindung weg …'); });
net.onMessage((msg: AnyMsg) => {
  switch (msg.t) {
    case 'joined': setStatus(true, 'verbunden'); break;
    case 'peer':
      tvConnected = msg.connected;
      setStatus(msg.connected, msg.connected ? 'Fernseher verbunden' : 'Fernseher nicht verbunden');
      if (msg.connected && parentsTouched) sendParents();
      break;
    case 'error': showError(msg.message); break;
    case 'cmd': if (msg.c === 'calibrate') startCalibration(false); break;
    case 'game': gamePhase = msg.phase; paused = !!msg.paused; updateInstruction(); updateGameBtn(); break;
  }
});

function setStatus(ok: boolean, text: string) {
  const el = $('status');
  el.textContent = text;
  el.className = 'status ' + (ok ? 'on' : 'off');
}
function showError(html: string) {
  $('errorText').innerHTML = html;
  $('errorView').classList.remove('hidden');
}

// ---------- Settings (persisted) ----------
const LS_TUNING = 'surfer.tuning';
const LS_CALIB = 'surfer.calibration';
const load = <T>(key: string, fallback: T): T => {
  try { const v = localStorage.getItem(key); return v ? { ...fallback, ...JSON.parse(v) } : fallback; } catch { return fallback; }
};
const save = (key: string, v: unknown) => { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* private mode */ } };

const tuning: Tuning = load(LS_TUNING, { ...DEFAULT_TUNING });
let calibration: Calibration | null = (() => {
  const c = load<Partial<Calibration>>(LS_CALIB, {});
  return c.g0 && c.right ? (c as Calibration) : null;
})();
let calibDelay = load('surfer.calibDelay', { on: true }).on;

// Parent settings: kept on the phone and sent to the TV (which stores them too)
const LS_PARENTS = 'surfer.parents';
const parents = load(LS_PARENTS, { roundTime: 90, music: true, sfx: true });
/** Only send once the parents changed something, so the TV's own stored settings win otherwise */
let parentsTouched = load('surfer.parentsTouched', { on: false }).on;
function sendParents() { net.send({ t: 'settings', ...parents }); }
function bindParents() {
  const seg = $('roundTime');
  const sync = () => { for (const b of seg.querySelectorAll('button')) b.classList.toggle('on', Number(b.dataset.v) === parents.roundTime); };
  const changed = () => {
    parentsTouched = true;
    save('surfer.parentsTouched', { on: true });
    save(LS_PARENTS, parents);
    sync();
    sendParents();
  };
  for (const b of seg.querySelectorAll<HTMLButtonElement>('button')) b.onclick = () => { parents.roundTime = Number(b.dataset.v); changed(); };
  const music = $<HTMLInputElement>('music');
  const sfx = $<HTMLInputElement>('sfx');
  music.checked = parents.music;
  sfx.checked = parents.sfx;
  music.onchange = () => { parents.music = music.checked; changed(); };
  sfx.onchange = () => { parents.sfx = sfx.checked; changed(); };
  sync();
}

/** The second button: start, pause, or continue, depending on the game */
function updateGameBtn() {
  const btn = $('startGameBtn');
  const inRound = gamePhase === 'playing' || gamePhase === 'countdown';
  btn.textContent = paused ? '▶ Weiter' : inRound ? '⏸ Pause' : '▶ Spiel starten';
}

function bindSettings() {
  const maxAngle = $<HTMLInputElement>('maxAngle');
  const deadzone = $<HTMLInputElement>('deadzone');
  const invert = $<HTMLInputElement>('invert');
  const delay = $<HTMLInputElement>('calibDelay');
  const sync = () => {
    $('maxAngleVal').textContent = String(tuning.maxAngle);
    $('deadzoneVal').textContent = String(tuning.deadzone);
  };
  maxAngle.value = String(tuning.maxAngle);
  deadzone.value = String(tuning.deadzone);
  invert.checked = tuning.invert;
  delay.checked = calibDelay;
  sync();
  maxAngle.oninput = () => { tuning.maxAngle = +maxAngle.value; sync(); save(LS_TUNING, tuning); };
  deadzone.oninput = () => { tuning.deadzone = +deadzone.value; sync(); save(LS_TUNING, tuning); };
  invert.onchange = () => { tuning.invert = invert.checked; save(LS_TUNING, tuning); };
  delay.onchange = () => { calibDelay = delay.checked; save('surfer.calibDelay', { on: calibDelay }); };
  $('settingsBtn').onclick = () => $('settings').classList.toggle('hidden');
  bindParents();
}

// ---------- Start: permission, wake lock ----------
let gotSensor = false;
let latest: Vec3 | null = null;

$('startBtn').onclick = async () => {
  const DOE = DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<'granted' | 'denied'> };
  let denied = false;
  if (typeof DOE.requestPermission === 'function') {
    try {
      denied = (await DOE.requestPermission()) !== 'granted';
    } catch { denied = true; }
  }
  if (denied) {
    showError('Die Bewegungssensoren sind nicht erlaubt. Lade die Seite neu und tippe auf „Erlauben“. Bis dahin kannst du mit dem Finger lenken.');
    $('startView').classList.add('hidden');
    $('mainView').classList.remove('hidden');
    bindSettings();
    enableTouchFallback();
    return;
  }
  if (!window.isSecureContext) showError('Hinweis: Die Seite läuft nicht über HTTPS, deshalb kann der Bewegungssensor gesperrt sein.');

  window.addEventListener('deviceorientation', onOrientation);
  requestWakeLock();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') requestWakeLock(); });

  $('startView').classList.add('hidden');
  $('mainView').classList.remove('hidden');
  bindSettings();
  updateInstruction();
  setTimeout(() => { if (!gotSensor) enableTouchFallback(); }, 1500);
};

let wakeLock: { release(): Promise<void> } | null = null;
async function requestWakeLock() {
  try {
    const nav = navigator as unknown as { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } };
    if (nav.wakeLock) wakeLock = await nav.wakeLock.request('screen');
  } catch { /* not critical */ }
}
void wakeLock;

// ---------- Sensor ----------
function onOrientation(e: DeviceOrientationEvent) {
  if (e.beta == null || e.gamma == null) return;
  if (!gotSensor && !calibration) {
    // first start: begin calibrating right away (with time to put the phone down),
    // the TV shows what to do, so nobody has to read the phone
    setTimeout(() => startCalibration(true), 300);
  }
  gotSensor = true;
  latest = gravityFromEuler(e.beta, e.gamma);
  calibTick(latest);
}

// Touch fallback (desktop test / phone without gyro): steering via a swipe surface
let touchSteer: number | null = null;
function enableTouchFallback() {
  const pad = $('touchPad');
  pad.classList.remove('hidden');
  const setFrom = (x: number) => {
    const r = pad.getBoundingClientRect();
    touchSteer = Math.max(-1, Math.min(1, ((x - r.left) / r.width) * 2 - 1));
  };
  pad.onpointerdown = (e) => {
    setFrom(e.clientX);
    try { pad.setPointerCapture(e.pointerId); } catch { /* synthetic events */ }
  };
  pad.onpointermove = (e) => { if (e.buttons) setFrom(e.clientX); };
  pad.onpointerup = () => { touchSteer = 0; };
  touchSteer = 0;
  updateInstruction();
}

// ---------- Calibration ----------
const calibrator = new Calibrator();
let lastCalibSent = 0;
let autoRetries = 0;

function report(u: CalibUpdate, force = false) {
  const now = performance.now();
  if (!force && u.step !== 'done' && u.step !== 'failed' && now - lastCalibSent < 100) return;
  lastCalibSent = now;
  net.send({ t: 'calib', step: u.step, progress: u.progress, hint: u.hint, count: u.count });
  setInstruction(u.hint, u.step === 'failed' ? null : u.progress);
  if (u.step === 'done' && calibrator.result) {
    autoRetries = 0;
    calibration = calibrator.result;
    save(LS_CALIB, calibration);
    setTimeout(updateInstruction, 1500);
  }
  // failed: try again by itself (twice), so kids don't get stuck
  if (u.step === 'failed' && autoRetries < 2) {
    autoRetries++;
    setTimeout(() => { if (calibrator.step === 'failed') startCalibration(true); }, 3500);
  }
}

function startCalibration(withDelay = calibDelay) {
  if (!gotSensor) { setInstruction('Kein Bewegungssensor: Einstellen geht nicht. Lenk mit dem Finger auf der Wischfläche.', null); return; }
  report(calibrator.start(performance.now(), withDelay ? 5000 : 600), true);
}

function calibTick(g: Vec3) {
  const prev = calibrator.step;
  const u = calibrator.feed(g, performance.now());
  if (u) report(u, u.step !== prev);
}

// ---------- Display ----------
function setInstruction(html: string, progress: number | null) {
  $('instruction').innerHTML = html;
  const p = $('calibProgress');
  p.classList.toggle('hidden', progress == null);
  if (progress != null) (p.firstElementChild as HTMLElement).style.width = `${Math.round(progress * 100)}%`;
}

function updateInstruction() {
  if (calibrator.active) return;
  if (!gotSensor && touchSteer != null) { setInstruction('Lenk mit dem Finger auf der Wischfläche.', null); return; }
  if (!calibration) { setInstruction('Leg das Handy aufs Brett.<br/>Dann drück <b>Einstellen</b>.', null); return; }
  const msgs: Partial<Record<GamePhase, string>> = {
    lobby: 'Fertig! Schau auf den Fernseher 📺',
    ready: 'Fertig! Schau auf den Fernseher 📺',
    countdown: 'Achtung, gleich geht es los …',
    playing: paused ? 'Pause ⏸' : 'Surf los! 🏄',
    over: 'Nach rechts kippen und festhalten zum Nochmal-Spielen',
  };
  setInstruction(msgs[gamePhase] ?? 'Fertig!', null);
}

$('calibBtn').onclick = () => startCalibration();
$('startGameBtn').onclick = () => {
  const inRound = gamePhase === 'playing' || gamePhase === 'countdown';
  net.send({ t: 'action', a: inRound && !paused ? 'pause' : 'start' });
};

// ---------- Send loop (~60 Hz) ----------
let smoothed = 0;
let lastFrame = performance.now();
function loop(now: number) {
  const dt = Math.min(0.1, (now - lastFrame) / 1000);
  lastFrame = now;

  let steer = 0, pitch = 0, angle = 0;
  if (gotSensor && latest && calibration && !calibrator.active) {
    const a = boardAngles(latest, calibration);
    angle = a.roll;
    steer = shape(a.roll, tuning);
    pitch = shape(a.pitch, tuning);
  } else if (touchSteer != null) {
    steer = touchSteer;
    angle = steer * tuning.maxAngle;
  }
  // gentle low-pass filter (tau ~50 ms), the TV smooths further
  const k = 1 - Math.exp(-dt / 0.05);
  smoothed += (steer - smoothed) * k;

  if (tvConnected && (gotSensor || touchSteer != null)) {
    net.send({ t: 'input', s: +smoothed.toFixed(3), p: +pitch.toFixed(3), a: +angle.toFixed(1) });
  }

  const dot = document.getElementById('dot');
  if (dot) dot.style.left = `${50 + smoothed * 45}%`;
  const at = document.getElementById('angleText');
  if (at) at.textContent = calibration || touchSteer != null ? `Neigung ${angle.toFixed(1)}°  ·  Lenkung ${(smoothed * 100).toFixed(0)} %` : 'noch nicht eingestellt';

  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
