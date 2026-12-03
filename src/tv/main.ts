import * as THREE from 'three';
import QRCode from 'qrcode';
import { WsTransport } from '../shared/transport';
import type { AnyMsg, GamePhase } from '../shared/protocol';
import { createOcean, waveHeight, waveNormal } from './ocean';
import { createPenguin } from './characters/penguin';
import { CFG, DIFFICULTIES, Game, HoldDetector, ROUND_TIMES, rng } from './game';
import { Bursts, createCloud, createIsland, Dolphins, PropPool, Rainbow } from './props';
import { updateBoards } from './boardAnim';
import { Sound } from './sound';
import { DynamicResolution } from './dynres';

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const params = new URLSearchParams(location.search);
// The TV app (Android WebView) sets "PenguinSurfTV" in its user agent.
// Resolution adjusts automatically to the frame rate (DynamicResolution).
// ?q=low: simpler scene (no anti-aliasing, coarser ocean); ?scale=1.5: fixed resolution instead of automatic.
const IN_TV_APP = navigator.userAgent.includes('PenguinSurfTV');
const LOW = params.get('q') === 'low';
const DEBUG = params.has('debug');
// Diagnostic switches for weak devices: ?noocean ?noprops ?nofx ?noscenery
const NO = (k: string) => params.has('no' + k);

// ---------- Renderer / scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: !LOW, powerPreference: 'high-performance' });
const FIXED_SCALE = Number(params.get('scale')) || 0;
const MAX_SCALE = IN_TV_APP ? window.devicePixelRatio : Math.min(window.devicePixelRatio, 1.5);
const dynres = FIXED_SCALE ? null : new DynamicResolution({
  min: 0.5,
  max: MAX_SCALE,
  // TV: start at ~75 % (Chromecast: 1440x810), the controller adjusts from there
  start: IN_TV_APP ? MAX_SCALE * 0.75 : MAX_SCALE,
});
renderer.setPixelRatio(FIXED_SCALE || dynres!.scale);
renderer.setSize(window.innerWidth, window.innerHeight);
document.body.prepend(renderer.domElement);

// Weak GPUs (TV) can reset the WebGL context. Keep it restorable;
// if it doesn't come back, reload the page (the session code stays the same via sessionStorage).
let contextLostTimer = 0;
renderer.domElement.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  console.warn('WebGL context lost');
  contextLostTimer = window.setTimeout(() => location.reload(), 3000);
});
renderer.domElement.addEventListener('webglcontextrestored', () => {
  console.warn('WebGL context restored');
  clearTimeout(contextLostTimer);
});

const scene = new THREE.Scene();
const FOG = '#bfe9ff';
scene.fog = new THREE.Fog(FOG, 45, 130);
scene.background = (() => {
  const c = document.createElement('canvas');
  c.width = 2; c.height = 256;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#3fa9f5');
  grad.addColorStop(0.55, '#9fdcff');
  grad.addColorStop(1, FOG);
  g.fillStyle = grad;
  g.fillRect(0, 0, 2, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
})();

const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 400);
scene.add(new THREE.HemisphereLight('#ffffff', '#3a7ca5', 1.6));
const sunLight = new THREE.DirectionalLight('#fff4d6', 2.2);
sunLight.position.set(20, 40, -25);
scene.add(sunLight, sunLight.target);

const sun = new THREE.Mesh(new THREE.CircleGeometry(9, 24), new THREE.MeshBasicMaterial({ color: '#fff6c8', fog: false }));
scene.add(sun);

const ocean = createOcean(LOW ? 120 : 140, LOW ? 48 : 70);
ocean.uniforms.uFogColor.value.set(FOG);
if (!NO('ocean')) scene.add(ocean.mesh);

const penguin = createPenguin();
scene.add(penguin.root);

const props = new PropPool(scene);
const bursts = new Bursts(scene);
const dolphins = new Dolphins(scene, CFG.halfWidth);
const rainbow = new Rainbow(scene);
if (NO('fx')) bursts.spawn = () => {};

// Scenery that gets recycled ahead
const sceneryRand = rng(1234);
const islands = Array.from({ length: LOW ? 5 : 8 }, (_, i) => {
  const o = createIsland(sceneryRand);
  const side = i % 2 ? 1 : -1;
  o.position.set(side * (38 + sceneryRand() * 35), 0, -i * 35);
  scene.add(o);
  return o;
});
const clouds = Array.from({ length: LOW ? 4 : 7 }, (_, i) => {
  const o = createCloud(sceneryRand);
  o.position.set((sceneryRand() - 0.5) * 160, 28 + sceneryRand() * 14, -60 - i * 30);
  scene.add(o);
  return o;
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ---------- Sound ----------
// Browsers only allow audio after an interaction. Remote/keyboard/click unlock it.
const sound = new Sound();
sound.setMuted(params.has('mute'));

// ---------- Parent settings (set on the phone, stored on the TV) ----------
interface Settings { roundTime: number; music: boolean; sfx: boolean }
const LS_SETTINGS = 'surfer.settings';
const settings: Settings = (() => {
  const d: Settings = { roundTime: CFG.roundTime, music: true, sfx: true };
  try { Object.assign(d, JSON.parse(localStorage.getItem(LS_SETTINGS) ?? '{}')); } catch { /* ignore */ }
  const t = Number(params.get('time'));
  if (t) d.roundTime = t;
  return d;
})();
function applySettings(next: Partial<Settings>, announce = false) {
  const changed = next.roundTime !== settings.roundTime || next.music !== settings.music || next.sfx !== settings.sfx;
  if (typeof next.roundTime === 'number' && (ROUND_TIMES as readonly number[]).includes(next.roundTime)) settings.roundTime = next.roundTime;
  if (typeof next.music === 'boolean') settings.music = next.music;
  if (typeof next.sfx === 'boolean') settings.sfx = next.sfx;
  try { localStorage.setItem(LS_SETTINGS, JSON.stringify(settings)); } catch { /* private mode */ }
  game.setRoundTime(settings.roundTime);
  sound.setMusic(settings.music);
  sound.setSfx(settings.sfx);
  if (announce && changed) toast(`⏱ ${settings.roundTime} Sek. · 🎵 ${settings.music ? 'an' : 'aus'} · 🔊 ${settings.sfx ? 'an' : 'aus'}`, 2.5);
}
sound.unlock(); // some TV browsers allow it right away
for (const ev of ['keydown', 'pointerdown', 'click', 'touchstart']) window.addEventListener(ev, () => sound.unlock(), { passive: true });

// ---------- Network ----------
let sessionCode = sessionStorage.getItem('surfer.code') ?? undefined;
const net = new WsTransport(() => ({ t: 'host', code: sessionCode }));
let phoneConnected = false;
let lastInputAt = -1e9;
let phoneSteer = 0;
let calibrating = false;
let lastCalibStep = '';

net.onStatus((open) => { if (!open) setConn(false, '⚠ Spiel-Server nicht erreichbar'); });
net.onMessage((msg: AnyMsg) => {
  switch (msg.t) {
    case 'hosted':
      sessionCode = msg.code;
      sessionStorage.setItem('surfer.code', msg.code);
      $('code').textContent = msg.code;
      $('qrUrl').textContent = msg.controllerUrl;
      QRCode.toCanvas($('qr') as HTMLCanvasElement, msg.controllerUrl, { margin: 1, width: 360 }).catch(console.error);
      break;
    case 'peer':
      phoneConnected = msg.connected;
      setConn(msg.connected, msg.connected ? '📱 verbunden' : '📱 nicht verbunden');
      if (!msg.connected) {
        calibrating = false; lastInputAt = -1e9;
        // phone gone mid-round (battery, app closed): pause instead of playing on alone
        if (game.phase === 'playing' || game.phase === 'countdown') setPaused(true);
      }
      else { sendGameState(true); sound.play('connect'); }
      break;
    case 'input':
      phoneSteer = msg.s;
      lastInputAt = performance.now();
      break;
    case 'calib':
      if (msg.step !== lastCalibStep) {
        if (msg.step === 'tilt') sound.play('calibStep');
        if (msg.step === 'done') sound.play('calibDone');
        if (msg.step === 'failed') sound.play('hit');
        lastCalibStep = msg.step;
      }
      calibrating = msg.step === 'level' || msg.step === 'tilt';
      showCalib(msg.step, msg.hint ?? '', msg.progress, msg.count);
      if (msg.step === 'done') { calibrating = true; setTimeout(() => { calibrating = false; }, 1200); }
      if (msg.step === 'failed') { calibrating = true; setTimeout(() => { calibrating = false; }, 3000); }
      break;
    case 'action':
      if (msg.a === 'start') { if (game.paused) setPaused(false); else tryStart(); }
      if (msg.a === 'pause') setPaused(!game.paused);
      if (msg.a === 'calibrate') net.send({ t: 'cmd', c: 'calibrate' });
      break;
    case 'settings':
      applySettings(msg, true);
      break;
  }
});

/** Calibration screen: step badge, big countdown while the phone is put down, board picture */
function showCalib(step: string, hint: string, progress: number, count?: number) {
  // the big number shows the countdown, so the text doesn't need it
  $('calibHint').textContent = count ? 'Leg das Handy aufs Brett und stell dich drauf!' : hint;
  $('calibBar').style.width = `${Math.round(progress * 100)}%`;
  $('calibStep').textContent = step === 'tilt' ? 'Schritt 2 von 2' : step === 'done' ? 'Geschafft!' : 'Schritt 1 von 2';
  $('calibCount').classList.toggle('hidden', !count);
  if (count) $('calibCount').textContent = String(count);
  // tilt step: show how to tilt; otherwise level board
  $('calibBoard').dataset.mode = step === 'tilt' ? 'demo' : 'flat';
}

function setPaused(p: boolean) {
  if (p === game.paused) return;
  game.setPaused(p);
  if (game.paused !== p) return; // not in a round
  sound.play(p ? 'pause' : 'resume');
  resumeHold.reset();
  sendGameState(true);
}

function setConn(ok: boolean, text: string) {
  const el = $('conn');
  el.textContent = text;
  el.className = 'hud ' + (ok ? 'on' : 'off');
}

// ---------- Keyboard / remote control (Fire TV: arrows + OK) ----------
const keys = new Set<string>();
let keyboardMode = false;
let keySteer = 0;
window.addEventListener('keydown', (e) => {
  keys.add(e.key);
  // Fire TV / Android TV: D-pad center comes as Enter, Select, or keyCode 13/23
  const ok = ['Enter', ' ', 'Select', 'MediaPlayPause'].includes(e.key) || e.keyCode === 13 || e.keyCode === 23;
  if (ok || e.key === 'ArrowLeft' || e.key === 'ArrowRight') keyboardMode = true;
  // OK / play-pause during a round = pause (for parents on the remote)
  const inRound = game.phase === 'playing' || game.phase === 'countdown';
  if (inRound && (ok || e.key === 'p' || e.key === 'P')) setPaused(!game.paused);
  else if (ok) tryStart();
  if (e.key === 'm' || e.key === 'M') sound.setMuted(!sound.muted);
  if ((e.key === 'ArrowDown' || e.key === 'c') && phoneConnected && game.phase !== 'playing') net.send({ t: 'cmd', c: 'calibrate' });
  if (e.key.startsWith('Arrow') || e.key === ' ') e.preventDefault();
});
window.addEventListener('keyup', (e) => keys.delete(e.key));

// ---------- Game / UI state ----------
// Difficulty: ?mode=normal for older kids/adults, default is "easy"
const game = new Game(Date.now(), params.get('mode') === 'normal' ? DIFFICULTIES.normal : DIFFICULTIES.easy);
game.setRoundTime(settings.roundTime);
sound.setMusic(settings.music);
sound.setSfx(settings.sfx);
const startHold = new HoldDetector(1.5, 0.55);
const resumeHold = new HoldDetector(1.5, 0.55);
type UiPhase = GamePhase | 'waitSensor' | 'paused';
let uiPhase: UiPhase = 'lobby';
/** Seconds until the next surprise (dolphins / rainbow) */
let surpriseTimer = 20;
let surpriseCount = 0;
let starTimers: number[] = [];
let lastSentPhase = '';

const phoneActive = () => performance.now() - lastInputAt < 600;

function currentUiPhase(): UiPhase {
  if (game.paused) return 'paused';
  if (game.phase === 'countdown') return 'countdown';
  if (game.phase === 'playing') return 'playing';
  if (calibrating) return 'calibrating';
  if (game.phase === 'over') return 'over';
  if (phoneActive() || keyboardMode) return 'ready';
  if (phoneConnected) return 'waitSensor';
  return 'lobby';
}

function tryStart() {
  if (uiPhase === 'ready' || uiPhase === 'over') {
    game.start();
    startHold.reset();
  }
}

function sendGameState(force = false) {
  const paused = uiPhase === 'paused';
  const phase: GamePhase = uiPhase === 'waitSensor' ? 'lobby' : uiPhase === 'paused' ? 'playing' : uiPhase;
  const key = phase + paused + (phase === 'over' ? game.score : '');
  if (!force && key === lastSentPhase) return;
  lastSentPhase = key;
  net.send({ t: 'game', phase, score: game.score, paused });
}

const views: Record<string, string> = {
  lobby: 'lobby', waitSensor: 'waitSensor', calibrating: 'calib', ready: 'ready', countdown: 'countdownView', over: 'over', paused: 'pauseView',
};
function showView(phase: string) {
  for (const id of new Set(Object.values(views))) $(id).classList.toggle('hidden', views[phase] !== id);
  const inGame = phase === 'playing' || phase === 'countdown' || phase === 'over' || phase === 'paused';
  $('score').classList.toggle('hidden', !inGame);
  $('timer').classList.toggle('hidden', phase !== 'playing' && phase !== 'paused');
}

let toastTimer = 0;
let lastTick = '';
function toast(text: string, seconds = 1.2) {
  const el = $('toast');
  el.textContent = text;
  el.style.opacity = '1';
  toastTimer = seconds;
}

/** Big praise pop-up (restarts the CSS animation) */
function praise(title: string, text = '') {
  const el = $('praise');
  $('praiseTitle').textContent = title;
  $('praiseText').textContent = text;
  el.classList.remove('pop');
  void el.offsetWidth; // reflow -> animation starts again
  el.classList.add('pop');
}

const PRAISE = ['Super! ⭐', 'Klasse! 🌟', 'Wow! 🤩', 'Fisch-Profi! 🏆', 'Unglaublich! 🚀'];

function resultText(stars: number) {
  if (stars >= 3) return ['🏆 Super-Surfer!', 'Wow, du hast fast alle Fische gefangen!'];
  if (stars === 2) return ['🌟 Klasse!', 'Du bist richtig toll gesurft!'];
  return ['😄 Prima gemacht!', 'Der Pinguin hatte viel Spaß! Nächstes Mal fängst du noch mehr Fische.'];
}

/** Stars appear one after another, each with a "ding" */
function revealStars(stars: number) {
  starTimers.forEach(clearTimeout);
  const els = [...$('stars').children] as HTMLElement[];
  els.forEach((e) => e.classList.remove('on'));
  starTimers = els.map((e, i) => window.setTimeout(() => {
    if (i < stars) { e.classList.add('on'); sound.play('star', i); }
  }, 700 + i * 550));
}

/** Little surprises during the round, alternating */
function surprise() {
  surpriseCount++;
  if (surpriseCount % 2) dolphins.trigger();
  else rainbow.show(8);
}

// ---------- Loop ----------
const tmpN = new THREE.Vector3();
const up = new THREE.Vector3(0, 1, 0);
const xAxis = new THREE.Vector3(1, 0, 0);
const qTilt = new THREE.Quaternion();
const qYaw = new THREE.Quaternion();
const camTarget = new THREE.Vector3();
const camPos = new THREE.Vector3(0, 4, 8);
const alive = new Set<number>();
let last = performance.now();
let time = 0;
let fpsAcc = 0, fpsFrames = 0;

function frame(now: number) {
  const rawDt = (now - last) / 1000;
  const dt = Math.min(0.05, rawDt);
  last = now;
  if (dynres) {
    const next = dynres.update(rawDt);
    if (next != null) {
      renderer.setPixelRatio(next);
      console.info(`[dynres] ${dynres.fps.toFixed(0)} fps -> scale ${next}`);
    }
  }
  // the world stands still during a pause
  if (!game.paused) time += dt;

  // Input: phone has priority, otherwise arrow keys
  const kTarget = (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0);
  keySteer += (kTarget - keySteer) * (1 - Math.exp(-dt * 10));
  const steer = phoneActive() ? phoneSteer : keySteer;

  // UI phase
  uiPhase = currentUiPhase();
  const holdBefore = startHold.progress + resumeHold.progress;
  if ((uiPhase === 'ready' || uiPhase === 'over') && startHold.update(dt, steer, 1)) tryStart();
  if (uiPhase === 'paused' && resumeHold.update(dt, steer, 1)) setPaused(false);
  // short tick per quarter of the "hold" progress
  if (Math.floor((startHold.progress + resumeHold.progress) * 4) > Math.floor(holdBefore * 4)) sound.play('holdTick');
  uiPhase = currentUiPhase();
  showView(uiPhase);
  sendGameState();

  // Game logic
  for (const ev of game.update(dt, steer)) {
    if (ev.type !== 'over') sound.play(ev.type);
    if (ev.type === 'collect') {
      const e = ev.entity;
      bursts.spawn(new THREE.Vector3(e.x, waveHeight(e.x, -e.d, time) + 1 + (e.y ?? 0), -e.d), '#ffe066');
    } else if (ev.type === 'hit') {
      // friendly splash instead of a red "ouch"
      bursts.spawn(new THREE.Vector3(ev.entity.x, waveHeight(ev.entity.x, -ev.entity.d, time) + 1, -ev.entity.d), '#7fd6ff');
      toast('Hoppla! 💦');
    } else if (ev.type === 'praise') {
      const i = Math.min(PRAISE.length - 1, ev.combo / CFG.praiseEvery - 1);
      praise(PRAISE[i], `${ev.combo} Fische hintereinander!`);
      if (ev.combo === 10) dolphins.trigger();
      if (ev.combo >= 15) rainbow.show(8);
    } else if (ev.type === 'jump') {
      toast('Juhuu! 🚀');
    } else if (ev.type === 'go') {
      toast('Los! 🏄');
      surpriseTimer = 18 + Math.random() * 8;
    } else if (ev.type === 'over') {
      sound.play('over');
      const stars = game.stars;
      const [title, text] = resultText(stars);
      $('overTitle').textContent = title;
      $('overText').textContent = text;
      $('overScore').textContent = String(game.score);
      $('overCombo').textContent = game.bestCombo >= 3 ? `Längste Fisch-Reihe: ${game.bestCombo} 🐟` : '';
      revealStars(stars);
    }
  }
  if (game.phase === 'playing' && !game.paused && (surpriseTimer -= dt) <= 0) {
    surprise();
    surpriseTimer = 20 + Math.random() * 10;
  }

  // HUD
  $('score').textContent = `🐟 ${game.score}`;
  const tl = Math.ceil(game.timeLeft);
  $('timer').textContent = `${Math.floor(tl / 60)}:${String(tl % 60).padStart(2, '0')}`;
  $('timer').style.color = tl <= 10 ? '#ffdd57' : '';
  if (uiPhase === 'countdown') {
    const n = String(Math.max(1, Math.ceil(game.countdown)));
    if (lastTick !== n) { sound.play('tick'); lastTick = n; }
    $('countdown').textContent = n;
  } else lastTick = '';
  sound.setOceanIntensity(game.paused ? 0 : game.speed / game.diff.speedEnd);
  sound.updateMusic();
  $('soundHint').classList.toggle('hidden', sound.ready || sound.muted);
  updateBoards(document, steer, time);
  $('readyBar').style.width = `${Math.round(startHold.progress * 100)}%`;
  $('overBar').style.width = `${Math.round(startHold.progress * 100)}%`;
  $('pauseBar').style.width = `${Math.round(resumeHold.progress * 100)}%`;
  if (toastTimer > 0) { toastTimer -= dt; if (toastTimer <= 0) $('toast').style.opacity = '0'; }

  // Penguin on the wave
  const px = game.x, pz = -game.d;
  const h = waveHeight(px, pz, time);
  waveNormal(px, pz, time, tmpN).lerp(up, 0.45).normalize();
  qTilt.setFromUnitVectors(up, tmpN);
  qYaw.setFromAxisAngle(up, -game.vx * 0.05);
  penguin.root.quaternion.copy(qTilt).multiply(qYaw);
  penguin.root.position.set(px, h + 0.3, pz);
  const hitT = game.hitTimer > 0 ? 1 - game.hitTimer / CFG.hitInvulnerable : 0;
  penguin.update(dt, {
    steer, time, hit: hitT,
    speed: Math.min(1, game.speed / game.diff.speedEnd),
    cheer: game.cheerTimer,
  });
  // jump: up in an arc, nose up at take-off and down for the landing
  if (game.jumpT >= 0) {
    penguin.root.position.y += game.airHeight;
    qTilt.setFromAxisAngle(xAxis, Math.cos(Math.PI * game.jumpT) * 0.3);
    penguin.root.quaternion.multiply(qTilt);
  }
  // blinking while invulnerable
  penguin.root.visible = game.hitTimer <= 0 || Math.floor(time * 12) % 2 === 0;

  // Props
  alive.clear();
  for (const e of game.entities) {
    if (!e.alive) continue;
    alive.add(e.id);
    const o = props.get(e.id, e.kind);
    const z = -e.d;
    const eh = waveHeight(e.x, z, time);
    o.position.set(e.x, eh, z);
    if (e.kind === 'fish') {
      const inner = o.userData.inner as THREE.Object3D;
      inner.position.y = 0.9 + (e.y ?? 0) + Math.sin(time * 4 + e.id) * 0.2;
      inner.rotation.y = time * 2 + e.id;
    } else if (e.kind === 'buoy') {
      o.rotation.z = Math.sin(time * 2 + e.id) * 0.15;
    }
  }
  props.sweep(alive);
  if (NO('props')) scene.children.forEach((c) => { if (c.userData.prop) c.visible = false; });
  bursts.update(dt, camera);
  if (!game.paused) dolphins.update(dt, pz, (x, z) => waveHeight(x, z, time));

  // Camera behind/above the penguin
  camTarget.set(px * 0.75, 3.8, pz + 8.5);
  camPos.lerp(camTarget, 1 - Math.exp(-dt * 4));
  camera.position.copy(camPos);
  camera.lookAt(px * 0.85, 0.6, pz - 9);

  // World follows
  ocean.follow(px, pz);
  ocean.uniforms.uTime.value = time;
  sunLight.position.set(px + 20, 40, pz - 25);
  sunLight.target.position.set(px, 0, pz);
  sun.position.set(camera.position.x + 60, 45, camera.position.z - 220);
  sun.lookAt(camera.position);
  rainbow.update(game.paused ? 0 : dt, camera);
  for (const o of islands) {
    if (o.position.z > camera.position.z + 25) o.position.z -= islands.length * 35;
  }
  for (const o of clouds) {
    if (o.position.z > camera.position.z + 20) {
      o.position.z -= clouds.length * 30;
      o.position.x = camera.position.x + (Math.random() - 0.5) * 160;
    }
  }

  renderer.render(scene, camera);

  if (DEBUG) {
    fpsAcc += dt; fpsFrames++;
    if (fpsAcc > 0.5) {
      const size = renderer.getDrawingBufferSize(new THREE.Vector2());
      $('fps').textContent = `${Math.round(fpsFrames / fpsAcc)} fps · ${renderer.info.render.calls} draws · ${size.x}x${size.y}${LOW ? " low" : ""}`;
      fpsAcc = 0; fpsFrames = 0;
    }
  }
  requestAnimationFrame(frame);
}

if (DEBUG) {
  $('fps').classList.remove('hidden');
  Object.assign(window, { game, dolphins, rainbow, praise }); // for testing in the console
}
requestAnimationFrame(frame);
