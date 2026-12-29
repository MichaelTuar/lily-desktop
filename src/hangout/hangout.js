// Lily · Hangout — local 360° room viewer (M1: rooms + look controls).
// Loopback-only page served by the Lily backend (/hangout) and opened on the
// phone over USB via `adb reverse tcp:3001 tcp:3001`. The PC serves static
// files; the phone renders everything. No CDN, no remote assets, no telemetry.
import * as THREE from './lib/three.module.js';

// --- Rooms (Room Pack #1 — the same files live in assets/hangout/rooms/) -----
// amb = procedural ambience mix per room (rain / fire / hum / cafe, 0..1).
// Synthesized on the phone with WebAudio — no audio files, no downloads.
const ROOMS = [
  { id: 'living',  label: 'Cozy living room',        file: 'cozy-living-room-360.webp',          yaw: 0, amb: { rain: 0,    fire: 0.6,  hum: 0.42, cafe: 0 } },
  { id: 'kitchen', label: 'Kitchen + reading nook',  file: 'kitchen-reading-nook-360.webp',      yaw: 0, amb: { rain: 0.15, fire: 0,    hum: 0.4,  cafe: 0.28 } },
  { id: 'study',   label: 'Study — big window',      file: 'study-big-window-360.webp',          yaw: 0, amb: { rain: 0.55, fire: 0,    hum: 0.38, cafe: 0 } },
  { id: 'balcony', label: 'Rainy balcony',           file: 'rainy-balcony-360.webp',             yaw: 0, amb: { rain: 0.92, fire: 0,    hum: 0.2,  cafe: 0 } },
  { id: 'bedroom', label: 'Tiny bedroom — fairy lights', file: 'tiny-bedroom-fairy-lights-360.webp', yaw: 0, amb: { rain: 0.12, fire: 0.22, hum: 0.46, cafe: 0 } },
];

const $ = (id) => document.getElementById(id);
const canvas = $('stage');
const loadingEl = $('loading');
const loadingText = $('loading-text');
const roomLabelEl = $('room-label');
const roomsNav = $('rooms');
const btnGyro = $('btn-gyro');
const btnRecenter = $('btn-recenter');
const btnCardboard = $('btn-cardboard');
const btnAmbience = $('btn-ambience');
const btnFullscreen = $('btn-fullscreen');
const toastEl = $('toast');
const hudHint = $('hud-hint');

// --- Three.js basics ---------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0d1117);

// Inverted sphere: the 360° room lives inside it. Geometry scale(-1,1,1) flips
// the faces so the equirectangular photo renders from the inside.
const sphereGeo = new THREE.SphereGeometry(100, 64, 48);
sphereGeo.scale(-1, 1, 1);
const sphereMat = new THREE.MeshBasicMaterial({ color: 0x131a24 });
const sphere = new THREE.Mesh(sphereGeo, sphereMat);
scene.add(sphere);

const FOV = 80;
const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 400);
camera.rotation.order = 'YXZ'; // yaw then pitch — no roll in drag mode
const eyeL = new THREE.PerspectiveCamera(FOV, 1, 0.1, 400);
const eyeR = new THREE.PerspectiveCamera(FOV, 1, 0.1, 400);
const EYE_OFFSET = 0.35; // tiny stereo shift (panorama is at infinity; keep it gentle)
const eyeVec = new THREE.Vector3();

// --- State -------------------------------------------------------------------
let currentRoom = ROOMS[0];
let currentTexture = null;
let cardboard = false;
let hudVisible = true;
let toastTimer = 0;

// Look controls: gyro (phone in Cardboard / handheld) + drag fallback (desktop/touch)
let dragYaw = 0;
let dragPitch = 0;
let gyroEnabled = false;
let gyroHasData = false;
let gyroNeedsPermission = false;

// --- Toast / loading helpers --------------------------------------------------
function showToast(msg, ms = 2600) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), ms);
}
function showLoading(msg) {
  if (msg) loadingText.textContent = msg;
  loadingEl.classList.add('visible');
}
function hideLoading() {
  loadingEl.classList.remove('visible');
}

// --- Rooms -------------------------------------------------------------------
const loader = new THREE.TextureLoader();
function loadRoom(room, { first = false } = {}) {
  currentRoom = room;
  roomLabelEl.textContent = room.label;
  for (const b of roomsNav.querySelectorAll('.room-pill')) {
    b.classList.toggle('active', b.dataset.id === room.id);
  }
  showLoading(first ? 'Opening Lily\u2019s room\u2026' : 'Opening ' + room.label + '\u2026');
  loader.load(
    '/hangout/rooms/' + encodeURIComponent(room.file),
    (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.RepeatWrapping;
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.generateMipmaps = false;
      const old = sphere.material.map;
      sphere.material.map = tex;
      sphere.material.color.set(0xffffff);
      sphere.material.needsUpdate = true;
      if (old) old.dispose();
      currentTexture = tex;
      sphere.rotation.y = THREE.MathUtils.degToRad(room.yaw || 0);
      if (ambience.on) ambience.applyRoom(room); // room change = new room mix
      hideLoading();
    },
    undefined,
    () => {
      hideLoading();
      showToast('Couldn\u2019t open that room \u2014 is Lily\u2019s backend running?', 3200);
    }
  );
}

function buildRoomButtons() {
  for (const room of ROOMS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'room-pill';
    b.dataset.id = room.id;
    b.textContent = room.label;
    b.addEventListener('click', () => {
      if (room.id !== currentRoom.id) loadRoom(room);
    });
    roomsNav.appendChild(b);
  }
}

// --- Gyroscope look (classic DeviceOrientationControls quaternion) -----------
const deviceQuat = new THREE.Quaternion();
const recenterInv = new THREE.Quaternion();
const ZEE = new THREE.Vector3(0, 0, 1);
const Q1 = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5)); // -90° around X
const tmpEuler = new THREE.Euler();
const tmpQ0 = new THREE.Quaternion();

function onDeviceOrientation(e) {
  if (!gyroEnabled) return;
  if (e.alpha == null && e.beta == null && e.gamma == null) return;
  const alpha = THREE.MathUtils.degToRad(e.alpha || 0);
  const beta = THREE.MathUtils.degToRad(e.beta || 0);
  const gamma = THREE.MathUtils.degToRad(e.gamma || 0);
  const screenAngle = (screen.orientation && typeof screen.orientation.angle === 'number')
    ? screen.orientation.angle
    : (window.orientation || 0);
  const orient = THREE.MathUtils.degToRad(screenAngle);
  tmpEuler.set(beta, alpha, -gamma, 'YXZ');
  deviceQuat.setFromEuler(tmpEuler);
  deviceQuat.multiply(Q1);
  deviceQuat.multiply(tmpQ0.setFromAxisAngle(ZEE, -orient));
  if (!gyroHasData) {
    gyroHasData = true;
    // Start looking where the phone is pointed when the first sample arrives.
    recenterInv.copy(deviceQuat).invert();
    updateGyroButton();
  }
}

function gyroInUse() {
  return gyroEnabled && gyroHasData;
}

function updateGyroButton() {
  btnGyro.classList.toggle('on', gyroInUse());
  btnGyro.classList.toggle('hidden', !('DeviceOrientationEvent' in window));
  if (gyroNeedsPermission && !gyroEnabled) btnGyro.textContent = 'Enable gyro';
  else btnGyro.textContent = 'Gyro';
}

async function enableGyro() {
  if (!('DeviceOrientationEvent' in window)) {
    showToast('This browser doesn\u2019t expose motion sensors.');
    return;
  }
  if (typeof DeviceOrientationEvent.requestPermission === 'function') {
    // iOS Safari needs a user gesture to grant motion access.
    try {
      const res = await DeviceOrientationEvent.requestPermission();
      if (res !== 'granted') {
        showToast('Motion access was not granted.');
        return;
      }
    } catch (e) {
      showToast('Motion access is not available in this browser.');
      return;
    }
  }
  gyroEnabled = true;
  updateGyroButton();
  if (!gyroHasData) showToast('Gyro on — move your phone to look around.');
}

function disableGyro() {
  gyroEnabled = false;
  // Keep the current view when falling back to drag look.
  dragYaw = camera.rotation.y;
  dragPitch = THREE.MathUtils.clamp(camera.rotation.x, -1.35, 1.35);
  updateGyroButton();
}

function onGyroButton() {
  if (gyroEnabled) disableGyro();
  else enableGyro();
}

function recenter() {
  if (gyroInUse()) {
    recenterInv.copy(deviceQuat).invert();
  } else {
    dragYaw = 0;
    dragPitch = 0;
  }
  showToast('View recentered.');
}

// --- Drag / touch look + tap-to-toggle HUD in Cardboard ----------------------
let dragging = false;
let activePointer = null;
let lastX = 0;
let lastY = 0;
let downX = 0;
let downY = 0;
let moved = false;

canvas.addEventListener('pointerdown', (e) => {
  if (activePointer !== null) return;
  activePointer = e.pointerId;
  dragging = true;
  moved = false;
  lastX = downX = e.clientX;
  lastY = downY = e.clientY;
  canvas.classList.add('dragging');
  try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
});

canvas.addEventListener('pointermove', (e) => {
  if (!dragging || e.pointerId !== activePointer) return;
  const dx = e.clientX - lastX;
  const dy = e.clientY - lastY;
  lastX = e.clientX;
  lastY = e.clientY;
  if (Math.abs(e.clientX - downX) + Math.abs(e.clientY - downY) > 10) moved = true;
  if (gyroInUse()) return; // gyro owns the camera while it is active
  dragYaw -= dx * 0.0032;
  dragPitch = THREE.MathUtils.clamp(dragPitch - dy * 0.0032, -1.35, 1.35);
});

function endPointer(e) {
  if (e.pointerId !== activePointer) return;
  dragging = false;
  activePointer = null;
  canvas.classList.remove('dragging');
  try { canvas.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  if (!moved) onTap();
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);

function onTap() {
  if (!cardboard) return;
  hudVisible = !hudVisible;
  document.body.classList.toggle('hud-visible', hudVisible);
  hudHint.classList.add('hidden');
}

// --- Cardboard (stereo split) ------------------------------------------------
function setCardboard(on) {
  cardboard = on;
  document.body.classList.toggle('cardboard', on);
  btnCardboard.classList.toggle('on', on);
  hudVisible = false;
  document.body.classList.remove('hud-visible');
  hudHint.classList.toggle('hidden', !on);
  if (on && 'DeviceOrientationEvent' in window && !gyroEnabled) enableGyro();
  onResize();
  showToast(on
    ? 'Cardboard mode — put the phone in your viewer, tap the screen to show controls.'
    : 'Normal view', 3000);
}

// --- Procedural room ambience --------------------------------------------------
// Tiny WebAudio synth (same idea as the desktop chat's "Rain on the window"):
// filtered noise beds for rain / fire roar / room hum / café murmur, slow LFOs
// to make them breathe, and random tiny pops for the lamp/fire crackle. Started
// only by a tap (mobile browsers need a gesture) and off by default.
const ambience = {
  on: false,
  ctx: null,
  master: null,
  layers: null,
  crackleTimer: null,
  mix: { rain: 0, fire: 0, hum: 0, cafe: 0 },
  brownBuf: null,
  whiteBuf: null,
};

function noiseBuffer(ctx, seconds, brown) {
  const len = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (brown) { last = (last + 0.02 * w) / 1.02; data[i] = last * 3.5; } else data[i] = w;
    }
  }
  return buf;
}

function ambBuild() {
  if (ambience.ctx) return true;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return false;
  try { ambience.ctx = new AC({ latencyHint: 'playback' }); } catch (e) { try { ambience.ctx = new AC(); } catch (e2) { ambience.ctx = null; } }
  const ctx = ambience.ctx;
  if (!ctx) return false;
  ambience.master = ctx.createGain();
  ambience.master.gain.value = 0;
  ambience.master.connect(ctx.destination);
  ambience.whiteBuf = noiseBuffer(ctx, 4, false);
  ambience.brownBuf = noiseBuffer(ctx, 4, true);
  const mk = () => { const g = ctx.createGain(); g.gain.value = 0; g.connect(ambience.master); return g; };
  const layers = { rain: mk(), fire: mk(), hum: mk(), cafe: mk() };
  ambience.layers = layers;
  const lfo = (freq, depth, target) => {
    const osc = ctx.createOscillator(); osc.frequency.value = freq;
    const g = ctx.createGain(); g.gain.value = depth;
    osc.connect(g).connect(target); osc.start();
  };
  const src = (buf) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.start(); return s; };

  // rain: bright hiss + low splash, breathing lowpass
  const rSrc = src(ambience.whiteBuf);
  const rHP = ctx.createBiquadFilter(); rHP.type = 'highpass'; rHP.frequency.value = 480;
  const rLP = ctx.createBiquadFilter(); rLP.type = 'lowpass'; rLP.frequency.value = 4600; rLP.Q.value = 0.4;
  const rTone = ctx.createGain(); rTone.gain.value = 0.55;
  lfo(0.09, 1000, rLP.frequency); lfo(0.13, 0.08, rTone.gain);
  rSrc.connect(rHP).connect(rLP).connect(rTone).connect(layers.rain);
  const rlSrc = src(ambience.brownBuf);
  const rlLP = ctx.createBiquadFilter(); rlLP.type = 'lowpass'; rlLP.frequency.value = 420;
  const rlG = ctx.createGain(); rlG.gain.value = 0.22;
  rlSrc.connect(rlLP).connect(rlG).connect(layers.rain);

  // room hum: warm brown wash + faint 57 Hz tone
  const hSrc = src(ambience.brownBuf);
  const hLP = ctx.createBiquadFilter(); hLP.type = 'lowpass'; hLP.frequency.value = 240;
  const hG = ctx.createGain(); hG.gain.value = 0.65;
  hSrc.connect(hLP).connect(hG).connect(layers.hum);
  const hOsc = ctx.createOscillator(); hOsc.type = 'sine'; hOsc.frequency.value = 57;
  const hOscG = ctx.createGain(); hOscG.gain.value = 0.055;
  hOsc.connect(hOscG).connect(layers.hum); hOsc.start();

  // lamp/fire crackle: low warm roar (pops scheduled in ambCrackleTick)
  const fSrc = src(ambience.brownBuf);
  const fLP = ctx.createBiquadFilter(); fLP.type = 'lowpass'; fLP.frequency.value = 520;
  const fG = ctx.createGain(); fG.gain.value = 0.7;
  fSrc.connect(fLP).connect(fG).connect(layers.fire);
  lfo(0.31, 0.12, fG.gain);

  // café murmur: two band-limited beds swelling slowly
  const cA = src(ambience.whiteBuf);
  const cABP = ctx.createBiquadFilter(); cABP.type = 'bandpass'; cABP.frequency.value = 620; cABP.Q.value = 0.7;
  const cAG = ctx.createGain(); cAG.gain.value = 0.5;
  lfo(0.07, 0.22, cAG.gain);
  cA.connect(cABP).connect(cAG).connect(layers.cafe);
  const cB = src(ambience.whiteBuf);
  const cBBP = ctx.createBiquadFilter(); cBBP.type = 'bandpass'; cBBP.frequency.value = 1350; cBBP.Q.value = 0.9;
  const cBG = ctx.createGain(); cBG.gain.value = 0.24;
  lfo(0.11, 0.1, cBG.gain);
  cB.connect(cBBP).connect(cBG).connect(layers.cafe);
  return true;
}

function ambApplyMix() {
  const ctx = ambience.ctx;
  if (!ctx || !ambience.layers) return;
  const now = ctx.currentTime;
  for (const key of Object.keys(ambience.layers)) {
    const v = ambience.on ? Math.max(0, Math.min(1, Number(ambience.mix[key]) || 0)) : 0;
    ambience.layers[key].gain.setTargetAtTime(v, now, 0.25);
  }
  ambience.master.gain.setTargetAtTime(ambience.on ? 0.5 : 0, now, 0.25);
  if (ambience.on) {
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    ambStartCrackle();
  }
}

function ambPop() {
  const ctx = ambience.ctx;
  if (!ctx || !ambience.on || ambience.mix.fire < 0.02 || ctx.state !== 'running') return;
  try {
    const s = ctx.createBufferSource(); s.buffer = ambience.whiteBuf; s.loop = false;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1300 + Math.random() * 2200; bp.Q.value = 2.2;
    const g = ctx.createGain();
    const t = ctx.currentTime;
    const peak = (0.05 + Math.random() * 0.2) * Math.max(0.25, ambience.mix.fire);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05 + Math.random() * 0.05);
    s.connect(bp).connect(g).connect(ambience.layers.fire);
    s.start(t, Math.random() * 3);
    s.stop(t + 0.14);
  } catch (e) { /* a missed pop is nothing */ }
}

function ambStartCrackle() {
  if (ambience.crackleTimer) return;
  const tick = () => {
    ambience.crackleTimer = null;
    if (ambience.on) ambPop();
    ambience.crackleTimer = setTimeout(tick, 90 + Math.random() * 380);
  };
  ambience.crackleTimer = setTimeout(tick, 200);
}

ambience.applyRoom = function applyRoom(room) {
  const m = (room && room.amb) || { rain: 0, fire: 0, hum: 0.3, cafe: 0 };
  ambience.mix = { rain: m.rain || 0, fire: m.fire || 0, hum: m.hum || 0, cafe: m.cafe || 0 };
  ambApplyMix();
};

function updateAmbienceButton() {
  if (!btnAmbience) return;
  btnAmbience.classList.toggle('on', ambience.on);
  btnAmbience.textContent = ambience.on ? 'Ambience on' : 'Ambience';
  btnAmbience.title = ambience.on
    ? 'Room ambience is on — tap to mute'
    : 'Room ambience — rain, lamp crackle and room hum (synthesized live, no files)';
}

function toggleAmbience() {
  if (!ambience.on) {
    if (!ambBuild()) { showToast('Audio is not available in this browser.'); return; }
    ambience.on = true;
    ambience.applyRoom(currentRoom);
    showToast('Ambience on — ' + currentRoom.label, 2200);
  } else {
    ambience.on = false;
    ambApplyMix();
    showToast('Ambience off.', 1800);
  }
  updateAmbienceButton();
}

// --- Fullscreen ---------------------------------------------------------------
async function toggleFullscreen() {
  try {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen();
      if (screen.orientation && screen.orientation.lock) {
        try { await screen.orientation.lock('landscape'); } catch (e) { /* optional */ }
      }
    } else {
      await document.exitFullscreen();
    }
  } catch (e) {
    showToast('Fullscreen is not available here.');
  }
}
document.addEventListener('fullscreenchange', () => {
  btnFullscreen.classList.toggle('on', !!document.fullscreenElement);
  onResize();
});

// --- Sizing / render loop ----------------------------------------------------
function onResize() {
  const w = Math.max(1, window.innerWidth);
  const h = Math.max(1, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cardboard ? 2 : 2));
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  const ew = cardboard ? Math.max(1, Math.floor(w / 2)) : w;
  eyeL.aspect = ew / h;
  eyeR.aspect = ew / h;
  eyeL.updateProjectionMatrix();
  eyeR.updateProjectionMatrix();
}
window.addEventListener('resize', onResize);
window.addEventListener('orientationchange', () => setTimeout(onResize, 50));

function updateCamera() {
  if (gyroInUse()) {
    camera.quaternion.copy(deviceQuat).multiply(recenterInv);
  } else {
    camera.rotation.set(dragPitch, dragYaw, 0);
  }
}

function render() {
  const w = renderer.domElement.width;
  const h = renderer.domElement.height;
  if (!cardboard) {
    renderer.setViewport(0, 0, w, h);
    renderer.setScissorTest(false);
    renderer.render(scene, camera);
    return;
  }
  // Side-by-side stereo for a Cardboard headset: two viewports, one per lens.
  eyeVec.set(EYE_OFFSET, 0, 0).applyQuaternion(camera.quaternion);
  eyeL.position.copy(camera.position).sub(eyeVec);
  eyeL.quaternion.copy(camera.quaternion);
  eyeR.position.copy(camera.position).add(eyeVec);
  eyeR.quaternion.copy(camera.quaternion);
  const hw = Math.floor(w / 2);
  renderer.setScissorTest(true);
  renderer.setViewport(0, 0, hw, h);
  renderer.setScissor(0, 0, hw, h);
  renderer.render(scene, eyeL);
  renderer.setViewport(hw, 0, w - hw, h);
  renderer.setScissor(hw, 0, w - hw, h);
  renderer.render(scene, eyeR);
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, w, h);
}

function frame() {
  requestAnimationFrame(frame);
  if (document.hidden) return;
  updateCamera();
  render();
}

// --- Boot --------------------------------------------------------------------
function boot() {
  if (!(window.WebGLRenderingContext)) {
    showLoading('WebGL is not available in this browser.');
    return;
  }
  buildRoomButtons();
  gyroNeedsPermission = typeof DeviceOrientationEvent !== 'undefined'
    && typeof DeviceOrientationEvent.requestPermission === 'function';
  gyroEnabled = ('DeviceOrientationEvent' in window) && !gyroNeedsPermission;
  window.addEventListener('deviceorientation', onDeviceOrientation);
  updateGyroButton();

  btnGyro.addEventListener('click', onGyroButton);
  btnRecenter.addEventListener('click', recenter);
  btnCardboard.addEventListener('click', () => setCardboard(!cardboard));
  if (btnAmbience) btnAmbience.addEventListener('click', toggleAmbience);
  btnFullscreen.addEventListener('click', toggleFullscreen);
  // Don't keep humming in the background when the phone locks / the tab hides.
  document.addEventListener('visibilitychange', () => {
    if (!ambience.ctx) return;
    if (document.hidden && ambience.ctx.state === 'running') ambience.ctx.suspend().catch(() => {});
    else if (!document.hidden && ambience.on) ambience.ctx.resume().catch(() => {});
  });

  onResize();
  loadRoom(ROOMS[0], { first: true });
  requestAnimationFrame(frame);
}

boot();
