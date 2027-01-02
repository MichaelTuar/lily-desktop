// Lily's desktop VRM renderer.
// Renders the VRM on a transparent WebGL canvas, animates her idle pose
// (breathing, head/body sway, blinking, moods), and handles hit-testing so the
// transparent parts of the window stay click-through while her body does not.
import * as THREE from 'three';
import { GLTFLoader } from './assets/avatar/lib/jsm/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils } from './assets/avatar/lib/three-vrm.module.js';

const desktop = window.lilyDesktop || null;
const DEFAULT_MODEL_URL = '/assets/avatars/Lily.vrm';
const MAX_TEXTURE = 2048;
const HIT_RADIUS = 5; // px around the pointer sampled for opacity

const log = (m) => { try { desktop && desktop.log(String(m)); } catch (e) {} };
const notifyReady = (p) => { try { desktop && desktop.ready(JSON.stringify(p)); } catch (e) {} };
const notifyFailed = (m) => { try { desktop && desktop.failed(String(m)); } catch (e) {} };

const msgEl = document.getElementById('msg');
const setNote = (text) => {
  if (!msgEl) return;
  msgEl.textContent = text;
  msgEl.classList.toggle('gone', !text);
};

// ---------------------------------------------------------------------------
// Texture cap: keep memory reasonable on weaker GPUs.
// ---------------------------------------------------------------------------
(function capDecodedTextures() {
  if (typeof window.createImageBitmap !== 'function') return;
  const original = window.createImageBitmap.bind(window);
  window.createImageBitmap = function (source, options) {
    return original(source, options).then((bitmap) => {
      const w = bitmap.width || 0;
      const h = bitmap.height || 0;
      if (Math.max(w, h) <= MAX_TEXTURE) return bitmap;
      try {
        const scale = MAX_TEXTURE / Math.max(w, h);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(w * scale));
        canvas.height = Math.max(1, Math.round(h * scale));
        canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        if (typeof bitmap.close === 'function') bitmap.close();
        return original(canvas, { imageOrientation: 'none' });
      } catch (e) {
        return bitmap;
      }
    });
  };
})();

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
let speaking = false;
let startedAt = 0;
let vrm = null;
let renderer = null;
let camera = null;
const scene = new THREE.Scene();

// Desk Drawer props + Mochi & Lumi roommates. Configured from the chat's ✨
// extras panel (main sends a 'desk' command); everything here is procedural
// Three.js geometry plus the two existing pet VRM files. desk.group is added
// once and deliberately survives avatar swaps (disposeAvatar skips it).
const desk = {
  config: { props: [], pets: { mochi: false, lumi: false }, plantScale: 1 },
  group: new THREE.Group(),
  props: {},   // id -> { root, ...userData }
  pets: { mochi: { loaded: false, loading: false }, lumi: { loaded: false, loading: false } },
  steam: [],
  frameHeight: 0,
  floorY: 0,
  centerX: 0,
};
scene.add(desk.group);

const VISEMES = ['aa', 'ih', 'ou', 'ee', 'oh'];
const weights = { aa: 0, ih: 0, ou: 0, ee: 0, oh: 0 };
const targets = { aa: 0, ih: 0, ou: 0, ee: 0, oh: 0 };
const exprNames = { aa: null, ih: null, ou: null, ee: null, oh: null, blink: null };

const MOODS = ['happy', 'sad', 'angry', 'surprised', 'relaxed'];
const moodWeights = { happy: 0, sad: 0, angry: 0, surprised: 0, relaxed: 0 };
const moodTargets = { happy: 0, sad: 0, angry: 0, surprised: 0, relaxed: 0 };
const moodExprNames = { happy: null, sad: null, angry: null, surprised: null, relaxed: null };
let activeMood = 'neutral';

let mouthClock = 0;
let hotViseme = 'aa';
let hotAmp = 0.7;
let syllablePhase = 0;

let blinkClock = 0;
let blinkAt = 2.5 + Math.random() * 3.0;

let headNode = null;
let chestNode = null;
let baseHead = null;
let baseChest = null;
let leftArmNode = null;
let rightArmNode = null;
let baseLeftArm = null;
let baseRightArm = null;
let leftHandBone = null;
let rightHandBone = null;

// Orbiting mode: dragging one of her hands turns the whole model around the
// vertical axis. orbitYaw eases toward orbitTargetYaw and is saved via main.
const initialOrbit = (() => {
  try { return (desktop && desktop.getOrbitState && desktop.getOrbitState()) || null; } catch (e) { return null; }
})();
let orbitMode = !!(initialOrbit && initialOrbit.enabled);
let orbitYaw = (initialOrbit && Number.isFinite(Number(initialOrbit.yaw))) ? Number(initialOrbit.yaw) : 0;
let orbitTargetYaw = orbitYaw;
// Head rotation (Orbiting mode only): dragging the head (face area) turns and
// tilts her with human neck limits, and is remembered like the body turn.
const HEAD_YAW_LIMIT = 1.257; // ~72 deg each way
const HEAD_PITCH_UP = 0.61;   // looking up, ~35 deg
const HEAD_PITCH_DOWN = 0.70; // looking down, ~40 deg
let headYaw = 0;
let headTargetYaw = 0;
let headPitch = 0;
let headTargetPitch = 0;
let baseSceneYaw = 0;
let orbitDragKind = null; // 'hand' | 'head' | null while dragging
let orbitDragX = 0;
let orbitDragY = 0;
let handHover = false;
const headScreens = { x: 0, y: 0, r: 0, visible: false };

// Head pats + giggle (FUTURE IDEAS #4/#14): a quick, nearly-still tap on her
// head is a pat, not a drag. The reaction is a happy flicker, a nuzzle wobble
// (she leans into the hand), and - when her voice is on - a cached giggle
// sample in her own voice (pre-synthesized by the backend, so playback is
// instant and costs zero GPU at pat time).
const SFX_GIGGLE_API = 'http://localhost:3001/api/sfx/giggle';
let patCandidate = null;   // { t, x, y } - pointerdown on her head, tested on pointerup
let patReact = null;       // { t0 } - pat reaction animation in flight
let lastPatAt = 0;         // cooldown so rapid taps don't machine-gun
let giggleCtx = null;      // lazily created AudioContext for giggle playback
let giggleVoiceId = '';    // pushed from main (the chat window's selected voice)
let giggleMuted = false;   // pushed from main (the speak toggle)
let giggleEngineOff = false; // pushed from main: voice engine is Off -> no TTS audio at all
let giggleInFlight = false;

// Idle "glance around" (FUTURE IDEAS #5 - her own life): now and then she
// slowly looks side to side, like a person actually in the room. Small, slow,
// additive to the idle head motion; paused while she speaks or you tilt her head.
let glanceStart = 0;  // performance.now() when the current glance began (0 = idle)
let glanceDur = 3000; // ms
let glanceDir = 1;    // -1 or 1
let glanceAt = 0;     // performance.now() when the next glance is due

// Initialize the head turn from the saved orbit state (like orbitYaw).
{
  const hy = clampHeadRotation(
    (initialOrbit && Number.isFinite(Number(initialOrbit.headYaw))) ? Number(initialOrbit.headYaw) : 0,
    (initialOrbit && Number.isFinite(Number(initialOrbit.headPitch))) ? Number(initialOrbit.headPitch) : 0);
  headYaw = hy[0]; headTargetYaw = hy[0];
  headPitch = hy[1]; headTargetPitch = hy[1];
}
const handScreens = { left: { x: 0, y: 0, visible: false }, right: { x: 0, y: 0, visible: false }, ready: false };

// Poses: poseTarget is the chosen pose name; poseWeights ease toward it so
// switching poses cross-fades smoothly (see setupPoses / applyPose).
const POSE_NAMES = ['stand', 'sit', 'seiza', 'lounge', 'think',
  'casuallean', 'handsbehindback', 'huggingknees', 'journaling'];
let poseTarget = 'stand';
const poseWeights = { stand: 1, sit: 0, seiza: 0, lounge: 0, think: 0, casuallean: 0, handsbehindback: 0, huggingknees: 0, journaling: 0 };
let poseRig = null;

// Ambient idle motion layered on the selected pose. Each pose picks short
// activities at random with idle gaps between them, like a real person:
//   stand  : weight shifting | crossing arms | one hand on a random hip
//   sit    : 20-30 s posture slump + sit-up reset | dangling feet
//   lounge : lazy air kicks | cat stretch with a yawn
const ambient = {
  lastShift: 0,
  stand: {
    activity: null, // 'shift' | 'cross' | 'hipL' | 'hipR'
    phase: 'idle', // 'idle' | 'in' | 'active' | 'out'
    timer: 3,
    hold: 0,
    blend: 0,
    fadeIn: 1.0,
    fadeOut: 1.0,
    last: null,
  },
  sit: {
    activity: null, // 'posture' | 'dangle'
    timer: 2.5,
    last: null,
    phase: 'in', // dangle: 'in' | 'active' | 'out'
    hold: 0,
    legBlend: 0,
    pattern: 'alternate',
    patternTimer: 3,
    legPhase: 0,
    legSpeed: 5.4,
    legSpeedTgt: 5.4,
    legDelta: Math.PI,
    legDeltaTgt: Math.PI,
    legAmpL: 0,
    legAmpR: 0,
    legAmpLTgt: 0.11,
    legAmpRTgt: 0.11,
    dump: {
      phase: 'slump', // 'slump' | 'hold' | 'reset'
      dur: 25,
      progress: 0,
      amount: 0,
      strength: 1,
      side: 1,
      stretch: 0,
      holdTimer: 0,
      resetDur: 1.5,
    },
  },
  lounge: {
    activity: null, // 'kicks' | 'stretch'
    phase: 'idle', // 'idle' | 'in' | 'active' | 'out' (stretch uses 'active')
    timer: 3,
    hold: 0,
    last: null,
    kickBlend: 0,
    kickPattern: 'alternate',
    kickPatternTimer: 3,
    kickPhase: 0,
    kickSpeed: 2.8,
    kickSpeedTgt: 2.8,
    kickDelta: Math.PI,
    kickDeltaTgt: Math.PI,
    kickAmpL: 0,
    kickAmpR: 0,
    kickAmpLTgt: 0.2,
    kickAmpRTgt: 0.2,
    stretchProgress: 0,
    stretchDur: 3.8,
    stretchEnv: 0,
    yawnOpen: 0,
    yawnEyes: 0,
  },
};

// ---------------------------------------------------------------------------
// Free Spirit mode: she keeps herself busy. On a lazy random schedule she
// drifts between poses (the ambient activities above keep her hands and face
// occupied in between), and occasionally a mood flickers across her face for
// a moment before settling back - the desktop-companion equivalent of having
// her own life. Choosing any pose from the menu switches the mode off:
// explicit intent always wins.
// ---------------------------------------------------------------------------
let freeSpirit = false;
let freeSpiritTimer = null;
let moodFlickerTimer = null;
let commandMood = 'neutral'; // last mood explicitly commanded (menu / chat reactions)

const FS_MIN_MS = 25000;   // laziest gap between her decisions
const FS_MAX_MS = 95000;   // "busiest" gap

function applyMoodTargets(key) {
  const m = MOODS.includes(key) ? key : 'neutral';
  activeMood = m;
  for (const mm of MOODS) moodTargets[mm] = mm === m ? 0.85 : 0;
}

function freeSpiritTick() {
  freeSpiritTimer = null;
  if (!freeSpirit) return;
  if (!ready) { scheduleFreeSpirit(); return; } // avatar still loading: try lazily again
  // Drift to a different pose (the poseWeights cross-fade does the rest). No
  // mood flicker here on purpose: a random expression landing on a random pose
  // read as a glitch rather than aliveness. Her face stays on the mood she is
  // actually wearing (commanded or reaction-driven), so she reads as coherent.
  const others = POSE_NAMES.filter((p) => p !== poseTarget);
  if (others.length) poseTarget = canonicalPose(others[Math.floor(Math.random() * others.length)]);
  scheduleFreeSpirit();
}

function scheduleFreeSpirit() {
  if (!freeSpirit || freeSpiritTimer) return;
  freeSpiritTimer = setTimeout(freeSpiritTick, FS_MIN_MS + Math.random() * (FS_MAX_MS - FS_MIN_MS));
}

function setFreeSpirit(on) {
  const next = !!on;
  if (next === freeSpirit) return;
  freeSpirit = next;
  if (freeSpiritTimer) { clearTimeout(freeSpiritTimer); freeSpiritTimer = null; }
  if (freeSpirit) {
    // A lazy beat first - she was mid-thought when the mode switched on.
    scheduleFreeSpirit();
  } else {
    // Cancel any pending flicker restore and settle back to the commanded mood.
    if (moodFlickerTimer) { clearTimeout(moodFlickerTimer); moodFlickerTimer = null; }
    applyMoodTargets(commandMood);
  }
}

let running = false;
let lastFrame = 0;
let elapsed = 0;
let frames = 0;
let fpsClock = 0;
let ready = false;

// Full-body framing computed from the loaded VRM's bounds.
let frameTarget = new THREE.Vector3(0, 0.8, 0);
let frameDist = 3.2;
const FRAME_PAD = 1.10;


// ---------------------------------------------------------------------------
// Public API (kept compatible with the Android avatar)
// ---------------------------------------------------------------------------
window.lily = {
  setSpeaking(value) {
    speaking = !!value;
    if (speaking) {
      startedAt = performance.now();
      mouthClock = 0;
    } else {
      for (const v of VISEMES) targets[v] = 0;
    }
  },
  setMood(mood) {
    const key = String(mood || 'neutral').toLowerCase().trim();
    applyMoodTargets(key);
    commandMood = MOODS.includes(key) ? key : 'neutral';
    // An explicit mood always supersedes a pending Free Spirit flicker.
    if (moodFlickerTimer) { clearTimeout(moodFlickerTimer); moodFlickerTimer = null; }
  },
  setPaused(value) {
    if (value) stopLoop(); else startLoop();
  },
  setPose(name) {
    const key = canonicalPose(name);
    poseTarget = key;
    log('pose -> ' + poseTarget);
    return poseTarget;
  },
  // Brightness multiplier for the four scene lights (0.2 dim .. 1.5 bright;
  // 1.0 = the original studio look). The desktop Lighting submenu owns it.
  setLightScale(value) {
    const v = Number(value);
    lightScale = Number.isFinite(v) ? Math.max(0.2, Math.min(1.5, v)) : 1.0;
    applyLightScale();
  },
  snapshot() {
    const deg = (rad) => Math.round((rad * 180 / Math.PI) * 10) / 10;
    return {
      ready,
      mood: activeMood,
      pose: poseTarget,
      speaking,
      frames,
      lightScale,
      expressions: { ...exprNames },
      bounds: ready && vrm ? new THREE.Box3().setFromObject(vrm.scene).getSize(new THREE.Vector3()).toArray() : null,
      orbit: {
        mode: orbitMode ? 'orbiting' : 'normal',
        yawDeg: deg(orbitYaw),
        targetDeg: deg(orbitTargetYaw),
        dragging: !!orbitDragKind,
        head: { yawDeg: deg(headYaw), pitchDeg: deg(headPitch) },
      },
      head: headScreens.visible ? { x: Math.round(headScreens.x), y: Math.round(headScreens.y), r: Math.round(headScreens.r) } : null,
      hands: handScreens.ready ? {
        left: [Math.round(handScreens.left.x), Math.round(handScreens.left.y)],
        right: [Math.round(handScreens.right.x), Math.round(handScreens.right.y)],
      } : null,
      idle: {
        weightShift: Math.round(ambient.lastShift * 100) / 100,
        standActivity: ambient.stand.activity || 'idle',
        standPhase: ambient.stand.phase,
        standBlend: Math.round(ambient.stand.blend * 100) / 100,
        sitActivity: ambient.sit.activity || 'idle',
        slumpPhase: ambient.sit.dump.phase,
        slump: Math.round(ambient.sit.dump.amount * 100) / 100,
        stretch: Math.round(ambient.sit.dump.stretch * 100) / 100,
        legBlend: Math.round(ambient.sit.legBlend * 100) / 100,
        legPattern: ambient.sit.pattern,
        legAmp: [Math.round(ambient.sit.legAmpL * 100) / 100, Math.round(ambient.sit.legAmpR * 100) / 100],
        legPhase: Math.round(ambient.sit.legPhase * 100) / 100,
        loungeActivity: ambient.lounge.activity || 'idle',
        loungePhase: ambient.lounge.phase,
        kickBlend: Math.round(ambient.lounge.kickBlend * 100) / 100,
        kickPattern: ambient.lounge.kickPattern,
        kickAmp: [Math.round(ambient.lounge.kickAmpL * 100) / 100, Math.round(ambient.lounge.kickAmpR * 100) / 100],
        kickPhase: Math.round(ambient.lounge.kickPhase * 100) / 100,
        stretchEnv: Math.round(ambient.lounge.stretchEnv * 100) / 100,
        yawnOpen: Math.round(ambient.lounge.yawnOpen * 100) / 100,
        yawnEyes: Math.round(ambient.lounge.yawnEyes * 100) / 100,
      },
    };
  },
  ping() { return speaking ? 'speaking' : 'idle'; },
  // Forward to the floating chat window (the chat panel has its own window).
  sendMessage(text) {
    if (desktop && desktop.sendChat) desktop.sendChat(text);
  },
};

if (desktop && desktop.onCommand) {
  desktop.onCommand((cmd) => {
    if (!cmd) return;
    if (cmd.type === 'mood') window.lily.setMood(cmd.value);
    else if (cmd.type === 'pose') { setFreeSpirit(false); window.lily.setPose(cmd.value); }
    else if (cmd.type === 'free-spirit') setFreeSpirit(cmd.enabled);
    else if (cmd.type === 'speaking') window.lily.setSpeaking(cmd.value);
    else if (cmd.type === 'orbit') setOrbitMode(cmd.enabled);
    else if (cmd.type === 'orbit-yaw') setOrbitAngle(cmd.yaw, !!cmd.instant);
    else if (cmd.type === 'orbit-head') setHeadRotation(cmd.yaw, cmd.pitch, !!cmd.instant);
    else if (cmd.type === 'light-scale') window.lily.setLightScale(cmd.value);
    else if (cmd.type === 'set-model') {
      if (cmd.url) {
        disposeAvatar();
        startAvatarLoad(cmd.url);
      }
    }
    // Giggle SFX (#14): the chat window pushes the selected voice + mute state
    // so a head pat (or a laugh trigger) can play a sample in her own voice.
    else if (cmd.type === 'voice-state') {
      giggleVoiceId = String(cmd.voice || '');
      giggleMuted = !!cmd.muted;
      giggleEngineOff = String(cmd.engine || '') === 'off';
    }
    else if (cmd.type === 'giggle') reactToPat({ fromChat: true });
    // Desk Drawer + roommates (pushed by main from the extras panel prefs).
    else if (cmd.type === 'desk') {
      const c = cmd.config || {};
      desk.config = {
        props: Array.isArray(c.props) ? c.props.filter((p) => DESK_PROP_IDS.includes(p)) : [],
        pets: { mochi: !!(c.pets && c.pets.mochi), lumi: !!(c.pets && c.pets.lumi) },
        plantScale: Math.max(0.4, Math.min(1.4, Number(c.plantScale) || 1)),
      };
      syncDesk();
      log('desk config -> [' + desk.config.props.join(',') + '] pets: '
        + (desk.config.pets.mochi ? 'mochi ' : '') + (desk.config.pets.lumi ? 'lumi' : ''));
    }
    // Mug steam when the user sends a chat message.
    else if (cmd.type === 'steam') spawnSteam();
  });
}

// ---------------------------------------------------------------------------
// Renderer, camera, lights
// ---------------------------------------------------------------------------
const canvas = document.getElementById('c');

try {
  renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    premultipliedAlpha: true,
    powerPreference: 'high-performance',
  });
} catch (err) {
  setNote('Could not start the 3D renderer on this PC.');
  notifyFailed('WebGL unavailable: ' + err.message);
  throw err;
}

renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.setClearColor(0x000000, 0);
renderer.autoClear = true;

camera = new THREE.PerspectiveCamera(30, 1, 0.05, 40);

// Soft studio-style lighting so she reads well over any wallpaper. The four
// intensities below are the 1.0 base; setLightScale() (the right-click/tray
// "Lighting" submenu, twin of the phone's Lighting slider) multiplies them.
const LIGHT_BASE = { ambient: 1.25, key: 0.85, rim: 0.35, fill: 0.25 };
let lightScale = 1.0;
const ambientLight = new THREE.AmbientLight(0xffffff, LIGHT_BASE.ambient);
scene.add(ambientLight);
const key = new THREE.DirectionalLight(0xffffff, LIGHT_BASE.key);
key.position.set(0.6, 2.2, 3.0);
scene.add(key);
const rim = new THREE.DirectionalLight(0xbfd4ff, LIGHT_BASE.rim);
rim.position.set(-1.6, 1.8, -1.4);
scene.add(rim);
const fill = new THREE.DirectionalLight(0xffe6f2, LIGHT_BASE.fill);
fill.position.set(-2.0, 0.8, 2.0);
scene.add(fill);

function applyLightScale() {
  ambientLight.intensity = LIGHT_BASE.ambient * lightScale;
  key.intensity = LIGHT_BASE.key * lightScale;
  rim.intensity = LIGHT_BASE.rim * lightScale;
  fill.intensity = LIGHT_BASE.fill * lightScale;
  applyDeskLighting(); // desk lamp glow follows the Lighting brightness
}

const gl = renderer.getContext();

function resize() {
  const w = Math.max(1, canvas.clientWidth);
  const h = Math.max(1, canvas.clientHeight);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
resize();
window.addEventListener('resize', resize);

// ---------------------------------------------------------------------------
// Load the VRM
// ---------------------------------------------------------------------------
const loader = new GLTFLoader();
loader.register((parser) => new VRMLoaderPlugin(parser));

function startAvatarLoad(url) {
  log('loading ' + url);
  setNote('Loading Lily…');
  loader.load(
    url,
    (gltf) => onLoaded(gltf),
    (event) => {
      if (!event || !event.total) return;
      const pct = Math.min(99, Math.round((event.loaded / event.total) * 100));
      setNote('Loading Lily — ' + pct + '%');
    },
    (err) => {
      log('load failed: ' + (err && err.message));
      setNote('Lily could not be loaded.');
      notifyFailed('load failed: ' + ((err && err.message) || err));
    },
  );
}

// Free the current model so switching VRMs doesn't leak GPU resources.
function disposeAvatar() {
  if (vrm) {
    const disposeNode = (root) => {
      root.traverse((obj) => {
        if (obj.geometry) { try { obj.geometry.dispose(); } catch (e) {} }
        const mats = obj.material ? (Array.isArray(obj.material) ? obj.material : [obj.material]) : [];
        for (const m of mats) {
          if (!m) continue;
          for (const v of Object.values(m)) { if (v && v.isTexture) { try { v.dispose(); } catch (e) {} } }
          if (typeof m.dispose === 'function') { try { m.dispose(); } catch (e) {} }
        }
      });
    };
    disposeNode(vrm.scene);
  }
  // Remove the old avatar objects but keep the persistent scene lights
  // (removing them leaves every later model with no light and renders black).
  for (let i = scene.children.length - 1; i >= 0; i--) {
    const child = scene.children[i];
    // Keep the lights and the persistent desk group (props, roommates, steam).
    if (!child.isLight && child !== desk.group) scene.remove(child);
  }

  vrm = null;
  ready = false;
  const names = [];
  for (const v of VISEMES) { exprNames[v] = null; }
  exprNames.blink = null;
  headNode = null;
  chestNode = null;
  baseHead = null;
  baseChest = null;
  leftArmNode = null;
  rightArmNode = null;
  baseLeftArm = null;
  baseRightArm = null;
  leftHandBone = null;
  rightHandBone = null;
  baseSceneYaw = 0;
  handScreens.ready = false;
  headScreens.visible = false;
  orbitDragKind = null;
  patCandidate = null;
  patReact = null;
  handHover = false;
  document.body.classList.remove('orbit-hand', 'orbit-dragging');
  poseRig = null;
  poseTarget = 'stand';
  for (const p of POSE_NAMES) poseWeights[p] = p === 'stand' ? 1 : 0;
  resetAmbient();
  for (const m of MOODS) {
    moodWeights[m] = 0;
    moodTargets[m] = 0;
    moodExprNames[m] = null;
  }
  for (const v of VISEMES) { weights[v] = 0; targets[v] = 0; }
  speakReset();

  setNote('Loading Lily…');
}

function speakReset() {
  speaking = false;
  for (const v of VISEMES) targets[v] = 0;
}

// Load the persisted avatar (your last pick) instead of always the default, so
// a restart doesn't drop you back on Lily. Falls back to the default if nothing
// is saved or the bridge is unavailable.
const savedVrmUrl = (() => {
  try { return (desktop && desktop.getSavedVrm && desktop.getSavedVrm()) || DEFAULT_MODEL_URL; }
  catch (e) { return DEFAULT_MODEL_URL; }
})();
startAvatarLoad(savedVrmUrl);

function onLoaded(gltf) {
  try {
    vrm = gltf.userData.vrm;
    if (!vrm) {
      setNote('That file is not a VRM avatar.');
      notifyFailed('no VRM data in file');
      return;
    }

    try { VRMUtils.removeUnnecessaryVertices(gltf.scene); } catch (e) { log('removeUnnecessaryVertices: ' + e.message); }
    try { VRMUtils.combineSkeletons(gltf.scene); } catch (e) { log('combineSkeletons: ' + e.message); }
    try {
      if (!vrm.meta || vrm.meta.metaVersion !== '1') VRMUtils.rotateVRM0(vrm);
    } catch (e) { log('rotateVRM0: ' + e.message); }
    baseSceneYaw = vrm.scene.rotation.y;
    vrm.scene.rotation.y = baseSceneYaw + orbitYaw;

    vrm.scene.traverse((o) => {
      if (o.isMesh || o.isSkinnedMesh) o.frustumCulled = false;
    });

    scene.add(vrm.scene);

    const ex = vrm.expressionManager;
    const names = expressionNames(ex);
    for (const v of VISEMES) exprNames[v] = pickName(names, [v, v.toUpperCase(), v[0], v[0].toUpperCase()]);
    exprNames.blink = pickName(names, ['blink', 'Blink', 'blinkClose']);

    moodExprNames.happy = pickName(names, ['happy', 'Happy', 'joy', 'Joy']);
    moodExprNames.sad = pickName(names, ['sad', 'Sad', 'sorrow', 'Sorrow']);
    moodExprNames.angry = pickName(names, ['angry', 'Angry']);
    moodExprNames.surprised = pickName(names, ['surprised', 'Surprised', 'surprise']);
    moodExprNames.relaxed = pickName(names, ['relaxed', 'Relaxed', 'fun', 'Fun']);

    headNode = vrm.humanoid && vrm.humanoid.getNormalizedBoneNode('head');
    chestNode = vrm.humanoid && (vrm.humanoid.getNormalizedBoneNode('upperChest')
      || vrm.humanoid.getNormalizedBoneNode('chest')
      || vrm.humanoid.getNormalizedBoneNode('spine'));
    baseHead = headNode ? headNode.quaternion.clone() : null;
    baseChest = chestNode ? chestNode.quaternion.clone() : null;

    restArms(vrm);

    leftArmNode = vrm.humanoid && vrm.humanoid.getNormalizedBoneNode('leftUpperArm');
    rightArmNode = vrm.humanoid && vrm.humanoid.getNormalizedBoneNode('rightUpperArm');
    baseLeftArm = leftArmNode ? leftArmNode.quaternion.clone() : null;
    baseRightArm = rightArmNode ? rightArmNode.quaternion.clone() : null;
    leftHandBone = vrm.humanoid && vrm.humanoid.getNormalizedBoneNode('leftHand');
    rightHandBone = vrm.humanoid && vrm.humanoid.getNormalizedBoneNode('rightHand');

    setupPoses(vrm);

    vrm.update(0);
    frameFullBody();

    // Render one frame synchronously so the first visible frame is already posed.
    renderer.render(scene, camera);

    ready = true;
    setNote('');
    startLoop();
    syncDesk(); // props + roommates place themselves relative to her new frame

    const meta = (vrm.meta && (vrm.meta.title || vrm.meta.name)) || 'avatar';
    log('avatar ready: ' + meta + ' · expressions [' + names.join(', ') + ']');
    notifyReady({
      name: String(meta),
      expressions: names,
      visemes: VISEMES.filter((v) => exprNames[v]),
      frameDist,
      frameTarget: frameTarget.toArray(),
    });
  } catch (err) {
    log('setup failed: ' + err.message);
    setNote('Lily could not be prepared.');
    notifyFailed('setup failed: ' + err.message);
  }
}

function expressionNames(manager) {
  if (!manager) return [];
  try {
    if (manager.expressionMap && typeof manager.expressionMap.keys === 'function') {
      return Array.from(manager.expressionMap.keys());
    }
  } catch (e) {}
  const list = manager.expressions;
  if (Array.isArray(list)) return list.map((e) => e.expressionName || e.name).filter(Boolean);
  return [];
}

function pickName(names, candidates) {
  for (const c of candidates) {
    if (names.includes(c)) return c;
  }
  return null;
}

// Relaxed arms at her sides instead of a T-pose. The aim rotation is computed
// in avatar space from each arm's actual rest direction and converted through
// the normalized rig's world orientation, so the same rule works for VRM 0.x
// (180° flipped scene) and VRM 1.0 models alike.
function restArms(avatar) {
  if (!avatar || !avatar.humanoid) return;
  const root = avatar.humanoid.normalizedHumanBonesRoot;
  if (!root) return;
  const sceneNode = avatar.scene;
  const savedRotY = sceneNode.rotation.y;
  sceneNode.rotation.y = baseSceneYaw;
  sceneNode.updateMatrixWorld(true);
  const rigQ = new THREE.Quaternion();
  root.getWorldQuaternion(rigQ);
  sceneNode.rotation.y = savedRotY;
  sceneNode.updateMatrixWorld(true);
  const invRigQ = rigQ.clone().invert();

  const lowerArm = (side, targetDir) => {
    const upper = avatar.humanoid.getNormalizedBoneNode(side + 'UpperArm');
    const child = avatar.humanoid.getNormalizedBoneNode(side + 'LowerArm');
    if (!upper || !child || child.position.lengthSq() < 1e-10) return;
    const restDir = child.position.clone().normalize().applyQuaternion(rigQ);
    const target = new THREE.Vector3(targetDir[0], targetDir[1], targetDir[2]).normalize();
    const qAvatar = new THREE.Quaternion().setFromUnitVectors(restDir, target);
    upper.quaternion.multiply(invRigQ.clone().multiply(qAvatar).multiply(rigQ));
  };

  // Arms hang down, slightly away from the body (same relaxed look as Lily).
  lowerArm('left', [0.38, -0.925, 0.02]);
  lowerArm('right', [-0.38, -0.925, 0.02]);
  const leftLower = avatar.humanoid.getNormalizedBoneNode('leftLowerArm');
  if (leftLower) leftLower.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -0.28, 0)));
  const rightLower = avatar.humanoid.getNormalizedBoneNode('rightLowerArm');
  if (rightLower) rightLower.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0.28, 0)));
}

// Frame the whole body with a little headroom/floor margin. The window keeps
// the same aspect ratio at every scale, so one camera setup works for all sizes.
function frameFullBody() {
  vrm.scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(vrm.scene);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const height = Math.max(0.2, size.y);

  // Some skinned VRM bounds can be inflated by bind-pose geometry; guard with
  // the humanoid skeleton's head-to-foot span when it looks more reliable.
  let skelHeight = 0;
  if (vrm.humanoid) {
    const head = vrm.humanoid.getNormalizedBoneNode('head');
    const foot = vrm.humanoid.getNormalizedBoneNode('leftFoot');
    if (head && foot) {
      const hp = head.getWorldPosition(new THREE.Vector3());
      const fp = foot.getWorldPosition(new THREE.Vector3());
      skelHeight = hp.y - fp.y;
    }
  }
  let finalHeight = height;
  if (skelHeight > 0.3 && (height < skelHeight * 0.9 || height > skelHeight * 2.2)) {
    // Fall back to a head-to-foot estimate: foot sole is below the ankle bone.
    finalHeight = skelHeight * 1.14;
    log('bbox height ' + height.toFixed(3) + ' looked off; using skeleton estimate ' + finalHeight.toFixed(3));
  }

  const vFov = THREE.MathUtils.degToRad(camera.fov);
  frameDist = (finalHeight * FRAME_PAD) / (2 * Math.tan(vFov / 2));
  frameTarget.set(center.x, center.y, 0);
  // Desk Drawer / roommates place themselves relative to her frame and scale.
  desk.frameHeight = finalHeight;
  desk.centerX = center.x;
  desk.floorY = center.y - finalHeight / 2;
  log('frame: bbox=' + size.toArray().map((n) => n.toFixed(2)).join('x')
    + ' center=' + center.toArray().map((n) => n.toFixed(2)).join(',')
    + ' dist=' + frameDist.toFixed(2));

  camera.position.set(frameTarget.x, frameTarget.y, frameDist);
  camera.lookAt(frameTarget);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
}

// ---------------------------------------------------------------------------
// Orbiting mode: turn Lily around by dragging her hands
// ---------------------------------------------------------------------------
function setOrbitMode(enabled) {
  orbitMode = !!enabled;
  if (!orbitMode) {
    handHover = false;
    document.body.classList.remove('orbit-hand');
  }
  pointer.moved = true;
  log('orbit mode ' + (orbitMode ? 'on' : 'off'));
}

// Human neck limits for the head turn.
function clampHeadRotation(yaw, pitch) {
  const y = Number.isFinite(yaw) ? yaw : 0;
  const p = Number.isFinite(pitch) ? pitch : 0;
  return [Math.max(-HEAD_YAW_LIMIT, Math.min(HEAD_YAW_LIMIT, y)),
          Math.max(-HEAD_PITCH_UP, Math.min(HEAD_PITCH_DOWN, p))];
}

function setHeadRotation(yaw, pitch, instant) {
  const c = clampHeadRotation(yaw, pitch);
  headTargetYaw = c[0];
  headTargetPitch = c[1];
  if (instant) {
    headYaw = headTargetYaw;
    headPitch = headTargetPitch;
  }
}

function setOrbitAngle(yaw, instant) {
  const v = Number(yaw);
  orbitTargetYaw = Number.isFinite(v) ? v : 0;
  if (instant) orbitYaw = orbitTargetYaw;
}

function applyOrbit(dt) {
  if (!vrm) return;
  if (orbitYaw !== orbitTargetYaw) {
    const k = 1 - Math.exp(-dt * 22);
    orbitYaw += (orbitTargetYaw - orbitYaw) * k;
    if (Math.abs(orbitTargetYaw - orbitYaw) < 0.0005) orbitYaw = orbitTargetYaw;
  }
  // Head turn eases the same way (real-person range, applied after the pose
  // and idle head motion).
  if (headYaw !== headTargetYaw || headPitch !== headTargetPitch) {
    const k = 1 - Math.exp(-dt * 22);
    headYaw += (headTargetYaw - headYaw) * k;
    headPitch += (headTargetPitch - headPitch) * k;
    if (Math.abs(headTargetYaw - headYaw) < 0.0004) headYaw = headTargetYaw;
    if (Math.abs(headTargetPitch - headPitch) < 0.0004) headPitch = headTargetPitch;
  }
  vrm.scene.rotation.y = baseSceneYaw + orbitYaw;
}

const _handWorld = new THREE.Vector3();

function projectHandToScreen(node, out) {
  if (!node) { out.visible = false; return false; }
  node.getWorldPosition(_handWorld);
  _handWorld.project(camera);
  out.x = (_handWorld.x * 0.5 + 0.5) * canvas.clientWidth;
  out.y = (-_handWorld.y * 0.5 + 0.5) * canvas.clientHeight;
  out.visible = _handWorld.z > -1 && _handWorld.z < 1;
  return out.visible;
}

function updateHandScreens() {
  const l = projectHandToScreen(leftHandBone, handScreens.left);
  const r = projectHandToScreen(rightHandBone, handScreens.right);
  handScreens.ready = !!(l || r);
}

function handAt(x, y) {
  if (!orbitMode || !handScreens.ready) return false;
  // Stay generous enough to grab easily at any window size (Lily is 420px wide at 100%).
  const radius = Math.max(28, 46 * (canvas.clientWidth / 420));
  for (const side of ['left', 'right']) {
    const h = handScreens[side];
    if (!h || !h.visible) continue;
    const dx = x - h.x;
    const dy = y - h.y;
    if (dx * dx + dy * dy <= radius * radius) return true;
  }
  return false;
}

function updateHandHover() {
  const near = !!(orbitMode && ready && interactive && pointer.inside && !dragging && (handAt(pointer.x, pointer.y) || headAt(pointer.x, pointer.y)));
  if (near !== handHover) {
    handHover = near;
    document.body.classList.toggle('orbit-hand', near);
  }
}

// Head hit target: the middle of the head/skull (slightly above the head
// bone), with a radius from her head size in world units.
const _headWorld = new THREE.Vector3();
const _headUp = new THREE.Vector3();
const _headQuat = new THREE.Quaternion();
const _headProj = new THREE.Vector3();

function updateHeadScreen() {
  const hs = headScreens;
  hs.visible = false;
  if (!headNode || !ready) return;
  headNode.getWorldPosition(_headWorld);
  headNode.getWorldQuaternion(_headQuat);
  _headUp.set(0, 1, 0).applyQuaternion(_headQuat);
  const scale = poseRig ? poseRig.bodyScale : 1;
  const center = _headWorld.clone().addScaledVector(_headUp, 0.085 * scale);
  _headProj.copy(center).project(camera);
  hs.x = (_headProj.x * 0.5 + 0.5) * canvas.clientWidth;
  hs.y = (-_headProj.y * 0.5 + 0.5) * canvas.clientHeight;
  hs.visible = _headProj.z > -1 && _headProj.z < 1;
  if (!hs.visible) return;
  // Projected size of a 0.15-unit radius in the world.
  const camInv = camera.matrixWorldInverse;
  const depth = -center.clone().applyMatrix4(camInv).z;
  const tanHalf = Math.tan((camera.fov * Math.PI) / 360);
  const pxPerUnit = (canvas.clientHeight * 0.5) / (Math.max(depth, 0.1) * tanHalf);
  hs.r = Math.max(0.15 * scale * pxPerUnit, 20 * (canvas.clientWidth / 420));
}

// Circle test against her projected head, independent of orbit mode (pats
// work in every mode; only the head-turn drag needs orbit mode).
function headHit(x, y) {
  if (!headScreens.visible) return false;
  const dx = x - headScreens.x;
  const dy = y - headScreens.y;
  return dx * dx + dy * dy <= headScreens.r * headScreens.r;
}

function headAt(x, y) {
  return orbitMode && headHit(x, y);
}

// ---------------------------------------------------------------------------
// Head pat reaction + giggle playback
// ---------------------------------------------------------------------------

// Play one cached giggle sample through a small Web Audio context. Never
// throws visibly and never waits longer than ~2.5 s: if the backend is still
// synthesizing this voice's first set, this pat stays silent and the samples
// land for the next one (the backend warms them after every speak anyway).
function playGiggle() {
  if (giggleInFlight) return;
  giggleInFlight = true;
  const ctrl = new AbortController();
  const timer = setTimeout(() => { try { ctrl.abort(); } catch (e) {} }, 2500);
  const url = SFX_GIGGLE_API + '?voice=' + encodeURIComponent(giggleVoiceId) + '&v=random';
  fetch(url, { signal: ctrl.signal })
    .then((res) => (res.ok ? res.arrayBuffer() : null))
    .then((data) => {
      if (!data) return null;
      if (!giggleCtx) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return null;
        giggleCtx = new Ctx({ latencyHint: 'playback' });
      }
      if (giggleCtx.state === 'suspended') { try { giggleCtx.resume(); } catch (e) {} }
      return giggleCtx.decodeAudioData(data).then((buf) => {
        const src = giggleCtx.createBufferSource();
        src.buffer = buf;
        src.connect(giggleCtx.destination);
        src.start();
        return null;
      });
    })
    .catch(() => {}) // giggle is a garnish: silent is fine, errors are not
    .finally(() => { clearTimeout(timer); giggleInFlight = false; });
}

// One pat reaction: happy flicker across her face (then settle back to
// whatever mood was commanded), the nuzzle wobble, and a giggle.
// touch=false is the chat-laugh variant (she heard you laugh, not felt it):
// same joy, no nuzzle/hop because nothing touched her.
function reactToPat(opts) {
  const touch = !(opts && opts.fromChat);
  const now = performance.now();
  if (now - lastPatAt < 1500) return;
  lastPatAt = now;
  applyMoodTargets('happy');
  if (moodFlickerTimer) clearTimeout(moodFlickerTimer);
  moodFlickerTimer = setTimeout(() => {
    moodFlickerTimer = null;
    applyMoodTargets(commandMood);
  }, 3500);
  if (touch) patReact = { t0: now };
  // A giggle over her own reply audio would be rude - the visual still lands.
  // With the voice engine Off she never fetches giggle audio (no TTS worker).
  if (!giggleMuted && !giggleEngineOff && giggleVoiceId && !speaking) playGiggle();
  log(touch ? 'head pat!' : 'giggle (laugh trigger)');
}

// ---------------------------------------------------------------------------
// Desk Drawer props + Mochi & Lumi roommates
// ---------------------------------------------------------------------------
const DESK_PROP_IDS = ['lamp', 'mug', 'plant', 'frame', 'books', 'shell'];
const _deskRay = new THREE.Raycaster();
const _deskNdc = new THREE.Vector2();
const _steamGeo = new THREE.SphereGeometry(1, 8, 6);
const _leafGeo = new THREE.SphereGeometry(1, 12, 10);

function deskMat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.75, metalness: 0.05, ...opts });
}

function disposeObject3D(root) {
  if (!root) return;
  root.traverse((obj) => {
    if (obj.geometry && obj.geometry !== _steamGeo && obj.geometry !== _leafGeo) {
      try { obj.geometry.dispose(); } catch (e) {}
    }
    const mats = obj.material ? (Array.isArray(obj.material) ? obj.material : [obj.material]) : [];
    for (const m of mats) {
      if (!m) continue;
      for (const v of Object.values(m)) { if (v && v.isTexture) { try { v.dispose(); } catch (e) {} } }
      try { m.dispose(); } catch (e) {}
    }
  });
}

// Warm desk lamp: base, stem, shade, glowing bulb, soft halo + a little point
// light whose intensity follows the Lighting brightness.
function buildLamp(H) {
  const root = new THREE.Group();
  root.userData.deskKind = 'lamp';
  const baseMat = deskMat(0x3a3f4a, { roughness: 0.5, metalness: 0.5 });
  const stemMat = deskMat(0x8a8f99, { roughness: 0.35, metalness: 0.75 });
  const shadeMat = deskMat(0xffd9a0, { emissive: 0xffb45c, emissiveIntensity: 1.0, roughness: 0.6 });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.062 * H, 0.072 * H, 0.016 * H, 24), baseMat);
  base.position.y = 0.008 * H;
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.011 * H, 0.014 * H, 0.22 * H, 12), stemMat);
  stem.position.y = 0.12 * H;
  const joint = new THREE.Mesh(new THREE.SphereGeometry(0.018 * H, 12, 10), stemMat);
  joint.position.y = 0.232 * H;
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.036 * H, 0.088 * H, 0.085 * H, 24, 1, true), shadeMat);
  shade.position.y = 0.272 * H;
  shadeMat.side = THREE.DoubleSide;
  const bulbMat = new THREE.MeshBasicMaterial({ color: 0xfff0c8 });
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.03 * H, 14, 12), bulbMat);
  bulb.position.y = 0.255 * H;
  const haloMat = new THREE.MeshBasicMaterial({ color: 0xffd28a, transparent: true, opacity: 0.12, depthWrite: false });
  const halo = new THREE.Mesh(new THREE.SphereGeometry(0.11 * H, 16, 12), haloMat);
  halo.position.y = 0.255 * H;
  const light = new THREE.PointLight(0xffc37a, 0.45, 1.6 * H, 1.6);
  light.position.set(0, 0.26 * H, 0.05 * H);
  root.add(base, stem, joint, shade, bulb, halo, light);
  root.userData.lampHandles = { light, bulbMat, haloMat, shadeMat };
  return root;
}

// Modern minimal side table (light oak top, slim matte-black steel stem and
// flat round base) holding the coffee mug. Steam puffs spawn from mugTop.
// (Beta-test fix: the old chunky wooden pedestal read as "medieval".)
function buildMug(H) {
  const root = new THREE.Group();
  const topMat = deskMat(0xd6c3a5, { roughness: 0.6 });
  const steel = deskMat(0x2a2e35, { roughness: 0.32, metalness: 0.75 });
  const tableTopY = 0.262 * H;
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.084 * H, 0.084 * H, 0.012 * H, 36), topMat);
  top.position.y = tableTopY;
  const edge = new THREE.Mesh(new THREE.TorusGeometry(0.084 * H, 0.0045 * H, 8, 36), steel);
  edge.rotation.x = Math.PI / 2;
  edge.position.y = tableTopY;
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.0065 * H, 0.0065 * H, tableTopY - 0.02 * H, 14), steel);
  stem.position.y = (tableTopY - 0.02 * H) / 2 + 0.012 * H;
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.055 * H, 0.058 * H, 0.008 * H, 32), steel);
  base.position.y = 0.004 * H;
  const mugMat = deskMat(0xe9e2d6, { roughness: 0.45 });
  const mugY = tableTopY + 0.006 * H; // bottom of the mug sits on the table top
  const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.03 * H, 0.026 * H, 0.058 * H, 20), mugMat);
  mug.position.y = mugY + 0.029 * H;
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.022 * H, 0.0055 * H, 8, 16, Math.PI * 1.25), mugMat);
  handle.position.set(0.032 * H, mugY + 0.03 * H, 0);
  handle.rotation.z = -0.5;
  const coffee = new THREE.Mesh(new THREE.CircleGeometry(0.026 * H, 20), new THREE.MeshBasicMaterial({ color: 0x4a2c1a }));
  coffee.rotation.x = -Math.PI / 2;
  coffee.position.y = mugY + 0.0585 * H;
  root.add(top, edge, stem, base, mug, handle, coffee);
  root.userData.mugTop = new THREE.Vector3(0, mugY + 0.062 * H, 0);
  return root;
}

// Potted plant: its group is scaled by plantScale (grows slowly over weeks).
function buildPlant(H) {
  const root = new THREE.Group();
  const potMat = deskMat(0xc77b5a);
  const soilMat = deskMat(0x4a3628);
  const leafMat = deskMat(0x5fa86b, { roughness: 0.65 });
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.052 * H, 0.036 * H, 0.07 * H, 20), potMat);
  pot.position.y = 0.035 * H;
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.056 * H, 0.056 * H, 0.012 * H, 20), potMat);
  rim.position.y = 0.07 * H;
  const soil = new THREE.Mesh(new THREE.CylinderGeometry(0.048 * H, 0.048 * H, 0.008 * H, 20), soilMat);
  soil.position.y = 0.074 * H;
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.008 * H, 0.011 * H, 0.16 * H, 10), leafMat);
  stem.position.y = 0.15 * H;
  root.add(pot, rim, soil, stem);
  const leaves = [[0, 0.20, 0.045, 0.4], [0.035, 0.17, 0.04, 0.9], [-0.035, 0.18, 0.04, -0.85], [0.015, 0.24, 0.038, 0.2], [-0.015, 0.13, 0.036, -0.45]];
  for (let i = 0; i < leaves.length; i++) {
    const [lx, ly, lr, rot] = leaves[i];
    const leaf = new THREE.Mesh(_leafGeo, leafMat);
    leaf.scale.set(lr * H, lr * H * 0.42, lr * H * 0.16);
    leaf.position.set(lx * H, ly * H, 0.012 * H * (i % 2 ? 1 : -1));
    leaf.rotation.z = rot;
    root.add(leaf);
  }
  return root;
}

// Little standing polaroid (a keepsake from your story).
function buildFrame(H) {
  const root = new THREE.Group();
  const white = deskMat(0xf4f1ea, { roughness: 0.6 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.085 * H, 0.10 * H, 0.008 * H), white);
  body.position.y = 0.056 * H;
  body.rotation.x = -0.10;
  const pic = new THREE.Mesh(new THREE.PlaneGeometry(0.064 * H, 0.074 * H), new THREE.MeshBasicMaterial({ color: 0xa9c4e6 }));
  pic.position.set(0, 0.06 * H, 0.0055 * H);
  pic.rotation.x = -0.10;
  const sun = new THREE.Mesh(new THREE.CircleGeometry(0.012 * H, 16), new THREE.MeshBasicMaterial({ color: 0xffe6a8 }));
  sun.position.set(0.014 * H, 0.077 * H, 0.0064 * H);
  sun.rotation.x = -0.10;
  const hill = new THREE.Mesh(new THREE.PlaneGeometry(0.064 * H, 0.022 * H), new THREE.MeshBasicMaterial({ color: 0x7fae8a }));
  hill.position.set(0, 0.033 * H, 0.0062 * H);
  hill.rotation.x = -0.10;
  const stand = new THREE.Mesh(new THREE.BoxGeometry(0.03 * H, 0.03 * H, 0.03 * H), white);
  stand.position.set(0, 0.012 * H, -0.012 * H);
  stand.rotation.x = 0.5;
  root.add(body, pic, sun, hill, stand);
  return root;
}

function buildBooks(H) {
  const root = new THREE.Group();
  const colors = [0x9a5b5b, 0x5b7a9a, 0x7d8f5a];
  let y = 0;
  for (let i = 0; i < colors.length; i++) {
    const t = 0.022 * H + (i === 0 ? 0.004 * H : 0);
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.15 * H - i * 0.012 * H, t, 0.10 * H), deskMat(colors[i], { roughness: 0.8 }));
    b.position.set((i - 1) * 0.006 * H, y + t / 2, 0);
    b.rotation.y = (i - 1) * 0.16;
    root.add(b);
    y += t;
  }
  return root;
}

function buildShell(H) {
  const root = new THREE.Group();
  const mat = deskMat(0xf1d9c0, { roughness: 0.55, side: THREE.DoubleSide });
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.036 * H, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), mat);
  body.scale.set(1.0, 0.75, 1.15);
  const swirl = new THREE.Mesh(new THREE.TorusGeometry(0.014 * H, 0.003 * H, 6, 16), deskMat(0xd9b89a));
  swirl.rotation.x = Math.PI / 2;
  swirl.position.y = 0.005 * H;
  root.add(body, swirl);
  return root;
}

function applyDeskLighting() {
  const p = desk.props && desk.props.lamp;
  if (!p) return;
  const h = p.lampHandles || (p.root && p.root.userData && p.root.userData.lampHandles);
  if (!h) return;
  h.light.intensity = 0.22 + lightScale * 0.32;
  h.bulbMat.color.setHex(lightScale < 0.75 ? 0xffdf9e : 0xfff3d6);
  h.haloMat.opacity = 0.07 + lightScale * 0.10;
  h.shadeMat.emissiveIntensity = 0.7 + lightScale * 0.6;
}

function clearSteam() {
  for (const s of desk.steam) {
    desk.group.remove(s.mesh);
    try { s.mat.dispose(); } catch (e) {}
  }
  desk.steam = [];
}

function rebuildDeskProps() {
  const H = desk.frameHeight;
  if (!H) return;
  const cx = desk.centerX;
  const fy = desk.floorY;
  for (const id of DESK_PROP_IDS) {
    const p = desk.props[id];
    if (p && p.root) { desk.group.remove(p.root); disposeObject3D(p.root); }
    delete desk.props[id];
  }
  clearSteam();
  const want = new Set(Array.isArray(desk.config.props) ? desk.config.props : []);
  // Anchor positions as fractions of her height (kept inside the camera frame).
  const place = {
    lamp: [0.31, -0.12], mug: [0.25, 0.05], plant: [-0.31, -0.12],
    // Polaroid and book stack get a little more breathing room (beta-test note).
    frame: [-0.295, 0.045], books: [-0.155, 0.17], shell: [0.155, 0.16],
  };
  for (const id of DESK_PROP_IDS) {
    if (!want.has(id)) continue;
    let root = null;
    if (id === 'lamp') root = buildLamp(H);
    else if (id === 'mug') root = buildMug(H);
    else if (id === 'plant') { root = buildPlant(H); root.scale.setScalar(Number(desk.config.plantScale) || 1); }
    else if (id === 'frame') root = buildFrame(H);
    else if (id === 'books') root = buildBooks(H);
    else if (id === 'shell') root = buildShell(H);
    if (!root) continue;
    const [px, pz] = place[id] || [0, 0];
    root.position.set(cx + px * H, fy, pz * H);
    if (id === 'frame') root.rotation.y = 0.28;
    if (id === 'books') root.rotation.y = -0.2;
    desk.group.add(root);
    desk.props[id] = { root, ...(root.userData || {}) };
  }
  applyDeskLighting();
}

function spawnSteam() {
  const mug = desk.props.mug;
  if (!mug || !mug.root || !mug.root.userData.mugTop) return;
  const H = desk.frameHeight;
  if (!H) return;
  const top = mug.root.position.clone().add(mug.root.userData.mugTop);
  for (let i = 0; i < 6; i++) {
    if (desk.steam.length >= 18) break;
    const mat = new THREE.MeshBasicMaterial({ color: 0xf2f6ff, transparent: true, opacity: 0, depthWrite: false });
    const mesh = new THREE.Mesh(_steamGeo, mat);
    const size = (0.012 + Math.random() * 0.008) * H;
    mesh.scale.setScalar(size);
    mesh.position.copy(top);
    desk.group.add(mesh);
    desk.steam.push({
      mesh, mat, size,
      baseX: top.x + (Math.random() - 0.5) * 0.02 * H,
      baseY: top.y,
      age: -i * 0.2,
      life: 1.5 + Math.random() * 0.5,
      drift: (Math.random() - 0.5) * 0.05 * H,
    });
  }
}

function animateSteam(dt) {
  if (!desk.steam.length) return;
  const H = desk.frameHeight || 1.5;
  for (let i = desk.steam.length - 1; i >= 0; i--) {
    const p = desk.steam[i];
    p.age += dt;
    if (p.age < 0) { p.mat.opacity = 0; continue; }
    const k = p.age / p.life;
    if (k >= 1) {
      desk.group.remove(p.mesh);
      try { p.mat.dispose(); } catch (e) {}
      desk.steam.splice(i, 1);
      continue;
    }
    p.mat.opacity = Math.sin(Math.min(1, k * 2.5) * Math.PI * 0.5) * (1 - k) * 0.42;
    p.mesh.position.x = p.baseX + p.drift * k + Math.sin(p.age * 3 + i) * 0.006 * H;
    p.mesh.position.y = p.baseY + k * 0.16 * H;
    p.mesh.scale.setScalar(p.size * (1 + k * 1.6));
  }
}

function loadDeskPet(name) {
  const pet = desk.pets[name];
  if (!pet || pet.loaded || pet.loading) return;
  const url = name === 'mochi' ? '/assets/avatars/MochiPet.vrm' : '/assets/avatars/LumiPet.vrm';
  pet.loading = true;
  loader.load(url, (gltf) => {
    try {
      const pv = gltf.userData.vrm;
      if (!pv) { pet.loading = false; return; }
      try { VRMUtils.removeUnnecessaryVertices(gltf.scene); } catch (e) {}
      try { if (!pv.meta || pv.meta.metaVersion !== '1') VRMUtils.rotateVRM0(pv); } catch (e) {}
      pv.scene.traverse((o) => { if (o.isMesh || o.isSkinnedMesh) o.frustumCulled = false; });
      const box = new THREE.Box3().setFromObject(pv.scene);
      const size = box.getSize(new THREE.Vector3());
      const holder = new THREE.Group();
      holder.add(pv.scene);
      holder.userData.deskKind = 'pet-' + name;
      holder.visible = false;
      desk.group.add(holder);
      pet.vrm = pv;
      pet.holder = holder;
      pet.rawHeight = Math.max(0.01, size.y);
      pet.rawMinY = box.min.y;
      pet.loaded = true;
      pet.loading = false;
      pet.patT = 0;
      pet.holder.visible = !!(desk.config.pets && desk.config.pets[name]);
      placeDeskPet(name);
      log('desk pet loaded: ' + name + ' (h=' + pet.rawHeight.toFixed(2) + ')');
    } catch (e) {
      pet.loading = false;
      log('desk pet failed: ' + name + ' - ' + (e && e.message));
    }
  }, undefined, (err) => {
    pet.loading = false;
    log('desk pet load error: ' + name + ' - ' + ((err && err.message) || err));
  });
}

function placeDeskPet(name) {
  const pet = desk.pets[name];
  if (!pet || !pet.loaded || !pet.holder) return;
  const H = desk.frameHeight || 1.5;
  const cx = desk.centerX || 0;
  const fy = desk.floorY || 0;
  const s = ((name === 'mochi' ? 0.17 : 0.13) * H) / Math.max(0.001, pet.rawHeight);
  pet.holder.scale.setScalar(s);
  if (name === 'mochi') {
    pet.groundY = fy - pet.rawMinY * s;
    pet.holder.position.set(cx + 0.17 * H, pet.groundY, 0.11 * H);
    pet.holder.rotation.set(0, -0.35, 0);
  } else {
    pet.baseX = cx - 0.21 * H;
    pet.baseBottomY = fy + 0.78 * H;
    pet.baseZ = 0.02 * H;
    pet.groundY = pet.baseBottomY - pet.rawMinY * s;
    pet.holder.position.set(pet.baseX, pet.groundY, pet.baseZ);
  }
}

function syncDeskPets() {
  for (const name of ['mochi', 'lumi']) {
    const pet = desk.pets[name];
    const on = !!(desk.config.pets && desk.config.pets[name]);
    if (on) {
      if (pet.loaded) {
        if (pet.holder) pet.holder.visible = true;
        placeDeskPet(name);
      } else {
        loadDeskPet(name);
      }
    } else if (pet.holder) {
      pet.holder.visible = false;
    }
  }
}

function syncDesk() {
  if (!desk.frameHeight || !ready) return;
  rebuildDeskProps();
  syncDeskPets();
}

function animateDesk(dt, t) {
  const H = desk.frameHeight || 1.5;
  const plant = desk.props.plant;
  if (plant && plant.root) plant.root.rotation.z = Math.sin(t * 0.9) * 0.018;
  animateSteam(dt);
  const now = performance.now();
  for (const name of ['mochi', 'lumi']) {
    const pet = desk.pets[name];
    if (!pet || !pet.loaded || !pet.holder || !pet.holder.visible) continue;
    try { pet.vrm.update(dt); } catch (e) {}
    let hop = 0;
    if (pet.patT) {
      const tau = (now - pet.patT) / 1000;
      if (tau > 0.9) pet.patT = 0;
      else hop = Math.abs(Math.sin(tau * Math.PI * 2.5)) * Math.exp(-2.2 * tau);
    }
    if (name === 'mochi') {
      const talkBob = speaking ? Math.abs(Math.sin(t * 6)) * 0.004 * H : 0;
      pet.holder.position.y = pet.groundY + hop * 0.07 * H + talkBob;
      pet.holder.rotation.z = hop * Math.sin(t * 14) * 0.15;
      pet.holder.rotation.y = -0.35 + Math.sin(t * 0.5) * 0.1;
    } else {
      pet.holder.position.x = pet.baseX + Math.sin(t * 0.45) * 0.045 * H;
      pet.holder.position.y = pet.groundY + Math.sin(t * 1.15) * 0.035 * H + hop * 0.08 * H;
      pet.holder.position.z = pet.baseZ + Math.cos(t * 0.35) * 0.02 * H;
      pet.holder.rotation.y = Math.sin(t * 0.32) * 0.4;
      pet.holder.rotation.z = Math.sin(t * 0.9) * 0.07 + hop * 0.2;
    }
  }
}

// Which desk prop or pet is under the pointer (null when none)?
function pickDeskObject(clientX, clientY) {
  if (!desk.group || !desk.group.children.length) return null;
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  _deskNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  _deskNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  _deskRay.setFromCamera(_deskNdc, camera);
  const hits = _deskRay.intersectObjects(desk.group.children, true);
  for (const hit of hits) {
    let obj = hit.object;
    while (obj && obj !== desk.group) {
      if (obj.userData && obj.userData.deskKind) return obj.userData.deskKind;
      obj = obj.parent;
    }
  }
  return null;
}

function handleDeskPick(kind) {
  if (kind === 'lamp') {
    // Click the desk lamp -> cycle the Lighting presets (main owns & persists it).
    if (desktop && desktop.deskAction) desktop.deskAction('lamp-cycle');
    else {
      const presets = [0.55, 0.8, 1.0, 1.2, 1.3];
      let next = presets[0];
      for (const v of presets) { if (v > lightScale + 0.01) { next = v; break; } }
      lightScale = next;
      applyLightScale();
    }
    log('desk lamp clicked');
    return true;
  }
  if (kind && kind.startsWith('pet-')) {
    const name = kind.slice(4);
    const pet = desk.pets[name];
    if (pet && pet.loaded) {
      pet.patT = performance.now();
      log('pet pat: ' + name);
    }
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Animation loop
// ---------------------------------------------------------------------------
function startLoop() {
  if (running) return;
  running = true;
  lastFrame = performance.now();
  requestAnimationFrame(frame);
}

function stopLoop() {
  running = false;
}

function frame(now) {
  if (!running) return;
  requestAnimationFrame(frame);

  const rawDt = Math.min(0.25, Math.max(0.001, (now - lastFrame) / 1000));
  lastFrame = now;
  fpsClock += rawDt;
  const dt = Math.min(0.05, rawDt);

  applyPoseFrame(dt);

  elapsed += dt;
  animateBody(elapsed);
  animateAmbient(dt, elapsed);
  animateBlink(dt);
  animateMood(dt);
  animateMouth(dt);
  if (vrm) vrm.update(dt);
  animateDesk(dt, elapsed);
  applyOrbit(dt);

  renderer.render(scene, camera);
  updateHandScreens();
  updateHeadScreen();

  frames++;
  if (fpsClock >= 5) {
    log('fps ' + (frames / fpsClock).toFixed(1) + ' · tris ' + renderer.info.render.triangles);
    frames = 0;
    fpsClock = 0;
  }

  // Hit-testing happens right after rendering so the alpha buffer is valid.
  updatePointerInteractivity();
}

const _euler = new THREE.Euler();
const _euler2 = new THREE.Euler();
const _euler3 = new THREE.Euler();
const _quat = new THREE.Quaternion();
const _quat2 = new THREE.Quaternion();
const _quat3 = new THREE.Quaternion();
const _headRotQ = new THREE.Quaternion();

// Quaternion for the head turn (yaw about up, pitch about left-right),
// using the rig's avatar-space axes when available.
function headRotationQuat() {
  if (poseRig && poseRig.axisY && poseRig.axisX) {
    const qYaw = new THREE.Quaternion().setFromAxisAngle(poseRig.axisY, headYaw);
    const qPitch = new THREE.Quaternion().setFromAxisAngle(poseRig.axisX, headPitch);
    return qYaw.multiply(qPitch);
  }
  return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), headYaw)
    .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), headPitch));
}

function animateBody(t) {
  applyPose();
  if (!headNode || !baseHead) return;
  const out = poseRig ? poseRig.out : null;
  const talk = speaking ? 1 : 0.35;
  // Head-pat reaction: a soft nuzzle-into-the-hand wobble that settles in
  // ~1.4 s (attack envelope so there is no snap at the first frame).
  let patPitch = 0;
  let patRoll = 0;
  if (patReact) {
    const tau = (performance.now() - patReact.t0) / 1000;
    if (tau > 1.6) patReact = null;
    else {
      const attack = 1 - Math.exp(-tau * 14);
      const damp = Math.exp(-2.8 * tau);
      patRoll = 0.16 * attack * damp * Math.sin(tau * 9.0);
      patPitch = 0.08 * attack * damp * Math.sin(tau * 6.5 + 0.6);
    }
  }
  // Idle glance: a slow out-and-back head turn every ~25-70 s, so she reads as
  // present in the room even when nothing is happening. Skipped while she is
  // talking or you are tilting her head (so it never fights you or her speech).
  let glanceYaw = 0;
  let glancePitch = 0;
  if (ready && !speaking && orbitDragKind !== 'head') {
    const nowMs = performance.now();
    if (glanceStart) {
      const tau = (nowMs - glanceStart) / glanceDur;
      if (tau >= 1) {
        glanceStart = 0;
        glanceAt = nowMs + 25000 + Math.random() * 45000;
      } else {
        const sweep = Math.sin(Math.PI * tau); // 0 -> 1 -> 0, out and back
        glanceYaw = glanceDir * 0.20 * sweep;
        glancePitch = -0.04 * sweep;
      }
    } else if (!glanceAt) {
      glanceAt = nowMs + 10000 + Math.random() * 30000; // first glance: 10-40 s in
    } else if (nowMs >= glanceAt) {
      glanceStart = nowMs;
      glanceDur = 2500 + Math.random() * 1500;
      glanceDir = Math.random() < 0.5 ? -1 : 1;
    }
  }
  const e = _euler.set(
    0.018 * Math.sin(t * 1.15) + talk * 0.020 * Math.sin(t * 7.2) + patPitch + glancePitch,
    0.030 * Math.sin(t * 0.55) + talk * 0.010 * Math.sin(t * 1.7) + glanceYaw,
    0.012 * Math.sin(t * 0.85) + patRoll,
  );
  const headBase = (out && out.head) || baseHead;
  headNode.quaternion.copy(headBase).multiply(_quat.setFromEuler(e)).multiply(headRotationQuat());
  const breath = Math.sin(t * 1.15);
  if (chestNode && baseChest) {
    const ce = _euler2.set(0.006 * breath, 0, 0.008 * Math.sin(t * 0.7));
    const chestBase = (out && out.chest) || baseChest;
    chestNode.quaternion.copy(chestBase).multiply(_quat2.setFromEuler(ce));
  }
  if (leftArmNode && baseLeftArm) {
    const la = _euler3.set(0.014 * Math.sin(t * 0.85), 0, -0.018 * breath);
    const armBase = (out && out.leftUpperArm) || baseLeftArm;
    leftArmNode.quaternion.copy(armBase).multiply(_quat3.setFromEuler(la));
  }
  if (rightArmNode && baseRightArm) {
    const ra = _euler3.set(0.014 * Math.sin(t * 0.85 + 0.4), 0, 0.018 * breath);
    const armBase = (out && out.rightUpperArm) || baseRightArm;
    rightArmNode.quaternion.copy(armBase).multiply(_quat3.setFromEuler(ra));
  }
}

function animateBlink(dt) {
  if (!exprNames.blink || !vrm || !vrm.expressionManager) return;
  blinkClock += dt;
  let w = 0;
  const span = 0.13;
  if (blinkClock >= blinkAt) {
    const p = (blinkClock - blinkAt) / span;
    if (p >= 1) {
      blinkClock = 0;
      blinkAt = 2.4 + Math.random() * 4.0;
    } else {
      w = Math.sin(Math.PI * p);
    }
  }
  // A yawn squeezes her eyes shut (lounging cat stretch).
  if (ambient.lounge.yawnEyes > 0.001) w = Math.max(w, Math.min(1, ambient.lounge.yawnEyes));
  vrm.expressionManager.setValue(exprNames.blink, w);
}

function animateMood(dt) {
  if (!vrm || !vrm.expressionManager) return;
  const k = 1 - Math.exp(-dt * 6);
  for (const m of MOODS) {
    moodWeights[m] += (moodTargets[m] - moodWeights[m]) * k;
    const name = moodExprNames[m];
    if (name) vrm.expressionManager.setValue(name, moodWeights[m]);
  }
}

function animateMouth(dt) {
  if (!vrm || !vrm.expressionManager) return;
  if (speaking) {
    mouthClock -= dt;
    if (mouthClock <= 0) {
      if (Math.random() < 0.14) {
        for (const v of VISEMES) targets[v] = 0;
        mouthClock = 0.045 + Math.random() * 0.035;
      } else {
        hotViseme = VISEMES[visemePick()];
        hotAmp = 0.45 + Math.random() * 0.45;
        for (const v of VISEMES) targets[v] = v === hotViseme ? hotAmp : 0;
        mouthClock = 0.09 + Math.random() * 0.08;
      }
    }
    syllablePhase += dt * 9.0;
  } else {
    for (const v of VISEMES) targets[v] = 0;
  }
  const k = 1 - Math.exp(-dt * 22);
  for (const v of VISEMES) {
    weights[v] += (targets[v] - weights[v]) * k;
    const name = exprNames[v];
    if (name) {
      const wobble = speaking && v === hotViseme ? 0.88 + 0.12 * Math.sin(syllablePhase) : 1;
      vrm.expressionManager.setValue(name, Math.min(1, weights[v] * wobble));
    }
  }
  // Exaggerated yawn during the lounging cat stretch: wide open mouth.
  const yawn = speaking ? 0 : Math.min(1, ambient.lounge.yawnOpen);
  if (yawn > 0.001) {
    const hasAa = !!exprNames.aa;
    for (const v of VISEMES) {
      const name = exprNames[v];
      if (!name) continue;
      let val = weights[v];
      if (v === 'aa') val = Math.max(val, yawn * 0.95);
      else if (v === 'oh') val = Math.max(val, yawn * (hasAa ? 0.34 : 0.95));
      else if (v === 'ou' && !hasAa && !exprNames.oh) val = Math.max(val, yawn * 0.9);
      else if (v === 'ou') val = Math.max(val, yawn * 0.12);
      vrm.expressionManager.setValue(name, Math.min(1, val));
    }
  }
}

function visemePick() {
  const r = Math.random();
  if (r < 0.38) return 0;
  if (r < 0.58) return 4;
  if (r < 0.74) return 1;
  if (r < 0.88) return 2;
  return 3;
}

// ---------------------------------------------------------------------------
// Poses: stand / sit / seiza / lounge / think
//   Each pose is solved once from the VRM's normalized humanoid rig into local
//   bone quaternions (rig space) + a hips offset. Switching poses cross-fades
//   the quaternions and hips offset; the camera framing can also be overridden
//   per pose so kneeling/lying poses still read well inside the window.
// ---------------------------------------------------------------------------
const POSE_PARENT = {
  hips: null,
  spine: 'hips', chest: 'spine', upperChest: 'chest', neck: 'upperChest', head: 'neck',
  leftShoulder: 'upperChest', rightShoulder: 'upperChest',
  leftUpperArm: 'leftShoulder', leftLowerArm: 'leftUpperArm', leftHand: 'leftLowerArm',
  rightUpperArm: 'rightShoulder', rightLowerArm: 'rightUpperArm', rightHand: 'rightLowerArm',
  leftUpperLeg: 'hips', leftLowerLeg: 'leftUpperLeg', leftFoot: 'leftLowerLeg', leftToes: 'leftFoot',
  rightUpperLeg: 'hips', rightLowerLeg: 'rightUpperLeg', rightFoot: 'rightLowerLeg', rightToes: 'rightFoot',
};
const POSE_BONE_NAMES = [
  'hips', 'spine', 'chest', 'upperChest', 'neck', 'head',
  'leftShoulder', 'leftUpperArm', 'leftLowerArm', 'leftHand',
  'rightShoulder', 'rightUpperArm', 'rightLowerArm', 'rightHand',
  'leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'leftToes',
  'rightUpperLeg', 'rightLowerLeg', 'rightFoot', 'rightToes',
];
// Finger bones are blended like any other bone but are not part of the IK
// skeleton above; poses curl them for soft fists / relaxed hands.
const POSE_FINGER_NAMES = [];
for (const side of ['left', 'right']) {
  for (const finger of ['Index', 'Middle', 'Ring', 'Little']) {
    for (const part of ['Proximal', 'Intermediate', 'Distal']) POSE_FINGER_NAMES.push(side + finger + part);
  }
  for (const part of ['ThumbMetacarpal', 'ThumbProximal', 'ThumbDistal']) POSE_FINGER_NAMES.push(side + part);
}
const POSE_ALIASES = {
  stand: 'stand', standing: 'stand', idle: 'stand',
  sit: 'sit', sitting: 'sit', seated: 'sit', chair: 'sit', chairsit: 'sit',
  seiza: 'seiza', kneel: 'seiza', kneeling: 'seiza', kneelsit: 'seiza', floorsit: 'seiza', floor: 'seiza',
  lounge: 'lounge', lounging: 'lounge', lie: 'lounge', lying: 'lounge', prone: 'lounge',
  prop: 'lounge', propped: 'lounge', lieonstomach: 'lounge', lieonfront: 'lounge',
  think: 'think', thinking: 'think',
  casuallean: 'casuallean', lean: 'casuallean', casual: 'casuallean', contrapposto: 'casuallean', hip: 'casuallean',
  handsbehindback: 'handsbehindback', behindback: 'handsbehindback', handsbehind: 'handsbehindback',
  huggingknees: 'huggingknees', hugknees: 'huggingknees', knees: 'huggingknees', hug: 'huggingknees',
  journaling: 'journaling', journal: 'journaling', writing: 'journaling', write: 'journaling', diary: 'journaling',
};

function canonicalPose(name) {
  const key = String(name || 'stand').toLowerCase().trim().replace(/[\s_-]+/g, '');
  return POSE_ALIASES[key] || 'stand';
}

function qFromTo(from, to) {
  return new THREE.Quaternion().setFromUnitVectors(from, to);
}

function quatAxis(axis, angle) {
  return new THREE.Quaternion().setFromAxisAngle(axis, angle);
}

// Local rotation written in avatar-space axes: pitch leans forward (+),
// yaw turns toward her left (+), roll tilts her toward her right (+).
function avatarEulerQuat(rig, pitch, yaw, roll) {
  const qy = quatAxis(rig.av(0, 1, 0), yaw || 0);
  const qp = quatAxis(rig.av(1, 0, 0), pitch || 0);
  const qr = quatAxis(rig.av(0, 0, 1), roll || 0);
  return qy.multiply(qp).multiply(qr);
}

function setPoseEuler(st, rig, boneName, pitch, yaw, roll) {
  if (!rig.bones[boneName]) return;
  st.quats[boneName] = avatarEulerQuat(rig, pitch, yaw, roll);
}

function poseKinematics(rig, st) {
  const Q = {};
  const P = {};
  for (const name of POSE_BONE_NAMES) {
    if (!rig.bones[name]) continue;
    const parent = rig.parentOf(name);
    const q = st.quats[name] || rig.restQuat[name];
    const pq = parent ? Q[parent] : null;
    const pp = parent ? P[parent] : null;
    Q[name] = pq ? pq.clone().multiply(q) : q.clone();
    const p = rig.restPos[name].clone();
    if (name === 'hips') p.add(st.hipsOffset.clone().applyQuaternion(rig.invRigQ));
    if (pq && pp) p.applyQuaternion(pq).add(pp);
    P[name] = p;
  }
  return { Q, P };
}

// Set a bone so the segment bone -> child points along dirAvatar (avatar coords).
function poseAim(st, rig, boneName, childName, dirAvatar, kin) {
  if (!rig.bones[boneName] || !rig.bones[childName]) return;
  const k = kin || poseKinematics(rig, st);
  const parent = rig.parentOf(boneName);
  const Qp = parent ? k.Q[parent] : new THREE.Quaternion();
  const restDir = rig.restPos[childName].clone().normalize();
  const desired = rig.av(dirAvatar.x, dirAvatar.y, dirAvatar.z).normalize();
  desired.applyQuaternion(Qp.clone().invert());
  st.quats[boneName] = qFromTo(restDir, desired);
}

// Analytic two-bone IK for an arm. target is an avatar-space point, pole a
// direction hint for where the elbow should point. opts.handDir points the
// fingers; opts.handTwist rolls the hand about the finger axis.
function poseIkArm(st, rig, side, target, pole, opts = {}) {
  const upper = side + 'UpperArm';
  const lower = side + 'LowerArm';
  const hand = side + 'Hand';
  if (!rig.bones[upper] || !rig.bones[lower] || !rig.bones[hand]) return;
  const k = poseKinematics(rig, st);
  const parent = rig.parentOf(upper);
  const Qp = parent ? k.Q[parent] : new THREE.Quaternion();
  const S = k.P[upper].clone();
  const L1 = rig.restPos[lower].length();
  const L2 = rig.restPos[hand].length();
  const T = rig.av(target.x, target.y, target.z);
  const toT = T.clone().sub(S);
  const rawD = toT.length();
  if (rawD < 1e-5) return;
  const u = toT.clone().multiplyScalar(1 / rawD);
  const d = Math.max(Math.abs(L1 - L2) + 0.02, Math.min((L1 + L2) * 0.985, rawD));
  const cosA = Math.max(-1, Math.min(1, (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d)));
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  const poleRig = rig.av(pole.x, pole.y, pole.z);
  const b = poleRig.clone().sub(u.clone().multiplyScalar(poleRig.dot(u)));
  if (b.lengthSq() < 1e-8) {
    b.crossVectors(u, rig.av(0, 1, 0));
    if (b.lengthSq() < 1e-8) b.set(1, 0, 0);
  }
  b.normalize();
  const E = S.clone().addScaledVector(u, L1 * cosA).addScaledVector(b, L1 * sinA);
  const Tc = S.clone().addScaledVector(u, d);
  const upperDir = E.clone().sub(S).normalize();
  const lowerDir = Tc.clone().sub(E).normalize();

  const restUpper = rig.restPos[lower].clone().normalize();
  const restLower = rig.restPos[hand].clone().normalize();
  st.quats[upper] = qFromTo(restUpper, upperDir.clone().applyQuaternion(Qp.clone().invert()));
  const Qup = Qp.clone().multiply(st.quats[upper]);
  st.quats[lower] = qFromTo(restLower, lowerDir.clone().applyQuaternion(Qup.clone().invert()));
  const Qlow = Qup.clone().multiply(st.quats[lower]);

  if (opts.handDir) {
    const restFinger = rig.restFinger[side] || rig.restPos[hand].clone().normalize();
    const want = rig.av(opts.handDir.x, opts.handDir.y, opts.handDir.z).normalize();
    const q = qFromTo(restFinger, want.applyQuaternion(Qlow.clone().invert()));
    if (opts.handTwist) q.multiply(quatAxis(restFinger, opts.handTwist));
    st.quats[hand] = q;
  } else if (opts.handQuat) {
    st.quats[hand] = opts.handQuat.clone();
  } else {
    st.quats[hand] = rig.restQuat[hand].clone();
  }
  return { elbow: rig.toAvatar(E), wrist: rig.toAvatar(Tc), reached: rawD <= (L1 + L2) * 0.985 };
}

// Point the toes/feet (bone -> toes) along dirAvatar; ignored if no toe bone.
function poseFoot(st, rig, side, dirAvatar) {
  const foot = side + 'Foot';
  const toes = side + 'Toes';
  if (rig.bones[foot] && rig.bones[toes]) {
    poseAim(st, rig, foot, toes, dirAvatar);
  }
}

// Curl the four fingers (and optionally the thumb) toward the palm. curl ~0.5
// is a relaxed hand, ~1 is a soft fist. Left/right use mirrored curl axes.
function poseCurlFingers(st, rig, side, curl, thumbCurl = 0) {
  const sign = side === 'left' ? -1 : 1;
  const axis = rig.av(0, 0, sign);
  const set = (name, angle) => {
    const full = side + name;
    if (rig.bones[full]) st.quats[full] = quatAxis(axis, angle * curl);
  };
  for (const finger of ['Index', 'Middle', 'Ring', 'Little']) {
    set(finger + 'Proximal', 0.80);
    set(finger + 'Intermediate', 1.00);
    set(finger + 'Distal', 0.50);
  }
  if (thumbCurl) {
    // Thumb folds across the curled fingers (rotate about the palm-normal-ish axis).
    const taxis = rig.av(side === 'left' ? 1 : -1, 0, 0);
    for (const part of ['ThumbMetacarpal', 'ThumbProximal', 'ThumbDistal']) {
      const full = side + part;
      if (rig.bones[full]) st.quats[full] = quatAxis(taxis, 0.45 * thumbCurl);
    }
  }
}

function buildPose(rig, fn) {
  const st = { quats: {}, hipsOffset: new THREE.Vector3(), camera: null };
  for (const name of Object.keys(rig.bones)) st.quats[name] = rig.restQuat[name].clone();
  fn(st, rig);
  return st;
}

function setupPoses(avatar) {
  poseRig = null;
  if (!avatar || !avatar.humanoid) return;
  const humanoid = avatar.humanoid;
  const getNode = (name) => humanoid.getNormalizedBoneNode(name) || null;
  const rigRoot = humanoid.normalizedHumanBonesRoot;
  if (!rigRoot) return;

  // Rig-local <-> avatar-space basis (avatar space: +X her left, +Y up, +Z
  // forward, as seen by the camera). Use the scene's base yaw (which includes
  // the VRM0 180° flip) but not Orbit yaw, so turning her doesn't skew poses.
  const sceneNode = avatar.scene;
  const savedRotY = sceneNode.rotation.y;
  sceneNode.rotation.y = baseSceneYaw;
  sceneNode.updateMatrixWorld(true);
  const rigQ = new THREE.Quaternion();
  rigRoot.getWorldQuaternion(rigQ);
  sceneNode.rotation.y = savedRotY;
  sceneNode.updateMatrixWorld(true);
  const invRigQ = rigQ.clone().invert();

  const bones = {};
  const restPos = {};
  const restQuat = {};
  for (const name of POSE_BONE_NAMES) {
    const node = getNode(name);
    if (!node) continue;
    bones[name] = node;
    restPos[name] = node.position.clone();
    restQuat[name] = node.quaternion.clone();
  }
  for (const name of POSE_FINGER_NAMES) {
    const node = getNode(name);
    if (!node) continue;
    bones[name] = node;
    restPos[name] = node.position.clone();
    restQuat[name] = node.quaternion.clone();
  }
  // Fingers are used only to orient the hand (not blended as pose bones, so
  // the normalized-bone auto update leaves them at rest).
  const restFinger = {};
  for (const side of ['left', 'right']) {
    const node = getNode(side + 'MiddleProximal');
    restFinger[side] = node ? node.position.clone().normalize() : null;
  }
  if (!bones.hips) return;

  const parentOf = (name) => {
    let p = POSE_PARENT[name];
    while (p && !bones[p]) p = POSE_PARENT[p];
    return p || null;
  };

  const restGlobal = {};
  for (const name of POSE_BONE_NAMES) {
    if (!bones[name]) continue;
    const p = parentOf(name);
    restGlobal[name] = restPos[name].clone();
    if (p) restGlobal[name].add(restGlobal[p]);
  }

  const rig = {
    bones, restPos, restQuat, restGlobal, rigQ, invRigQ, parentOf, restFinger,
    out: {},
    poses: {},
    bodyScale: 1,
  };
  rig.av = (x, y, z) => new THREE.Vector3(x, y, z).applyQuaternion(invRigQ);
  rig.toAvatar = (v) => v.clone().applyQuaternion(rigQ);
  // Avatar-space axes for the head turn rotation.
  rig.axisY = rig.av(0, 1, 0);
  rig.axisX = rig.av(1, 0, 0);
  rig.axisZ = rig.av(0, 0, 1);

  // Body scale from hip-joint height (matches the old sitting rig).
  {
    let hipJointY = 0.85;
    if (restGlobal.leftUpperLeg) {
      const y = rig.toAvatar(restGlobal.leftUpperLeg).y;
      if (y > 0.1) hipJointY = y;
    }
    rig.bodyScale = Math.max(0.55, Math.min(1.6, hipJointY / 0.85));
  }

  rig.poses.stand = buildPose(rig, () => {});
  rig.poses.sit = buildPose(rig, (st) => poseChairSit(st, rig));
  rig.poses.seiza = buildPose(rig, (st) => poseSeiza(st, rig));
  rig.poses.lounge = buildPose(rig, (st) => poseLounge(st, rig));
  rig.poses.think = buildPose(rig, (st) => poseThink(st, rig));
  // New poses (playtest batch). Each is built defensively: if one ever throws
  // (a bad vector on an unusual rig), it falls back to her rest pose instead of
  // taking down the whole rig, and gets logged so it can be tuned.
  const addPose = (name, fn) => {
    try {
      rig.poses[name] = buildPose(rig, fn);
    } catch (e) {
      rig.poses[name] = buildPose(rig, () => {});
      log('pose "' + name + '" build failed, using rest: ' + ((e && e.message) || e));
    }
  };
  addPose('casuallean', (st) => poseCasualLean(st, rig));
  addPose('handsbehindback', (st) => poseHandsBehindBack(st, rig));
  addPose('huggingknees', (st) => poseHugKnees(st, rig));
  addPose('journaling', (st) => poseJournaling(st, rig));

  // Camera framing for low / lying poses: zoom and lower the view so the
  // pose fills the window with the floor near the bottom edge.
  {
    const halfFov = THREE.MathUtils.degToRad(camera.fov) / 2;
    const tanHalf = Math.tan(halfFov);
    const standHeight = (frameDist * 2 * tanHalf) / FRAME_PAD;
    const headRest = rig.toAvatar(restGlobal.head).y;
    const headTopOffset = Math.max(0.15, standHeight - headRest);
    const setCam = (name, topY, fill, margin) => {
      const visible = topY / fill;
      rig.poses[name].camera = {
        x: frameTarget.x,
        z: 0,
        dist: visible / (2 * tanHalf),
        y: visible * (0.5 - margin),
      };
    };
    const poseTop = (name) => {
      const k = poseKinematics(rig, rig.poses[name]);
      return rig.toAvatar(k.P.head).y + headTopOffset;
    };
    setCam('seiza', poseTop('seiza'), 0.70, 0.025);
    // The new floor-sitting poses get the same low framing as seiza (poseTop
    // auto-fits to each posed head height). Standing poses use the default cam.
    setCam('huggingknees', poseTop('huggingknees'), 0.70, 0.025);
    setCam('journaling', poseTop('journaling'), 0.70, 0.025);
    // Fit the lying pose's camera to its posed skeleton: she stretches toward
    // the camera (elbows, hands) and back (legs), so a plain height-based frame
    // crops her on some rigs. Project all posed joints and solve for the
    // closest camera (and center) that keeps them inside the window.
    {
      const k = poseKinematics(rig, rig.poses.lounge);
      const pts = [];
      for (const n of POSE_BONE_NAMES) {
        if (!k.P[n]) continue;
        const p = rig.toAvatar(k.P[n]);
        pts.push(p);
        // A little body/clothing volume around each joint.
        pts.push(p.clone().add(new THREE.Vector3(0.035, -0.025, 0)));
        pts.push(p.clone().add(new THREE.Vector3(-0.035, -0.025, 0)));
      }
      if (k.P.head) {
        const hp = rig.toAvatar(k.P.head);
        const hq = k.Q.head
          ? rig.rigQ.clone().multiply(k.Q.head).multiply(rig.invRigQ)
          : new THREE.Quaternion();
        const up = new THREE.Vector3(0, 1, 0).applyQuaternion(hq);
        const side = new THREE.Vector3(1, 0, 0).applyQuaternion(hq);
        // Hair/crown above the head joint plus hair volume at the sides.
        pts.push(hp.clone().addScaledVector(up, headTopOffset * 0.96).add(new THREE.Vector3(0, 0.02, 0)));
        pts.push(hp.clone().addScaledVector(side, 0.115 * rig.bodyScale).addScaledVector(up, 0.08 * rig.bodyScale));
        pts.push(hp.clone().addScaledVector(side, -0.115 * rig.bodyScale).addScaledVector(up, 0.08 * rig.bodyScale));
      }
      const aspect = camera.aspect || 0.75;
      const ky = 0.88 * tanHalf;
      const kx = 0.84 * tanHalf * aspect;
      let maxYp = -Infinity, minYm = Infinity, maxXp = -Infinity, minXm = Infinity, maxZ = -Infinity;
      for (const p of pts) {
        maxYp = Math.max(maxYp, p.y + ky * p.z);
        minYm = Math.min(minYm, p.y - ky * p.z);
        maxXp = Math.max(maxXp, p.x + kx * p.z);
        minXm = Math.min(minXm, p.x - kx * p.z);
        maxZ = Math.max(maxZ, p.z);
      }
      const dY = (maxYp - minYm) / (2 * ky);
      // Clothing (dresses, sleeves, hair) extends beyond the joints sideways,
      // so give the horizontal fit some extra room.
      const dX = 1.3 * (maxXp - minXm) / (2 * kx);
      const dist = Math.max(dY, dX, maxZ + 0.3) * 1.04;
      // Center within the feasible interval (symmetric when dist >= dY/dX).
      const cyLow = maxYp - ky * dist;
      const cyHigh = minYm + ky * dist;
      const cxLow = maxXp - kx * dist;
      const cxHigh = minXm + kx * dist;
      rig.poses.lounge.camera = {
        x: (cxLow + cxHigh) / 2,
        y: (cyLow + cyHigh) / 2,
        z: 0,
        dist,
      };
    }
  }

  rig.ambient = buildAmbientPoses(rig);
  poseRig = rig;
  resetAmbient();

  // Log rest measurements (helps tune poses for the loaded VRM).
  try {
    const fmt = (name) => {
      if (!restGlobal[name]) return name + '=?';
      const p = rig.toAvatar(restGlobal[name]);
      return name + '=(' + p.x.toFixed(3) + ',' + p.y.toFixed(3) + ',' + p.z.toFixed(3) + ')';
    };
    const parts = ['hips', 'spine', 'chest', 'upperChest', 'neck', 'head',
      'leftShoulder', 'leftUpperArm', 'leftLowerArm', 'leftHand', 'leftMiddleProximal',
      'leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'leftToes'].map(fmt);
    log('pose rig scale=' + rig.bodyScale.toFixed(3) + ' : ' + parts.join(' '));
    log('pose arm lengths L/R upper=' + restPos.leftLowerArm.length().toFixed(3) + '/' + restPos.rightLowerArm.length().toFixed(3)
      + ' lower=' + restPos.leftHand.length().toFixed(3) + '/' + restPos.rightHand.length().toFixed(3)
      + ' leg thigh=' + restPos.leftLowerLeg.length().toFixed(3) + ' shin=' + restPos.leftFoot.length().toFixed(3));
    for (const name of POSE_NAMES) {
      if (name === 'stand') continue;
      const k = poseKinematics(rig, rig.poses[name]);
      const a = (n) => {
        if (!k.P[n]) return n + '=?';
        const p = rig.toAvatar(k.P[n]);
        return n + '=(' + p.x.toFixed(2) + ',' + p.y.toFixed(2) + ',' + p.z.toFixed(2) + ')';
      };
      log('pose ' + name + ': ' + ['head', 'leftUpperArm', 'leftLowerArm', 'leftHand', 'rightUpperArm', 'rightLowerArm', 'rightHand', 'leftLowerLeg', 'leftFoot', 'rightLowerLeg', 'rightFoot'].map(a).join(' '));
    }
  } catch (e) { log('pose log failed: ' + e.message); }
}

function applyPose() {
  const rig = poseRig;
  if (!rig) return;
  for (const name of Object.keys(rig.bones)) {
    const node = rig.bones[name];
    const out = rig.out[name] || (rig.out[name] = new THREE.Quaternion());
    out.copy(rig.restQuat[name]);
    let cum = poseWeights.stand;
    for (const p of POSE_NAMES) {
      if (p === 'stand') continue;
      const w = poseWeights[p];
      if (w <= 0.0005) continue;
      const q = rig.poses[p] && rig.poses[p].quats[name];
      const denom = cum + w;
      if (q && denom > 1e-6) out.slerp(q, w / denom);
      cum += w;
    }
    if (cum > 1e-6 && cum < 0.9995) {
      // Numerical drift guard: nothing to do because slerp already normalized.
    }
    node.quaternion.copy(out);
  }
  const hips = rig.bones.hips;
  if (hips) {
    const off = _poseOffset.set(0, 0, 0);
    for (const p of POSE_NAMES) {
      const w = poseWeights[p];
      if (w <= 0.0005) continue;
      const o = rig.poses[p] && rig.poses[p].hipsOffset;
      if (o) off.addScaledVector(o, w);
    }
    hips.position.copy(rig.restPos.hips).add(off.applyQuaternion(rig.invRigQ));
  }
}
const _poseOffset = new THREE.Vector3();

function applyPoseFrame(dt) {
  if (!poseRig) return;
  // Pose blends ease in slowly (~1.6 s) so she settles into a new pose the way
  // a person does - gradually and gracefully - instead of darting into it. This
  // is the "as if she's a person" transition: a lower constant = a more
  // leisurely, human-like drift (Free Spirit pose changes and menu poses alike).
  const k = 1 - Math.exp(-dt * 3.0);
  for (const p of POSE_NAMES) {
    const target = p === poseTarget ? 1 : 0;
    poseWeights[p] += (target - poseWeights[p]) * k;
    if (Math.abs(target - poseWeights[p]) < 0.0008) poseWeights[p] = target;
  }
  applyPoseCamera();
}

function applyPoseCamera() {
  if (!poseRig) return;
  const baseX = frameTarget.x;
  const baseY = frameTarget.y;
  const baseZ = frameTarget.z;
  const baseDist = frameDist;
  let cx = 0, cy = 0, cz = 0, cd = 0;
  for (const p of POSE_NAMES) {
    const w = poseWeights[p];
    if (w <= 0.0005) continue;
    const cam = (poseRig.poses[p] && poseRig.poses[p].camera) || null;
    cx += (cam && cam.x !== undefined ? cam.x : baseX) * w;
    cy += (cam && cam.y !== undefined ? cam.y : baseY) * w;
    cz += (cam && cam.z !== undefined ? cam.z : baseZ) * w;
    cd += (cam && cam.dist !== undefined ? cam.dist : baseDist) * w;
  }
  if (cd <= 0) return;
  camera.position.set(cx, cy, cd);
  camera.lookAt(cx, cy, cz);
}

// ---------------------------------------------------------------------------
// Ambient idle activities
//   Layered on top of the selected pose and scaled by that pose's blend weight
//   so transitions stay smooth. Every pose picks random activities with idle
//   gaps, like a real person:
//     stand  : weight shifting | crossed arms | one hand on a random hip
//     sit    : posture slump (20-30 s) + sit-up reset | dangling feet
//     lounge : lazy air kicks | cat stretch (arms out flat + big yawn)
// ---------------------------------------------------------------------------
const LEG_PATTERNS = {
  alternate: { ampL: 0.115, ampR: 0.115, delta: Math.PI, speed: 5.4 },
  together: { ampL: 0.085, ampR: 0.085, delta: 0.45, speed: 5.9 },
  left: { ampL: 0.125, ampR: 0.012, delta: 1.1, speed: 5.0 },
  right: { ampL: 0.012, ampR: 0.122, delta: 1.4, speed: 5.2 },
  slow: { ampL: 0.050, ampR: 0.055, delta: 0.7, speed: 3.1 },
};
const LEG_PATTERN_LIST = [
  { name: 'alternate', weight: 0.32 },
  { name: 'together', weight: 0.20 },
  { name: 'left', weight: 0.18 },
  { name: 'right', weight: 0.18 },
  { name: 'slow', weight: 0.12 },
];
const KICK_PATTERNS = {
  alternate: { ampL: 0.22, ampR: 0.22, delta: 3.0, speed: 2.8 },
  together: { ampL: 0.17, ampR: 0.17, delta: 0.35, speed: 2.4 },
  left: { ampL: 0.24, ampR: 0.035, delta: 1.2, speed: 2.6 },
  right: { ampL: 0.035, ampR: 0.24, delta: 1.4, speed: 2.7 },
  lazy: { ampL: 0.26, ampR: 0.13, delta: 2.2, speed: 2.0 },
};
const KICK_PATTERN_LIST = [
  { name: 'alternate', weight: 0.32 },
  { name: 'left', weight: 0.20 },
  { name: 'right', weight: 0.20 },
  { name: 'together', weight: 0.14 },
  { name: 'lazy', weight: 0.14 },
];
const STAND_ACTIVITIES = [
  { name: 'shift', weight: 0.36 },
  { name: 'cross', weight: 0.24 },
  { name: 'hipL', weight: 0.20 },
  { name: 'hipR', weight: 0.20 },
];
const SIT_ACTIVITIES = [
  { name: 'posture', weight: 0.55 },
  { name: 'dangle', weight: 0.45 },
];
const LOUNGE_ACTIVITIES = [
  { name: 'kicks', weight: 0.55 },
  { name: 'stretch', weight: 0.45 },
];
const AMBIENT_ARM_BONES = [
  'leftShoulder', 'leftUpperArm', 'leftLowerArm', 'leftHand',
  'rightShoulder', 'rightUpperArm', 'rightLowerArm', 'rightHand',
  ...POSE_FINGER_NAMES,
];
const AMBIENT_STRETCH_BONES = [
  'spine', 'chest', 'upperChest', 'neck', 'head',
  'leftShoulder', 'leftUpperArm', 'leftLowerArm', 'leftHand',
  'rightShoulder', 'rightUpperArm', 'rightLowerArm', 'rightHand',
  ...POSE_FINGER_NAMES,
];
const _ambQ1 = new THREE.Quaternion();
const _ambQ2 = new THREE.Quaternion();
const _ambVec = new THREE.Vector3();

function smooth01(x) {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
}

function pickFromWeighted(list) {
  let total = 0;
  for (const it of list) total += it.weight;
  let r = Math.random() * total;
  for (const it of list) { r -= it.weight; if (r <= 0) return it.name; }
  return list[list.length - 1].name;
}

function legOsc(p) { return Math.sin(p) + 0.22 * Math.sin(2 * p + 0.7); }
function kickOsc(p) { return Math.sin(p) + 0.20 * Math.sin(2 * p + 0.4); }

// Right-multiply a bone by a rotation expressed in the rig's avatar axes
// (pitch = lean forward, yaw = turn to her left, roll = tilt to her right),
// scaled by weight so it fades with the pose / activity blend.
function mulAmbientRot(node, rig, pitch, yaw, roll, weight) {
  if (!node || weight <= 0.001) return;
  const p = pitch * weight, y = yaw * weight, r = roll * weight;
  if (Math.abs(p) + Math.abs(y) + Math.abs(r) < 1e-6) return;
  _ambQ1.identity();
  if (y) _ambQ1.multiply(_ambQ2.setFromAxisAngle(rig.axisY, y));
  if (p) _ambQ1.multiply(_ambQ2.setFromAxisAngle(rig.axisX, p));
  if (r) _ambQ1.multiply(_ambQ2.setFromAxisAngle(rig.axisZ, r));
  node.quaternion.multiply(_ambQ1);
}

function resetSitDangle() {
  const a = ambient.sit;
  a.legBlend = 0;
  a.pattern = 'alternate';
  a.patternTimer = 2.5 + Math.random() * 2.5;
  a.legPhase = 0;
  a.legSpeed = 5.4;
  a.legSpeedTgt = 5.4;
  a.legDelta = Math.PI * 0.8;
  a.legDeltaTgt = Math.PI;
  a.legAmpL = 0;
  a.legAmpR = 0;
  a.legAmpLTgt = 0.11;
  a.legAmpRTgt = 0.11;
}

function resetLoungeKicks() {
  const a = ambient.lounge;
  a.kickBlend = 0;
  a.kickPattern = 'alternate';
  a.kickPatternTimer = 2.5 + Math.random() * 2.5;
  a.kickPhase = 0;
  a.kickSpeed = 2.8;
  a.kickSpeedTgt = 2.8;
  a.kickDelta = Math.PI * 0.8;
  a.kickDeltaTgt = Math.PI;
  a.kickAmpL = 0;
  a.kickAmpR = 0;
  a.kickAmpLTgt = 0.2;
  a.kickAmpRTgt = 0.2;
}

function resetAmbient() {
  const a = ambient;
  a.lastShift = 0;
  a.stand.activity = null; a.stand.phase = 'idle'; a.stand.timer = 2.5 + Math.random() * 2.5;
  a.stand.hold = 0; a.stand.blend = 0; a.stand.last = null;
  a.sit.activity = null; a.sit.timer = 2.0 + Math.random() * 2.0; a.sit.last = null;
  a.sit.phase = 'in'; a.sit.hold = 0;
  resetSitDangle();
  const d = a.sit.dump;
  d.phase = 'slump'; d.dur = 20 + Math.random() * 10; d.progress = 0; d.amount = 0;
  d.strength = 1; d.side = 1; d.stretch = 0; d.holdTimer = 0; d.resetDur = 1.5;
  a.lounge.activity = null; a.lounge.phase = 'idle'; a.lounge.timer = 2.5 + Math.random() * 2.5;
  a.lounge.hold = 0; a.lounge.last = null;
  resetLoungeKicks();
  a.lounge.stretchProgress = 0; a.lounge.stretchDur = 3.8;
  a.lounge.stretchEnv = 0; a.lounge.yawnOpen = 0; a.lounge.yawnEyes = 0;
}

// --- Precomputed activity target poses (built once per loaded VRM) ----------
function buildAmbientPoses(rig) {
  const s = legHeight(rig) / 0.964;
  const thighLen = rig.restPos.leftLowerLeg ? rig.restPos.leftLowerLeg.length() : 0.39;
  const shinLen = rig.restPos.leftFoot ? rig.restPos.leftFoot.length() : 0.455;
  rig.ambScale = s;
  rig.ambThigh = thighLen;
  rig.ambShin = shinLen;
  rig.ambLegLen = thighLen + shinLen;

  const pt = (name) => (rig.restGlobal[name] ? rig.toAvatar(rig.restGlobal[name]) : null);
  const shL = pt('leftUpperArm') || new THREE.Vector3(0.129 * s, 1.415 * s, -0.02);
  const shR = pt('rightUpperArm') || new THREE.Vector3(-0.129 * s, 1.415 * s, -0.02);
  const chestP = pt('upperChest') || pt('chest') || pt('spine') || new THREE.Vector3(0, 1.3 * s, 0);
  const hipsP = pt('hips') || new THREE.Vector3(0, 1.0 * s, 0);
  const shY = (shL.y + shR.y) / 2;
  const zF = chestP.z;

  // Arms crossed over her chest: left forearm passes in front and slightly
  // higher than the right, each hand resting near the opposite arm.
  const cross = buildPose(rig, (st) => {
    setPoseEuler(st, rig, 'leftShoulder', 0, -0.14, 0);
    setPoseEuler(st, rig, 'rightShoulder', 0, 0.14, 0);
    poseIkArm(st, rig, 'left', new THREE.Vector3(-0.082 * s, shY - 0.132 * s, zF + 0.138 * s), new THREE.Vector3(0.55, -0.80, 0.10), {
      handDir: new THREE.Vector3(-0.90, 0.24, 0.10),
    });
    poseIkArm(st, rig, 'right', new THREE.Vector3(0.074 * s, shY - 0.184 * s, zF + 0.112 * s), new THREE.Vector3(-0.55, -0.80, 0.08), {
      handDir: new THREE.Vector3(0.90, 0.16, 0.06),
    });
    poseCurlFingers(st, rig, 'left', 0.55, 0.3);
    poseCurlFingers(st, rig, 'right', 0.55, 0.3);
  });

  // One hand on a hip (left / right are separate so either can be picked).
  const hipY = hipsP.y + 0.068 * s;
  const buildHip = (side) => buildPose(rig, (st) => {
    const sx = side === 'left' ? 1 : -1;
    poseIkArm(st, rig, side, new THREE.Vector3(sx * 0.150 * s, hipY, zF - 0.012 * s), new THREE.Vector3(sx * 0.95, -0.22, -0.18), {
      handDir: new THREE.Vector3(sx * -0.24, -0.52, 0.82),
    });
    poseCurlFingers(st, rig, side, 0.5, 0.25);
  });

  // Cat stretch for the lounging pose: torso flattens toward the floor and
  // both arms reach all the way forward along the surface, palms flat.
  const baseLounge = rig.poses.lounge;
  const catStretch = buildPose(rig, (st) => {
    for (const name of Object.keys(st.quats)) {
      if (baseLounge.quats[name]) st.quats[name] = baseLounge.quats[name].clone();
    }
    st.hipsOffset.copy(baseLounge.hipsOffset);
    setPoseEuler(st, rig, 'spine', -0.10, 0, 0);
    setPoseEuler(st, rig, 'chest', -0.08, 0, 0);
    setPoseEuler(st, rig, 'upperChest', -0.04, 0, 0);
    setPoseEuler(st, rig, 'neck', -0.42, -0.18, 0.02);
    setPoseEuler(st, rig, 'head', -0.34, -0.28, 0.12);
    setPoseEuler(st, rig, 'leftShoulder', 0, -0.22, 0);
    setPoseEuler(st, rig, 'rightShoulder', 0, 0.22, 0);
    const k = poseKinematics(rig, st);
    const armL = (rig.restPos.leftLowerArm ? rig.restPos.leftLowerArm.length() : 0.23)
      + (rig.restPos.leftHand ? rig.restPos.leftHand.length() : 0.225);
    const sL = k.P.leftUpperArm ? rig.toAvatar(k.P.leftUpperArm) : new THREE.Vector3(0.13 * s, 0.16 * s, 0.32 * s);
    const sR = k.P.rightUpperArm ? rig.toAvatar(k.P.rightUpperArm) : new THREE.Vector3(-0.13 * s, 0.16 * s, 0.32 * s);
    const dirL = new THREE.Vector3(0.36, -0.12, 0.925).normalize();
    const dirR = new THREE.Vector3(-0.36, -0.12, 0.925).normalize();
    poseIkArm(st, rig, 'left', sL.clone().addScaledVector(dirL, armL * 0.985), new THREE.Vector3(0.45, -0.70, -0.55), {
      handDir: new THREE.Vector3(0.16, -0.06, 0.985),
    });
    poseIkArm(st, rig, 'right', sR.clone().addScaledVector(dirR, armL * 0.985), new THREE.Vector3(-0.45, -0.70, -0.55), {
      handDir: new THREE.Vector3(-0.16, -0.06, 0.985),
    });
    poseCurlFingers(st, rig, 'left', 0.12, 0.08);
    poseCurlFingers(st, rig, 'right', 0.12, 0.08);
  });

  const toDeltas = (pose, bones, basePose) => {
    const out = {};
    for (const name of bones) {
      const target = pose.quats[name];
      const base = basePose ? basePose.quats[name] : rig.restQuat[name];
      if (!rig.bones[name] || !target || !base) continue;
      out[name] = base.clone().invert().multiply(target);
    }
    return out;
  };

  return {
    cross: toDeltas(cross, AMBIENT_ARM_BONES),
    hipL: toDeltas(buildHip('left'), AMBIENT_ARM_BONES),
    hipR: toDeltas(buildHip('right'), AMBIENT_ARM_BONES),
    catStretch: toDeltas(catStretch, AMBIENT_STRETCH_BONES, baseLounge),
  };
}

// --- Standing: weight shift / crossed arms / hand on hip -------------------
function updateStandActivity(dt) {
  const a = ambient.stand;
  const active = poseTarget === 'stand' && poseWeights.stand > 0.7;
  if (!active) {
    if (a.activity) {
      if (a.phase !== 'out') a.phase = 'out';
    } else if (a.timer > 3.5) {
      a.timer = 2.0 + Math.random() * 1.5;
    }
    if (a.phase === 'idle') return;
  } else if (a.phase === 'idle') {
    a.timer -= dt;
    if (a.timer > 0) return;
    const pool = STAND_ACTIVITIES.filter((x) => x.name !== a.last);
    const pick = pickFromWeighted(pool);
    a.activity = pick;
    a.phase = 'in';
    a.blend = 0;
    a.fadeIn = pick === 'shift' ? 1.6 : 1.0;
    a.fadeOut = pick === 'shift' ? 1.6 : 1.1;
    a.hold = pick === 'shift' ? 8 + Math.random() * 6
      : (pick === 'cross' ? 4.5 + Math.random() * 3.5 : 5 + Math.random() * 4);
  } else if (a.phase === 'in') {
    a.blend += dt / a.fadeIn;
    if (a.blend >= 1) { a.blend = 1; a.phase = 'active'; }
  } else if (a.phase === 'active') {
    a.hold -= dt;
    if (a.hold <= 0) a.phase = 'out';
  }
  if (a.phase === 'out') {
    a.blend -= dt / a.fadeOut;
    if (a.blend <= 0) {
      a.blend = 0;
      a.last = a.activity;
      a.activity = null;
      a.phase = 'idle';
      a.timer = 3.5 + Math.random() * 4.5;
    }
  }
}

function applyWeightShift(rig, sw, t) {
  if (sw <= 0.001) { ambient.lastShift = 0; return; }
  const s = rig.ambScale || 1;
  const w = 0.72 * Math.sin(t * 0.52) + 0.28 * Math.sin(t * 0.23 + 1.3);
  const amp = 0.80 + 0.20 * Math.sin(t * 0.13 + 0.5);
  const shift = w * amp;
  ambient.lastShift = shift * sw;
  const dx = shift * 0.032 * s;
  const hipRoll = shift * 0.028;
  const legRollWorld = -dx / Math.max(0.25, rig.ambLegLen || 0.85);
  const baseKnee = 0.060 + 0.018 * Math.sin(t * 0.33 + 0.8);
  const kneeL = Math.max(0.012, baseKnee - shift * 0.058);
  const kneeR = Math.max(0.012, baseKnee + shift * 0.058);
  const thighLen = rig.ambThigh || 0.39;
  const shinLen = rig.ambShin || 0.45;
  const dropL = (thighLen + shinLen) * (1 - Math.cos(kneeL));
  const dropR = (thighLen + shinLen) * (1 - Math.cos(kneeR));
  const dy = -0.5 * (dropL + dropR);
  const hips = rig.bones.hips;
  if (hips) {
    _ambVec.set(dx * sw, dy * sw, 0).applyQuaternion(rig.invRigQ);
    hips.position.add(_ambVec);
  }
  mulAmbientRot(hips, rig, 0, 0, hipRoll, sw);
  mulAmbientRot(rig.bones.spine, rig, 0, shift * 0.030, -shift * 0.028, sw);
  mulAmbientRot(rig.bones.chest, rig, 0, shift * 0.020, -shift * 0.016, sw);
  mulAmbientRot(rig.bones.upperChest, rig, 0, shift * 0.010, -shift * 0.008, sw);
  mulAmbientRot(rig.bones.leftUpperLeg, rig, -kneeL, 0, legRollWorld - hipRoll, sw);
  mulAmbientRot(rig.bones.leftLowerLeg, rig, 2 * kneeL, 0, 0, sw);
  mulAmbientRot(rig.bones.leftFoot, rig, -kneeL, 0, -legRollWorld, sw);
  mulAmbientRot(rig.bones.rightUpperLeg, rig, -kneeR, 0, legRollWorld - hipRoll, sw);
  mulAmbientRot(rig.bones.rightLowerLeg, rig, 2 * kneeR, 0, 0, sw);
  mulAmbientRot(rig.bones.rightFoot, rig, -kneeR, 0, -legRollWorld, sw);
  mulAmbientRot(headNode, rig, 0, shift * 0.018, shift * 0.022, sw);
}

function applyStandArms(rig, sw) {
  const action = ambient.stand.activity;
  const deltas = action && rig.ambient ? rig.ambient[action] : null;
  if (!deltas || sw <= 0.001) return;
  for (const name of AMBIENT_ARM_BONES) {
    const node = rig.bones[name];
    const d = deltas[name];
    if (!node || !d) continue;
    _ambQ2.identity().slerp(d, sw);
    node.quaternion.multiply(_ambQ2);
  }
}

// --- Sitting: posture slump + sit-up reset, or dangling feet --------------
function pickSitPattern() {
  const a = ambient.sit;
  const pool = LEG_PATTERN_LIST.filter((x) => x.name !== a.pattern);
  const pick = pickFromWeighted(pool);
  const P = LEG_PATTERNS[pick];
  a.pattern = pick;
  a.legAmpLTgt = P.ampL * (0.86 + Math.random() * 0.28);
  a.legAmpRTgt = P.ampR * (0.86 + Math.random() * 0.28);
  a.legDeltaTgt = P.delta;
  a.legSpeedTgt = P.speed * (0.9 + Math.random() * 0.2);
  a.patternTimer = 3.5 + Math.random() * 4.5;
}

function updateSitActivity(dt) {
  const a = ambient.sit;
  const sitting = poseTarget === 'sit';
  if (!sitting) {
    // Ease any slump / dangling back to neutral while the pose cross-fades
    // out, so switching poses mid-activity never pops the silhouette.
    if (a.legBlend > 0.001 || a.dump.amount > 0.001 || a.dump.stretch > 0.001) {
      const k = 1 - Math.exp(-dt * 9);
      a.legBlend = Math.max(0, a.legBlend - dt / 0.35);
      a.dump.amount += (0 - a.dump.amount) * k;
      a.dump.stretch += (0 - a.dump.stretch) * k;
      if (a.dump.amount < 0.002) a.dump.amount = 0;
      if (a.dump.stretch < 0.002) a.dump.stretch = 0;
    } else if (a.activity) {
      a.activity = null;
      a.timer = 2.0 + Math.random() * 2.0;
      resetSitDangle();
      const d = a.dump;
      d.phase = 'slump'; d.progress = 0; d.amount = 0; d.stretch = 0;
    }
    return;
  }
  if (!a.activity) {
    a.timer -= dt;
    if (a.timer > 0) return;
    const pool = SIT_ACTIVITIES.filter((x) => x.name !== a.last);
    const pick = pickFromWeighted(pool);
    a.activity = pick;
    if (pick === 'posture') {
      const d = a.dump;
      d.phase = 'slump';
      d.dur = 20 + Math.random() * 10; // gradual slump over 20-30 s
      d.progress = 0;
      d.amount = 0;
      d.strength = 0.9 + Math.random() * 0.2;
      d.side = Math.random() < 0.5 ? -1 : 1;
      d.stretch = 0;
      d.holdTimer = 0;
      d.resetDur = 1.35 + Math.random() * 0.45;
    } else {
      resetSitDangle();
      a.phase = 'in';
      a.hold = 9 + Math.random() * 9; // 9-18 s of dangling feet
    }
    return;
  }
  if (a.activity === 'posture') {
    const d = a.dump;
    if (d.phase === 'slump') {
      d.progress = Math.min(1, d.progress + dt / d.dur);
      const p = d.progress;
      d.amount = p * p * (3 - 2 * p) * d.strength;
      d.stretch += (0 - d.stretch) * (1 - Math.exp(-dt * 6));
      if (p >= 1) { d.phase = 'hold'; d.holdTimer = 1.5 + Math.random() * 3.0; }
    } else if (d.phase === 'hold') {
      d.amount = d.strength;
      d.stretch += (0 - d.stretch) * (1 - Math.exp(-dt * 6));
      d.holdTimer -= dt;
      if (d.holdTimer <= 0) { d.phase = 'reset'; d.progress = 0; }
    } else if (d.phase === 'reset') {
      d.progress = Math.min(1, d.progress + dt / d.resetDur);
      const p = d.progress;
      d.amount = d.strength * Math.pow(1 - p, 2.2);
      const sPhase = Math.min(1, p / 0.7);
      d.stretch = Math.sin(Math.PI * sPhase) * 0.9;
      if (p >= 1) {
        d.amount = 0;
        d.stretch = 0;
        d.phase = 'slump';
        a.activity = null;
        a.last = 'posture';
        a.timer = 2.0 + Math.random() * 3.0;
      }
    }
    return;
  }
  // 'dangle'
  if (a.phase === 'in') {
    a.legBlend = Math.min(1, a.legBlend + dt / 0.9);
    if (a.legBlend >= 1) a.phase = 'active';
  } else if (a.phase === 'active') {
    a.hold -= dt;
    if (a.hold <= 0) a.phase = 'out';
  } else if (a.phase === 'out') {
    a.legBlend = Math.max(0, a.legBlend - dt / 1.0);
    if (a.legBlend <= 0) {
      a.activity = null;
      a.last = 'dangle';
      a.timer = 2.0 + Math.random() * 3.0;
    }
  }
  if (a.phase !== 'out') {
    a.patternTimer -= dt;
    if (a.patternTimer <= 0) pickSitPattern();
  }
  if (a.legBlend > 0.001) {
    const k = 1 - Math.exp(-dt * 2.2);
    a.legAmpL += (a.legAmpLTgt - a.legAmpL) * k;
    a.legAmpR += (a.legAmpRTgt - a.legAmpR) * k;
    a.legSpeed += (a.legSpeedTgt - a.legSpeed) * k;
    let dd = a.legDeltaTgt - a.legDelta;
    dd = Math.atan2(Math.sin(dd), Math.cos(dd));
    a.legDelta += dd * (1 - Math.exp(-dt * 1.8));
    a.legPhase += a.legSpeed * dt;
    if (a.legPhase > Math.PI * 200) a.legPhase -= Math.PI * 200;
  }
}

function applySitAmbient(rig, sitW) {
  const a = ambient.sit;
  const d = a.dump;
  const s = d.amount;
  const st = d.stretch;
  const side = d.side;
  if (s > 0.001 || st > 0.001) {
    const hips = rig.bones.hips;
    if (hips) {
      _ambVec.set(0.004 * side * s * sitW, (-0.009 * s + 0.004 * st) * sitW, -0.016 * s * sitW).applyQuaternion(rig.invRigQ);
      hips.position.add(_ambVec);
    }
    mulAmbientRot(rig.bones.spine, rig, 0.095 * s - 0.028 * st, side * 0.030 * s, side * 0.030 * s, sitW);
    mulAmbientRot(rig.bones.chest, rig, 0.085 * s - 0.022 * st, side * 0.018 * s, side * 0.018 * s, sitW);
    mulAmbientRot(rig.bones.upperChest, rig, 0.055 * s - 0.012 * st, 0, side * 0.010 * s, sitW);
    mulAmbientRot(rig.bones.neck, rig, 0.070 * s - 0.020 * st, -side * 0.015 * s, 0, sitW);
    mulAmbientRot(rig.bones.head, rig, 0.045 * s - 0.025 * st, -side * 0.020 * s, -side * 0.025 * s, sitW);
    mulAmbientRot(rig.bones.leftShoulder, rig, 0, -0.11 * s + 0.07 * st, 0, sitW);
    mulAmbientRot(rig.bones.rightShoulder, rig, 0, 0.11 * s - 0.07 * st, 0, sitW);
  }
  if (a.legBlend > 0.001) {
    const lw = a.legBlend * sitW;
    const ampL = a.legAmpL, ampR = a.legAmpR;
    const angL = ampL * legOsc(a.legPhase);
    const angR = ampR * legOsc(a.legPhase + a.legDelta);
    const footL = -0.55 * ampL * legOsc(a.legPhase - 0.55);
    const footR = -0.55 * ampR * legOsc(a.legPhase + a.legDelta - 0.55);
    mulAmbientRot(rig.bones.leftLowerLeg, rig, angL, 0, 0, lw);
    mulAmbientRot(rig.bones.leftFoot, rig, footL, 0, 0.10 * ampL * Math.sin(a.legPhase + 0.9), lw);
    mulAmbientRot(rig.bones.rightLowerLeg, rig, angR, 0, 0, lw);
    mulAmbientRot(rig.bones.rightFoot, rig, footR, 0, -0.10 * ampR * Math.sin(a.legPhase + a.legDelta + 0.9), lw);
    mulAmbientRot(rig.bones.leftUpperLeg, rig, 0, 0.020 * legOsc(a.legPhase + 1.3) * (ampL / 0.12), 0, lw);
    mulAmbientRot(rig.bones.rightUpperLeg, rig, 0, -0.020 * legOsc(a.legPhase + a.legDelta + 1.3) * (ampR / 0.12), 0, lw);
  }
}

// --- Lounging: lazy air kicks, or cat stretch + exaggerated yawn -----------
function pickKickPattern() {
  const a = ambient.lounge;
  const pool = KICK_PATTERN_LIST.filter((x) => x.name !== a.kickPattern);
  const pick = pickFromWeighted(pool);
  const P = KICK_PATTERNS[pick];
  a.kickPattern = pick;
  a.kickAmpLTgt = P.ampL * (0.86 + Math.random() * 0.28);
  a.kickAmpRTgt = P.ampR * (0.86 + Math.random() * 0.28);
  a.kickDeltaTgt = P.delta;
  a.kickSpeedTgt = P.speed * (0.9 + Math.random() * 0.2);
  a.kickPatternTimer = 3.0 + Math.random() * 3.5;
}

function updateLoungeActivity(dt) {
  const a = ambient.lounge;
  const active = poseTarget === 'lounge' && poseWeights.lounge > 0.5;
  if (!active) {
    if (a.activity) {
      a.activity = null;
      a.phase = 'idle';
      a.kickBlend = 0;
      a.stretchEnv = 0; a.yawnOpen = 0; a.yawnEyes = 0;
      a.timer = 2.0 + Math.random() * 2.0;
    } else if (a.timer > 4.5) {
      a.timer = 2.0 + Math.random() * 2.0;
    }
    return;
  }
  if (a.phase === 'idle') {
    a.timer -= dt;
    if (a.timer > 0) return;
    const pool = LOUNGE_ACTIVITIES.filter((x) => x.name !== a.last);
    const pick = pickFromWeighted(pool);
    a.activity = pick;
    if (pick === 'kicks') {
      resetLoungeKicks();
      a.phase = 'in';
      a.hold = 10 + Math.random() * 8; // 10-18 s of kicking
    } else {
      a.phase = 'active';
      a.stretchProgress = 0;
      a.stretchDur = 3.6 + Math.random() * 0.8;
      a.stretchEnv = 0; a.yawnOpen = 0; a.yawnEyes = 0;
    }
    return;
  }
  if (a.activity === 'kicks') {
    if (a.phase === 'in') {
      a.kickBlend = Math.min(1, a.kickBlend + dt / 0.9);
      if (a.kickBlend >= 1) a.phase = 'active';
    } else if (a.phase === 'active') {
      a.hold -= dt;
      if (a.hold <= 0) a.phase = 'out';
    } else if (a.phase === 'out') {
      a.kickBlend = Math.max(0, a.kickBlend - dt / 1.0);
      if (a.kickBlend <= 0) {
        a.activity = null;
        a.last = 'kicks';
        a.phase = 'idle';
        a.timer = 2.5 + Math.random() * 3.5;
      }
    }
    if (a.activity === 'kicks' && a.phase !== 'out') {
      a.kickPatternTimer -= dt;
      if (a.kickPatternTimer <= 0) pickKickPattern();
    }
    if (a.kickBlend > 0.001) {
      const k = 1 - Math.exp(-dt * 2.2);
      a.kickAmpL += (a.kickAmpLTgt - a.kickAmpL) * k;
      a.kickAmpR += (a.kickAmpRTgt - a.kickAmpR) * k;
      a.kickSpeed += (a.kickSpeedTgt - a.kickSpeed) * k;
      let dd = a.kickDeltaTgt - a.kickDelta;
      dd = Math.atan2(Math.sin(dd), Math.cos(dd));
      a.kickDelta += dd * (1 - Math.exp(-dt * 1.8));
      a.kickPhase += a.kickSpeed * dt;
      if (a.kickPhase > Math.PI * 200) a.kickPhase -= Math.PI * 200;
    }
    return;
  }
  if (a.activity === 'stretch') {
    a.stretchProgress = Math.min(1, a.stretchProgress + dt / a.stretchDur);
    const p = a.stretchProgress;
    a.stretchEnv = p < 0.24 ? smooth01(p / 0.24) : (p < 0.70 ? 1 : 1 - smooth01((p - 0.70) / 0.30));
    a.yawnOpen = p < 0.30 ? smooth01(p / 0.30)
      : (p < 0.62 ? 1 : (p < 0.93 ? 1 - smooth01((p - 0.62) / 0.31) : 0));
    a.yawnEyes = a.stretchEnv * 0.85;
    if (p >= 1) {
      a.stretchEnv = 0; a.yawnOpen = 0; a.yawnEyes = 0;
      a.activity = null;
      a.last = 'stretch';
      a.phase = 'idle';
      a.timer = 2.5 + Math.random() * 3.5;
    }
  }
}

function applyLoungeAmbient(rig, loungeW) {
  const a = ambient.lounge;
  if (a.activity === 'kicks' && a.kickBlend > 0.001) {
    const kw = a.kickBlend * loungeW;
    const angL = a.kickAmpL * kickOsc(a.kickPhase);
    const angR = a.kickAmpR * kickOsc(a.kickPhase + a.kickDelta);
    // Lazy kicks: mostly bending the knees (shins swing), a little from the
    // hips, toes relaxed. Left/right swing in/out of phase per pattern.
    mulAmbientRot(rig.bones.leftUpperLeg, rig, 0.16 * angL, 0, 0, kw);
    mulAmbientRot(rig.bones.leftLowerLeg, rig, angL, 0, 0, kw);
    mulAmbientRot(rig.bones.leftFoot, rig, 0.35 * angL, 0, 0, kw);
    mulAmbientRot(rig.bones.rightUpperLeg, rig, 0.16 * angR, 0, 0, kw);
    mulAmbientRot(rig.bones.rightLowerLeg, rig, angR, 0, 0, kw);
    mulAmbientRot(rig.bones.rightFoot, rig, 0.35 * angR, 0, 0, kw);
  }
  if (a.activity === 'stretch' && a.stretchEnv > 0.001) {
    const ew = a.stretchEnv * loungeW;
    const deltas = rig.ambient && rig.ambient.catStretch;
    if (!deltas) return;
    for (const name of AMBIENT_STRETCH_BONES) {
      const node = rig.bones[name];
      const d = deltas[name];
      if (!node || !d) continue;
      _ambQ2.identity().slerp(d, ew);
      node.quaternion.multiply(_ambQ2);
    }
  }
}

function animateAmbient(dt, t) {
  const rig = poseRig;
  if (!rig || !vrm) return;
  updateStandActivity(dt);
  updateSitActivity(dt);
  updateLoungeActivity(dt);

  const standW = poseWeights.stand;
  const sitW = poseWeights.sit;
  const loungeW = poseWeights.lounge;

  if (standW > 0.001) {
    const action = ambient.stand.activity;
    const sw = smooth01(ambient.stand.blend) * standW;
    if (action === 'shift') applyWeightShift(rig, sw, t);
    else ambient.lastShift = 0;
    if (action === 'cross' || action === 'hipL' || action === 'hipR') applyStandArms(rig, sw);
  } else {
    ambient.lastShift = 0;
  }
  if (sitW > 0.001) applySitAmbient(rig, sitW);
  if (loungeW > 0.001) applyLoungeAmbient(rig, loungeW);
}

// --- Chair sit (the original pose, unchanged visually) ----------------------
function poseChairSit(st, rig) {
  st.hipsOffset.set(0, -0.34 * rig.bodyScale, 0);
  const armDirs = {
    left: [new THREE.Vector3(0.069, -0.188, 0.074), new THREE.Vector3(-0.07, -0.155, 0.11)],
    right: [new THREE.Vector3(-0.069, -0.188, 0.074), new THREE.Vector3(0.07, -0.155, 0.11)],
  };
  for (const side of ['left', 'right']) {
    poseAim(st, rig, side + 'UpperArm', side + 'LowerArm', armDirs[side][0]);
    poseAim(st, rig, side + 'LowerArm', side + 'Hand', armDirs[side][1]);
  }
  const hipAngle = THREE.MathUtils.degToRad(82);
  const thigh = new THREE.Vector3(0, -Math.cos(hipAngle), Math.sin(hipAngle));
  const shin = new THREE.Vector3(0, -1, 0);
  for (const side of ['left', 'right']) {
    poseAim(st, rig, side + 'UpperLeg', side + 'LowerLeg', thigh);
    poseAim(st, rig, side + 'LowerLeg', side + 'Foot', shin);
  }
}

function legHeight(rig) {
  if (rig.restGlobal.leftUpperLeg) {
    const y = rig.toAvatar(rig.restGlobal.leftUpperLeg).y;
    if (y > 0.1) return y;
  }
  return 0.964 * rig.bodyScale;
}

// --- Floor sit / kneeling (seiza) -------------------------------------------
function poseSeiza(st, rig) {
  const thighLen = rig.restPos.leftLowerLeg ? rig.restPos.leftLowerLeg.length() : 0.39;
  const shinLen = rig.restPos.leftFoot ? rig.restPos.leftFoot.length() : 0.455;
  const hipJointY = legHeight(rig);
  const scale = hipJointY / 0.964;
  // Knees on the floor in front, shins flat pointing back, sitting on heels.
  const kneeY = 0.07 * scale;
  const ankleY = 0.055 * scale;
  const targetHipY = kneeY + 0.17 * scale;
  st.hipsOffset.set(0, -(hipJointY - targetHipY), -0.02 * scale);

  setPoseEuler(st, rig, 'spine', 0.025, 0, 0);
  setPoseEuler(st, rig, 'chest', 0.025, 0, 0);
  setPoseEuler(st, rig, 'neck', 0.03, 0, 0);
  setPoseEuler(st, rig, 'head', 0.03, 0, 0);

  const vert = targetHipY - kneeY;
  const lat = 0.045 * scale;
  const fwd = Math.sqrt(Math.max(0.05, thighLen * thighLen - vert * vert - lat * lat));
  const shinDy = (ankleY - kneeY) / shinLen;
  for (const side of ['left', 'right']) {
    const s = side === 'left' ? 1 : -1;
    poseAim(st, rig, side + 'UpperLeg', side + 'LowerLeg', new THREE.Vector3(s * lat, -vert, fwd));
    poseAim(st, rig, side + 'LowerLeg', side + 'Foot', new THREE.Vector3(0, shinDy, -1));
    poseFoot(st, rig, side, new THREE.Vector3(0, -0.10, -1));
  }

  // Hands resting on her thighs — flat palms, not knife-hands (copied from the phone's
  // tuned poseSeiza: roll each hand ±90° about its finger axis so the palm lies flat
  // on the thigh, hands a touch further forward toward the knees, elbows flared).
  const handY = targetHipY + 0.030 * scale;
  const handZ = 0.18 * scale;
  poseIkArm(st, rig, 'left', new THREE.Vector3(0.115 * scale, handY, handZ), new THREE.Vector3(0.72, -0.15, -0.68), {
    handDir: new THREE.Vector3(0.02, -0.40, 0.92),
    handTwist: Math.PI / 2,
  });
  poseIkArm(st, rig, 'right', new THREE.Vector3(-0.115 * scale, handY, handZ), new THREE.Vector3(-0.72, -0.15, -0.68), {
    handDir: new THREE.Vector3(-0.02, -0.40, 0.92),
    handTwist: -Math.PI / 2,
  });
}

// --- Lounging / propped up on her elbows ------------------------------------
function poseLounge(st, rig) {
  const hipJointY = legHeight(rig);
  const scale = hipJointY / 0.964;
  // Pelvis low to the floor, body pitched forward to lie on her tummy, chest
  // propped up, rotated a little so her body and raised legs read from the
  // front instead of hiding directly behind her head. Head turned back toward
  // the viewer. The hips node's rest height varies between VRM rigs (Lily's is
  // at hip height, some sit at the root), so lower the body by measuring where
  // the hip joint actually lands after the pelvis rotation.
  setPoseEuler(st, rig, 'hips', Math.PI / 2, 0.42, 0);
  setPoseEuler(st, rig, 'spine', -0.20, 0, 0);
  setPoseEuler(st, rig, 'chest', -0.25, 0, 0);
  setPoseEuler(st, rig, 'upperChest', -0.14, -0.08, 0);
  setPoseEuler(st, rig, 'neck', -0.45, -0.16, 0);
  setPoseEuler(st, rig, 'head', -0.30, -0.26, 0.10);

  // Legs stretched back along the floor with the knees bent up behind her in a
  // relaxed V, so a boot peeks out on each side of her hair.
  poseAim(st, rig, 'leftUpperLeg', 'leftLowerLeg', new THREE.Vector3(0.32, 0.0, -0.95));
  poseAim(st, rig, 'rightUpperLeg', 'rightLowerLeg', new THREE.Vector3(-0.18, 0.0, -0.98));
  poseAim(st, rig, 'leftLowerLeg', 'leftFoot', new THREE.Vector3(0.32, 0.80, -0.50));
  poseAim(st, rig, 'rightLowerLeg', 'rightFoot', new THREE.Vector3(-0.16, 0.86, -0.48));
  poseFoot(st, rig, 'left', new THREE.Vector3(0.16, 0.72, -0.67));
  poseFoot(st, rig, 'right', new THREE.Vector3(-0.08, 0.78, -0.62));

  {
    st.hipsOffset.set(0, 0, 0);
    const kPre = poseKinematics(rig, st);
    const hipRef = kPre.P.leftUpperLeg || kPre.P.hips;
    const hipY0 = hipRef ? rig.toAvatar(hipRef).y : hipJointY;
    st.hipsOffset.set(0, 0.105 * scale - hipY0, -0.46 * scale);
  }

  // Elbows on the floor, chin resting in her hands. Place the hands relative
  // to the posed chin so this works for any body shape / turn.
  const k0 = poseKinematics(rig, st);
  const headP = k0.P.head ? rig.toAvatar(k0.P.head) : new THREE.Vector3(0, 0.42 * scale, 0.02 * scale);
  const headQ = k0.Q.head
    ? rig.rigQ.clone().multiply(k0.Q.head).multiply(rig.invRigQ)
    : new THREE.Quaternion();
  const headUp = new THREE.Vector3(0, 1, 0).applyQuaternion(headQ);
  const headFwd = new THREE.Vector3(0, 0, 1).applyQuaternion(headQ);
  const chin = headP.clone()
    .addScaledVector(headUp, -0.045 * scale)
    .addScaledVector(headFwd, 0.095 * scale);
  // Hands sit lower and slightly further forward than the original chin-rest
  // (the phone user's eye, 2026-12-24: "lower them more" — now verified perfect
  // on the pocket build). Geometry-only, so it scales to any body shape.
  const wristOff = new THREE.Vector3(0, -0.185 * scale, 0.10 * scale);
  const wristL = chin.clone().add(wristOff).add(new THREE.Vector3(0.09 * scale, 0, 0));
  const wristR = chin.clone().add(wristOff).add(new THREE.Vector3(-0.09 * scale, 0, 0));
  const handL = headFwd.clone().multiplyScalar(0.28).addScaledVector(headUp, 0.38).add(new THREE.Vector3(-0.86, 0, 0));
  const handR = headFwd.clone().multiplyScalar(0.28).addScaledVector(headUp, 0.38).add(new THREE.Vector3(0.86, 0, 0));
  poseIkArm(st, rig, 'left', wristL, new THREE.Vector3(0.61, -0.77, -0.17), { handDir: handL });
  poseIkArm(st, rig, 'right', wristR, new THREE.Vector3(-0.61, -0.77, -0.17), { handDir: handR });
}

// --- Thinking: hand at chin, head tilted ------------------------------------
function poseThink(st, rig) {
  const s = legHeight(rig) / 0.964;
  st.hipsOffset.set(0.012 * s, -0.006 * s, 0);
  setPoseEuler(st, rig, 'spine', 0.035, -0.05, 0.015);
  setPoseEuler(st, rig, 'chest', 0.03, -0.04, 0.02);
  setPoseEuler(st, rig, 'upperChest', 0.015, 0, 0);
  setPoseEuler(st, rig, 'neck', 0.03, 0.04, 0.05);
  setPoseEuler(st, rig, 'head', 0.07, 0.08, 0.17);

  // Right hand up near her chin (placed relative to the posed head so other
  // body shapes / heights work too).
  const k0 = poseKinematics(rig, st);
  const headP = k0.P.head ? rig.toAvatar(k0.P.head) : new THREE.Vector3(0, 1.53 * s, 0.01 * s);
  const wrist = headP.clone().add(new THREE.Vector3(-0.07 * s, -0.15 * s, 0.115 * s));
  const rightIk = poseIkArm(st, rig, 'right', wrist, new THREE.Vector3(-0.30, -1, 0.0), {
    handDir: new THREE.Vector3(0.62, 0.72, -0.15),
  });
  // Left hand cradles the right elbow.
  const elbow = rightIk ? rightIk.elbow : new THREE.Vector3(-0.14, 1.20, 0.05);
  const target = elbow.clone().add(new THREE.Vector3(0.02 * s, -0.015 * s, 0.04 * s));
  poseIkArm(st, rig, 'left', target, new THREE.Vector3(0.35, -1, 0.30), {
    handDir: new THREE.Vector3(-0.65, 0.60, 0.20),
  });
  poseCurlFingers(st, rig, 'right', 0.95, 0.5);
  poseCurlFingers(st, rig, 'left', 0.45, 0.2);
}

// --- New poses (playtest batch, Dec 20) -------------------------------------
// First drafts built on the patterns above (relative hand placement, IK, the
// legHeight scale) so they read correctly across VRM body shapes. They are
// meant to be played with and tuned - the pose bone positions are logged at
// load (see setupPoses) so they are easy to adjust after a playtest.

// Casual standing lean: weight on one hip, a relaxed contrapposto.
function poseCasualLean(st, rig) {
  const s = legHeight(rig) / 0.964;
  st.hipsOffset.set(-0.03 * s, 0, 0.01 * s);
  setPoseEuler(st, rig, 'hips', 0, 0, 0.06);
  setPoseEuler(st, rig, 'spine', 0.015, 0, -0.045);
  setPoseEuler(st, rig, 'chest', 0.01, 0.04, -0.035);
  setPoseEuler(st, rig, 'neck', 0.01, 0.05, -0.02);
  setPoseEuler(st, rig, 'head', 0.02, 0.10, -0.055);
  // Weight leg (her right) straight; left leg relaxed, soft knee, foot out.
  poseAim(st, rig, 'rightUpperLeg', 'rightLowerLeg', new THREE.Vector3(-0.02, -1, 0.02));
  poseAim(st, rig, 'rightLowerLeg', 'rightFoot', new THREE.Vector3(0, -1, 0.03));
  poseAim(st, rig, 'leftUpperLeg', 'leftLowerLeg', new THREE.Vector3(0.06, -0.98, 0.05));
  poseAim(st, rig, 'leftLowerLeg', 'leftFoot', new THREE.Vector3(0.04, -0.93, 0.30));
  poseFoot(st, rig, 'left', new THREE.Vector3(0.12, -0.15, 0.97));
}

// Hands clasped behind her back, chest proud - the "helpful Navi" stand.
function poseHandsBehindBack(st, rig) {
  const s = legHeight(rig) / 0.964;
  setPoseEuler(st, rig, 'chest', -0.04, 0, 0);
  setPoseEuler(st, rig, 'head', 0.03, 0.05, 0);
  const k0 = poseKinematics(rig, st);
  const hipP = k0.P.hips ? rig.toAvatar(k0.P.hips) : new THREE.Vector3(0, 0.96 * s, 0);
  const wrL = hipP.clone().add(new THREE.Vector3(0.09 * s, 0.02 * s, -0.15 * s));
  const wrR = hipP.clone().add(new THREE.Vector3(-0.09 * s, 0.02 * s, -0.15 * s));
  poseIkArm(st, rig, 'left', wrL, new THREE.Vector3(0.85, -0.35, -0.3), { handDir: new THREE.Vector3(-0.6, -0.1, -0.4) });
  poseIkArm(st, rig, 'right', wrR, new THREE.Vector3(-0.85, -0.35, -0.3), { handDir: new THREE.Vector3(0.6, -0.1, -0.4) });
}

// Sitting on the floor hugging her knees up - cozy and small.
function poseHugKnees(st, rig) {
  const hipJointY = legHeight(rig);
  const scale = hipJointY / 0.964;
  const seatY = 0.09 * scale;
  st.hipsOffset.set(0, -(hipJointY - seatY), -0.01 * scale);
  setPoseEuler(st, rig, 'spine', 0.12, 0, 0);
  setPoseEuler(st, rig, 'chest', 0.14, 0, 0);
  setPoseEuler(st, rig, 'neck', 0.10, 0, 0);
  setPoseEuler(st, rig, 'head', 0.14, 0, 0);
  // Thighs up toward the chest, shins down to the floor.
  poseAim(st, rig, 'leftUpperLeg', 'leftLowerLeg', new THREE.Vector3(0.20, 0.62, 0.76));
  poseAim(st, rig, 'leftLowerLeg', 'leftFoot', new THREE.Vector3(0.04, -0.86, 0.50));
  poseAim(st, rig, 'rightUpperLeg', 'rightLowerLeg', new THREE.Vector3(-0.20, 0.62, 0.76));
  poseAim(st, rig, 'rightLowerLeg', 'rightFoot', new THREE.Vector3(-0.04, -0.86, 0.50));
  poseFoot(st, rig, 'left', new THREE.Vector3(0.10, -0.25, 0.95));
  poseFoot(st, rig, 'right', new THREE.Vector3(-0.10, -0.25, 0.95));
  // Arms wrapped over the raised knees.
  const k0 = poseKinematics(rig, st);
  const kneeL = k0.P.leftLowerLeg ? rig.toAvatar(k0.P.leftLowerLeg) : new THREE.Vector3(0.16 * scale, 0.42 * scale, 0.34 * scale);
  const kneeR = k0.P.rightLowerLeg ? rig.toAvatar(k0.P.rightLowerLeg) : new THREE.Vector3(-0.16 * scale, 0.42 * scale, 0.34 * scale);
  poseIkArm(st, rig, 'left', kneeL.clone().add(new THREE.Vector3(-0.01, 0.07 * scale, 0.05 * scale)), new THREE.Vector3(0.55, 0.2, -0.5), { handDir: new THREE.Vector3(-0.25, -0.15, 0.9) });
  poseIkArm(st, rig, 'right', kneeR.clone().add(new THREE.Vector3(0.01, 0.07 * scale, 0.05 * scale)), new THREE.Vector3(-0.55, 0.2, -0.5), { handDir: new THREE.Vector3(0.25, -0.15, 0.9) });
}

// Journaling: seated, left palm holds the page, right hand writes. The pose
// that ties to her diary - she writes a line, and sometimes you see her writing.
function poseJournaling(st, rig) {
  const hipJointY = legHeight(rig);
  const scale = hipJointY / 0.964;
  const seatY = 0.10 * scale;
  st.hipsOffset.set(0, -(hipJointY - seatY), 0);
  setPoseEuler(st, rig, 'spine', 0.08, 0.04, 0);
  setPoseEuler(st, rig, 'chest', 0.10, 0.05, 0);
  setPoseEuler(st, rig, 'neck', 0.14, 0.04, 0);
  setPoseEuler(st, rig, 'head', 0.26, 0.05, 0.03);
  poseAim(st, rig, 'leftUpperLeg', 'leftLowerLeg', new THREE.Vector3(0.28, -0.32, 0.90));
  poseAim(st, rig, 'leftLowerLeg', 'leftFoot', new THREE.Vector3(0.05, -0.72, 0.68));
  poseAim(st, rig, 'rightUpperLeg', 'rightLowerLeg', new THREE.Vector3(-0.28, -0.32, 0.90));
  poseAim(st, rig, 'rightLowerLeg', 'rightFoot', new THREE.Vector3(-0.05, -0.72, 0.68));
  poseFoot(st, rig, 'left', new THREE.Vector3(0.10, -0.30, 0.94));
  poseFoot(st, rig, 'right', new THREE.Vector3(-0.10, -0.30, 0.94));
  const k0 = poseKinematics(rig, st);
  const hipP = k0.P.hips ? rig.toAvatar(k0.P.hips) : new THREE.Vector3(0, 0.5 * scale, 0);
  // Hands rest LOW in her lap (second beta-test fix: 0.20/0.23 still read as
  // "hands up" near her waist). Sitting seat is 0.10*scale; hips are just above
  // it, so +0.05..+0.08 puts the palms on her lap, forward over the knees.
  const pageL = hipP.clone().add(new THREE.Vector3(0.08 * scale, 0.055 * scale, 0.22 * scale));
  const writeR = hipP.clone().add(new THREE.Vector3(-0.04 * scale, 0.075 * scale, 0.21 * scale));
  poseIkArm(st, rig, 'left', pageL, new THREE.Vector3(0.45, -0.8, -0.35), { handDir: new THREE.Vector3(-0.2, -0.55, 0.65) });
  poseIkArm(st, rig, 'right', writeR, new THREE.Vector3(-0.4, -0.8, -0.4), { handDir: new THREE.Vector3(0.25, -0.6, 0.5) });
  poseCurlFingers(st, rig, 'left', 0.45, 0.2);
  poseCurlFingers(st, rig, 'right', 0.7, 0.4);
}

// ---------------------------------------------------------------------------
// Hit-testing + pointer interaction
//   Transparent window areas must pass clicks through to whatever is behind
//   her, while opaque avatar pixels receive clicks (drag) and right-clicks
//   (context menu).
// ---------------------------------------------------------------------------
const pointer = { x: -1, y: -1, inside: false, moved: false };
let interactive = false;
let dragging = false;
let dragPointerId = null;
const pixel = new Uint8Array(4);

function notePointer(e) {
  if (dragging) return;
  pointer.x = e.clientX;
  pointer.y = e.clientY;
  pointer.inside = true;
  pointer.moved = true;
}

window.addEventListener('pointermove', notePointer, { passive: true });
window.addEventListener('mousemove', notePointer, { passive: true });
window.addEventListener('pointerdown', () => { pointer.moved = true; }, { passive: true });
window.addEventListener('blur', () => {
  // If focus is lost mid-drag, make sure we don't get stuck dragging.
  if (dragging) endDrag();
});
document.addEventListener('mouseleave', () => {
  if (dragging) return;
  pointer.inside = false;
  pointer.moved = true;
});
window.addEventListener('pointerout', (e) => {
  if (dragging) return;
  if (!e.relatedTarget) {
    pointer.inside = false;
    pointer.moved = true;
  }
});

function alphaAt(x, y) {
  // Canvas drawing-buffer pixel coordinates (origin bottom-left).
  const dpr = renderer.getPixelRatio();
  const cssH = canvas.clientHeight || 1;
  const bw = gl.drawingBufferWidth;
  const bh = gl.drawingBufferHeight;
  const px = Math.round(x * dpr);
  const py = Math.round((cssH - y) * dpr);
  if (px < 0 || py < 0 || px >= bw || py >= bh) return 0;

  const steps = [-HIT_RADIUS, 0, HIT_RADIUS];
  let best = 0;
  for (const oy of steps) {
    for (const ox of steps) {
      const sx = px + ox;
      const sy = py + oy;
      if (sx < 0 || sy < 0 || sx >= bw || sy >= bh) continue;
      gl.readPixels(sx, sy, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      if (pixel[3] > best) best = pixel[3];
      if (best > 32) return best;
    }
  }
  return best;
}

function updatePointerInteractivity() {
  if (!pointer.moved || dragging) return;
  pointer.moved = false;
  let hit = false;
  if (pointer.inside) {
    hit = ready && alphaAt(pointer.x, pointer.y) > 16;
  }
  if (hit !== interactive) {
    interactive = hit;
    if (desktop) desktop.setInteractive(hit);
  }
  updateHandHover();
}

function startDrag(e) {
  if (e.button !== 0 || dragging) return;
  // Only the avatar itself is draggable (it's the only thing on screen).
  // interactive was set by the frame hit-test, so no alpha sample is needed here.
  if (!interactive) return;
  // Desk props and roommates are clickable: the lamp cycles Lighting, a pet
  // gets a little hop - neither should start a window drag.
  const deskHit = pickDeskObject(e.clientX, e.clientY);
  if (deskHit) {
    e.preventDefault();
    handleDeskPick(deskHit);
    return;
  }
  e.preventDefault();
  // A quick, nearly-still tap on her head is a head pat (decided on pointerup).
  patCandidate = headHit(e.clientX, e.clientY) ? { t: performance.now(), x: e.clientX, y: e.clientY } : null;
  // Orbiting mode: grabbing one of her hands (or her head) turns/tilts her
  // instead of moving the window. Dragging anywhere else moves the window.
  const hand = orbitMode && handAt(e.clientX, e.clientY);
  const head = !hand && orbitMode && headAt(e.clientX, e.clientY);
  const useOrbit = !!(hand || head);
  dragging = true;
  orbitDragKind = head ? 'head' : (useOrbit ? 'hand' : null);
  dragPointerId = e.pointerId;
  try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
  if (useOrbit) {
    orbitDragX = e.clientX;
    orbitDragY = e.clientY;
    handHover = false;
    document.body.classList.remove('orbit-hand');
    document.body.classList.add('orbit-dragging');
    log('orbit drag start (' + (head ? 'head' : 'hand') + ') yaw ' + Math.round(orbitYaw * 180 / Math.PI) + ' deg, head yaw ' + Math.round(headYaw * 180 / Math.PI) + ' deg');
  } else {
    document.body.classList.add('dragging');
    if (desktop) desktop.dragStart();
  }
}

function moveDrag(e) {
  if (!dragging || !orbitDragKind) return;
  pointer.x = e.clientX;
  pointer.y = e.clientY;
  const dx = e.clientX - orbitDragX;
  const dy = e.clientY - orbitDragY;
  orbitDragX = e.clientX;
  orbitDragY = e.clientY;
  if (orbitDragKind === 'hand') {
    if (!dx) return;
    // Dragging right turns her toward the right; a full window width is a half turn.
    const width = Math.max(1, canvas.clientWidth);
    orbitTargetYaw += dx * (Math.PI / width);
  } else {
    // Head drag: horizontal = turn her left/right, vertical = tilt up/down.
    // Human neck limits are applied to the target.
    const width = Math.max(1, canvas.clientWidth);
    const sens = 2.1 / width;
    const c = clampHeadRotation(headTargetYaw + dx * sens, headTargetPitch + dy * sens);
    headTargetYaw = c[0];
    headTargetPitch = c[1];
  }
}

function endDrag(e) {
  if (!dragging) return;
  dragging = false;
  const wasKind = orbitDragKind;
  const cand = patCandidate;
  patCandidate = null;
  orbitDragKind = null;
  document.body.classList.remove('dragging', 'orbit-dragging');
  try { if (dragPointerId != null) canvas.releasePointerCapture(dragPointerId); } catch (err) {}
  dragPointerId = null;
  if (wasKind === 'hand') {
    if (desktop && desktop.setOrbitYaw) desktop.setOrbitYaw(orbitTargetYaw);
    log('orbit drag end (yaw ' + Math.round(orbitTargetYaw * 180 / Math.PI) + ' deg)');
  } else if (wasKind === 'head') {
    if (desktop && desktop.setHeadRotation) desktop.setHeadRotation(headTargetYaw, headTargetPitch);
    log('head drag end (yaw ' + Math.round(headTargetYaw * 180 / Math.PI) + ' deg, pitch ' + Math.round(headTargetPitch * 180 / Math.PI) + ' deg)');
  } else if (desktop) {
    desktop.dragEnd();
  }
  // Head pat: a quick, nearly-still tap on her head (not a hand grab, not a
  // drag). pointercancel/lostpointercapture arrive without an event and so
  // never count as a pat.
  if (cand && e && typeof e.clientX === 'number' && wasKind !== 'hand') {
    const dx = e.clientX - cand.x;
    const dy = e.clientY - cand.y;
    if (dx * dx + dy * dy <= 64 && performance.now() - cand.t <= 450) reactToPat({ touch: true });
  }
  // Re-evaluate hover so clicks pass through as soon as the cursor leaves her.
  pointer.moved = true;
}

canvas.addEventListener('pointerdown', startDrag);
window.addEventListener('pointermove', moveDrag, { passive: true });
window.addEventListener('pointerup', (e) => { if (dragging && e.button === 0) endDrag(e); });
window.addEventListener('pointercancel', () => { if (dragging) endDrag(); });
canvas.addEventListener('lostpointercapture', () => { if (dragging) endDrag(); });

window.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  if (dragging) return;
  const hit = alphaAt(e.clientX, e.clientY) > 16 || interactive;
  if (hit && desktop) desktop.showMenu();
});

// Custom size: when "Custom" is on in the Size menu, Ctrl + mouse wheel over
// Lily nudges the window size in fine 2% increments (up = bigger, down =
// smaller). The main process ignores these while Custom is off.
let wheelAccum = 0;
window.addEventListener('wheel', (e) => {
  if (!e.ctrlKey || !desktop || !desktop.customScale) return;
  e.preventDefault();
  wheelAccum += e.deltaY;
  const threshold = 80;
  let steps = 0;
  while (wheelAccum <= -threshold) { steps += 1; wheelAccum += threshold; }
  while (wheelAccum >= threshold) { steps -= 1; wheelAccum -= threshold; }
  if (steps) desktop.customScale(steps);
}, { passive: false });

// Keyboard shortcuts (when Lily has focus): Ctrl+Plus / Ctrl+Minus / Ctrl+0.
window.addEventListener('keydown', (e) => {
  if (!e.ctrlKey || !desktop || !desktop.shortcut) return;
  if (e.key === '+' || e.key === '=') { e.preventDefault(); desktop.shortcut('bigger'); }
  else if (e.key === '-') { e.preventDefault(); desktop.shortcut('smaller'); }
  else if (e.key === '0') { e.preventDefault(); desktop.shortcut('reset-scale'); }
});
