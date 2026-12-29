// "Rain on the window" — procedural desk ambience. Everything is synthesized
// live in the browser with WebAudio / plain JS DSP: no audio files, no
// downloads, no network, works offline.
//
// Layers (v3, second beta-test pass):
//   rain  Rain on glass        filtered noise + slow breathing lowpass
//   wind  Wind                 low warm wash + occasional soft gusts
//   lofi  Lo-fi radio          a 3-track generative lo-fi playlist (each track
//                              ~40 s, rendered lazily, cycles A -> B -> C):
//                              electric-piano chords, melody, soft bass,
//                              boom-bap drums, vinyl dust, warm lowpass
//   fire  Fireplace            crackling embers + warm low roar (the old
//                              "Café murmur" chatter was retired: it sounded
//                              like villagers from a cozy game, not a café)
//
// The Hangout rooms keep their own lightweight per-room ambience copy.

export const AMBIENCE_LAYERS = [
  ['rain', 'Rain on glass'],
  ['wind', 'Wind'],
  ['lofi', 'Lo-fi radio'],
  ['fire', 'Fireplace'],
];

export const AMBIENCE_PRESETS = [
  { id: 'off', name: 'Off', mix: { rain: 0, wind: 0, lofi: 0, fire: 0 } },
  { id: 'rain', name: 'Rain on the window', mix: { rain: 0.85, wind: 0.12, lofi: 0.35, fire: 0 } },
  // Cozy night: less wind, more lo-fi radio, a touch of fireplace for warmth.
  { id: 'cozy', name: 'Cozy night', mix: { rain: 0.08, wind: 0.22, lofi: 0.70, fire: 0.18 } },
  { id: 'fireside', name: 'Fireside', mix: { rain: 0.08, wind: 0.05, lofi: 0.25, fire: 0.85 } },
];

// Three different little lo-fi tunes so the radio doesn't drive anyone insane.
export const LOFI_TRACKS = [
  {
    name: 'Rainy Window',
    bpm: 72,
    seed: 20261229,
    swing: 0.085,
    chords: [
      [53, 57, 60, 64, 67], // Fmaj9
      [52, 55, 59, 62, 66], // Em9
      [50, 53, 57, 60, 64], // Dm9
      [48, 52, 55, 59, 62], // Cmaj9
    ],
    roots: [41, 40, 38, 36],
  },
  {
    name: 'Late Study',
    bpm: 66,
    seed: 771029,
    swing: 0.1,
    chords: [
      [57, 60, 64, 67, 71], // Am9
      [53, 57, 60, 64, 67], // Fmaj9
      [48, 52, 55, 59, 62], // Cmaj9
      [52, 55, 59, 62, 66], // Em9
    ],
    roots: [45, 41, 36, 40],
  },
  {
    name: 'Slow Sunday',
    bpm: 76,
    seed: 424242,
    swing: 0.07,
    chords: [
      [50, 53, 57, 60, 64], // Dm9
      [46, 50, 53, 57, 60], // Bbmaj9
      [41, 45, 48, 52, 55], // Fmaj9
      [43, 46, 50, 53, 57], // Gm9
    ],
    roots: [38, 34, 41, 43],
  },
];

const TAU = Math.PI * 2;
const clamp01 = (v) => Math.max(0, Math.min(1, Number(v) || 0));

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeNoiseBuffer(ctx, seconds, brown) {
  const len = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      if (brown) {
        last = (last + 0.02 * white) / 1.02;
        data[i] = last * 3.5;
      } else {
        data[i] = white;
      }
    }
  }
  return buf;
}

// ---------------------------------------------------------------------------
// Lo-fi radio: a small generative track rendered to a stereo buffer. Each
// track is 12 bars (three passes over a 4-bar progression) with a little
// melody / drum variation between passes so it feels like a song, not a
// 13-second ringtone. Pure JS DSP (no WebAudio nodes) so it can be tested in
// Node too. Returns { L, R, seconds, track, name }.
// ---------------------------------------------------------------------------
export function synthLofi(sampleRate, trackIndex = 0) {
  // Render at 22.05 kHz (plenty for a 3.6 kHz low-passed lo-fi bed; WebAudio
  // resamples it up when playing) so first-click generation stays ~1 s.
  const sr = Math.min(22050, sampleRate || 44100);
  const idx = ((Math.floor(Number(trackIndex) || 0) % LOFI_TRACKS.length) + LOFI_TRACKS.length) % LOFI_TRACKS.length;
  const def = LOFI_TRACKS[idx];
  const bpm = def.bpm;
  const beat = 60 / bpm;
  const bars = 12;
  const seconds = bars * 4 * beat; // ~38-44 s per track
  const len = Math.round(seconds * sr);
  const L = new Float32Array(len);
  const R = new Float32Array(len);
  const rnd = makeRng(def.seed);
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
  const add = (i, l, r) => {
    let k = i % len;
    if (k < 0) k += len;
    L[k] += l;
    R[k] += r;
  };

  // Electric-piano-ish note: sine + decaying tine partials, soft attack.
  const epNote = (tStart, midi, durBeats, amp, pan) => {
    const f = mtof(midi);
    const dur = durBeats * beat;
    const ring = Math.min(dur, 2.4) + 0.7;
    const i0 = Math.floor(tStart * sr);
    const n = Math.floor(ring * sr);
    const pL = Math.cos(((pan || 0) + 1) * Math.PI / 4);
    const pR = Math.sin(((pan || 0) + 1) * Math.PI / 4);
    const det = 1 + (rnd() - 0.5) * 0.0022;
    const wBase = TAU * f * det / sr;
    for (let k = 0; k < n; k++) {
      const t = k / sr;
      const att = Math.min(1, t / 0.014);
      let env = Math.exp(-t * 1.05);
      if (t > dur) env *= Math.exp(-(t - dur) * 7);
      env *= att;
      // slow tremolo + gentle pitch wobble (tape feel)
      const wob = 1 + 0.0022 * Math.sin(TAU * 0.55 * t);
      let ph = wBase * wob * k;
      const s = (Math.sin(ph)
        + 0.32 * Math.sin(2 * ph) * Math.exp(-t * 2.4)
        + 0.12 * Math.sin(3 * ph) * Math.exp(-t * 5)
        + 0.07 * Math.sin(4.02 * ph) * Math.exp(-t * 11)) * env * amp;
      add(i0 + k, s * pL, s * pR);
    }
  };

  const bassNote = (tStart, midi, durBeats, amp) => {
    const f = mtof(midi);
    const dur = durBeats * beat;
    const i0 = Math.floor(tStart * sr);
    const n = Math.floor((dur + 0.35) * sr);
    const w = TAU * f / sr;
    for (let k = 0; k < n; k++) {
      const t = k / sr;
      let env = Math.min(1, t / 0.018) * (0.4 + 0.6 * Math.exp(-t * 2.0));
      if (t > dur) env *= Math.exp(-(t - dur) * 10);
      const s = (Math.sin(w * k) + 0.2 * Math.sin(2 * w * k)) * env * amp;
      add(i0 + k, s, s);
    }
  };

  const kick = (tStart, amp) => {
    const i0 = Math.floor(tStart * sr);
    const n = Math.floor(0.3 * sr);
    let phase = 0;
    for (let k = 0; k < n; k++) {
      const t = k / sr;
      const f = 46 + 95 * Math.exp(-t * 34);
      phase += TAU * f / sr;
      const env = Math.exp(-t * 13) * Math.min(1, t / 0.002);
      const s = Math.sin(phase) * env * amp;
      add(i0 + k, s, s);
    }
  };

  const snare = (tStart, amp) => {
    const i0 = Math.floor(tStart * sr);
    const n = Math.floor(0.17 * sr);
    let prev = 0;
    for (let k = 0; k < n; k++) {
      const t = k / sr;
      const env = Math.exp(-t * 30) * Math.min(1, t / 0.002);
      const w = rnd() * 2 - 1;
      const hp = w - prev * 0.82;
      prev = w;
      const body = Math.sin(TAU * 180 * t) * Math.exp(-t * 38) * 0.45;
      const s = (hp * 0.55 + body) * env * amp;
      add(i0 + k, s * 0.95, s);
    }
  };

  const hat = (tStart, amp) => {
    const i0 = Math.floor(tStart * sr);
    const n = Math.floor(0.055 * sr);
    for (let k = 0; k < n; k++) {
      const t = k / sr;
      const s = (rnd() * 2 - 1) * Math.exp(-t * 90) * amp;
      add(i0 + k, s * 0.9, s);
    }
  };

  const chords = def.chords;
  const roots = def.roots;

  for (let b = 0; b < bars; b++) {
    const t0 = b * 4 * beat;
    const chord = chords[b % 4];
    const root = roots[b % 4];
    const rep = Math.floor(b / 4); // 0, 1, 2: three passes with variation
    const strumAmp = rep === 0 ? 1 : rep === 1 ? 0.94 : 1.04;
    // Struck/strummed e-piano chord on beat 1 (humanized).
    for (let nIdx = 0; nIdx < chord.length; nIdx++) {
      const strum = nIdx * 0.016 + (rnd() - 0.5) * 0.007;
      epNote(t0 + strum, chord[nIdx], 3.4, (nIdx === 0 ? 0.075 : 0.062) * strumAmp, (nIdx - 2) * 0.22);
    }
    // Soft melody / echo notes on beats 3 and 4& (chord tones, octave up),
    // with a different note picked on each pass so the tune evolves.
    const melA = chord[(b + rep) % 5] + 12;
    const melB = chord[(b + rep + 2) % 5] + 12;
    epNote(t0 + 2 * beat + (rnd() - 0.5) * 0.012, melA, 1.7, 0.036, (b % 2) ? -0.25 : 0.25);
    epNote(t0 + 3.5 * beat + (rnd() - 0.5) * 0.012, melB, 1.2, 0.03, (b % 2) ? 0.3 : -0.2);
    if (rep === 2) {
      // Third pass gets a little extra answer note.
      epNote(t0 + 1.5 * beat + (rnd() - 0.5) * 0.012, chord[(b + 1) % 5] + 12, 0.9, 0.024, (b % 2) ? 0.22 : -0.22);
    }
    // Round bass: root on 1, fifth-ish pickup on 3&.
    bassNote(t0, root, 1.8, 0.17);
    bassNote(t0 + 2.5 * beat, root + 7, 1.15, 0.115);
    // Boom-bap drums.
    kick(t0, 0.36);
    kick(t0 + 2 * beat, 0.31);
    if (b % 2 === 1 || rep === 2) kick(t0 + 2.75 * beat, 0.15);
    snare(t0 + 1 * beat, 0.125);
    snare(t0 + 3 * beat, 0.125);
    if (rep === 2 && b === bars - 1) snare(t0 + 3.5 * beat, 0.075); // end-of-phrase ghost
    for (let h = 0; h < 8; h++) {
      if (h === 7 && b % 2 === 0 && rep !== 2) continue;
      const swing = (h % 2 === 0) ? 0 : def.swing * beat;
      const a = ((h % 2 === 0) ? 0.03 : 0.018) * (0.8 + rnd() * 0.5);
      hat(t0 + h * 0.5 * beat + swing + (rnd() - 0.5) * 0.006, a);
    }
    if (rep >= 1) {
      // Extra swung 16th ghost hat for a bit more groove on later passes.
      hat(t0 + 1.75 * beat + (rnd() - 0.5) * 0.006, 0.013);
      hat(t0 + 3.25 * beat + (rnd() - 0.5) * 0.006, 0.011);
    }
  }

  // Vinyl dust + soft tape hiss.
  for (let k = 0; k < len; k++) {
    const hiss = (rnd() * 2 - 1) * 0.0045;
    add(k, hiss * 0.8, hiss);
  }
  for (let p = 0; p < Math.floor(seconds * 16); p++) {
    const at = Math.floor(rnd() * len);
    const amp = 0.012 + rnd() * 0.03;
    const decay = 12 + rnd() * 30;
    const popLen = Math.floor(decay * 6);
    for (let j = 0; j < popLen; j++) {
      const s = (rnd() * 2 - 1) * Math.exp(-j / decay) * amp;
      add(at + j, s, s * 0.6);
    }
  }

  // Gentle lowpass (lofi warmth) + soft normalise so layers stay balanced.
  const a = 1 - Math.exp(-TAU * 3600 / sr);
  let yL = 0, yR = 0, peak = 0;
  for (let k = 0; k < len; k++) {
    yL += a * (L[k] - yL); L[k] = yL;
    yR += a * (R[k] - yR); R[k] = yR;
    const al = Math.abs(L[k]), ar = Math.abs(R[k]);
    if (al > peak) peak = al;
    if (ar > peak) peak = ar;
  }
  const g = peak > 0 ? 0.62 / peak : 1;
  for (let k = 0; k < len; k++) { L[k] *= g; R[k] *= g; }
  // Tiny edge fades so moving between tracks never clicks.
  const fade = Math.min(Math.floor(len / 4), Math.floor(0.02 * sr));
  for (let k = 0; k < fade; k++) {
    const e = k / fade;
    L[k] *= e; R[k] *= e;
    L[len - 1 - k] *= e; R[len - 1 - k] *= e;
  }
  return { L, R, seconds, track: idx, name: def.name, sampleRate: sr };
}

// ---------------------------------------------------------------------------
// Fireplace: crackling embers + a warm low roar. Replaces the old Café murmur
// chatter layer (it was cute, but it sounded like game villagers gossiping).
// Pure JS DSP, ~12 s loopable bed, generated once into an AudioBuffer.
// ---------------------------------------------------------------------------
export function synthFire(sampleRate) {
  const sr = sampleRate || 44100;
  const seconds = 12;
  const len = Math.round(seconds * sr);
  const L = new Float32Array(len);
  const R = new Float32Array(len);
  const rnd = makeRng(880123);
  const add = (i, l, r) => {
    let k = i % len;
    if (k < 0) k += len;
    L[k] += l;
    R[k] += r;
  };

  // Warm low roar: brown-ish noise through a small lowpass, gently breathing.
  let bL = 0, bR = 0, lpL = 0, lpR = 0;
  const lpA = 1 - Math.exp(-TAU * 240 / sr);
  for (let k = 0; k < len; k++) {
    const wL = rnd() * 2 - 1;
    const wR = rnd() * 2 - 1;
    bL = (bL + 0.02 * wL) / 1.02;
    bR = (bR + 0.02 * wR) / 1.02;
    lpL += lpA * (bL * 3.2 - lpL);
    lpR += lpA * (bR * 3.2 - lpR);
    // Integer number of cycles across the loop -> seamless edge.
    const breathe = 0.8 + 0.2 * Math.sin((k / len) * TAU * 3);
    const hiss = (rnd() * 2 - 1) * 0.0016;
    L[k] += lpL * 0.34 * breathe + hiss;
    R[k] += lpR * 0.34 * breathe + hiss;
  }

  // Ember pops: short noisy ticks with a little body resonance, random pan.
  const pop = (at, amp, decaySec, f) => {
    const n = Math.floor(decaySec * sr);
    if (n < 2) return;
    const pan = rnd() * 2 - 1;
    const pL = Math.cos((pan + 1) * Math.PI / 4);
    const pR = Math.sin((pan + 1) * Math.PI / 4);
    let prev = 0;
    for (let j = 0; j < n; j++) {
      const w = rnd() * 2 - 1;
      const hp = w - prev * 0.78;
      prev = w;
      const env = Math.exp(-j / (n * 0.32)) * Math.min(1, j / 12);
      const body = Math.sin(TAU * f * j / sr) * Math.exp(-j / (n * 0.16)) * 0.45;
      const s = (hp * 0.65 + body) * env * amp;
      add(at + j, s * pL, s * pR);
    }
  };

  const popCount = Math.floor(seconds * 15);
  for (let p = 0; p < popCount; p++) {
    const at = Math.floor(rnd() * len);
    const amp = 0.05 + Math.pow(rnd(), 2) * 0.34;
    const decaySec = 0.003 + rnd() * 0.014;
    const f = 1400 + rnd() * 2800;
    pop(at, amp, decaySec, f);
  }
  // A few little snapping clusters (a knot in the wood catching).
  const clusters = Math.max(1, Math.floor(seconds * 0.9));
  for (let c = 0; c < clusters; c++) {
    const base = Math.floor(rnd() * len);
    const count = 3 + Math.floor(rnd() * 4);
    for (let q = 0; q < count; q++) {
      const off = Math.floor(rnd() * 0.14 * sr);
      pop(base + off, 0.06 + rnd() * 0.16, 0.003 + rnd() * 0.007, 1800 + rnd() * 2400);
    }
  }

  // Gentle muffle on the extreme highs + normalize to a cozy bed level.
  const a = 1 - Math.exp(-TAU * 5200 / sr);
  let yL = 0, yR = 0, peak = 0;
  for (let k = 0; k < len; k++) {
    yL += a * (L[k] - yL); L[k] = yL;
    yR += a * (R[k] - yR); R[k] = yR;
    const al = Math.abs(L[k]), ar = Math.abs(R[k]);
    if (al > peak) peak = al;
    if (ar > peak) peak = ar;
  }
  const g = peak > 0 ? 0.5 / peak : 1;
  for (let k = 0; k < len; k++) { L[k] *= g; R[k] *= g; }
  return { L, R, seconds };
}

function floatBufferToAudio(ctx, synth) {
  const data = synth(ctx.sampleRate);
  const buf = ctx.createBuffer(2, data.L.length, data.sampleRate || ctx.sampleRate);
  buf.copyToChannel(data.L, 0);
  buf.copyToChannel(data.R, 1);
  return buf;
}

export function createAmbienceEngine() {
  let ctx = null;
  let master = null;
  let layers = null;
  let burstBuffer = null;
  let gustTimer = null;
  let disposed = false;
  const state = {
    version: 3,
    enabled: false,
    preset: 'rain',
    mix: { rain: 0.85, wind: 0.12, lofi: 0.35, fire: 0 },
    volume: 0.5,
    lofiTrack: null,
  };
  const lofiPlayer = { buffers: [], current: -1, src: null, timers: [] };

  function noiseSource(buffer, loop = true) {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = loop;
    return src;
  }

  function lfo(freq, depth, target) {
    const osc = ctx.createOscillator();
    osc.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.value = depth;
    osc.connect(g).connect(target);
    osc.start();
  }

  function playLofiTrack(idx) {
    if (!ctx || !layers) return;
    const n = LOFI_TRACKS.length;
    const k = ((idx % n) + n) % n;
    const buf = lofiPlayer.buffers[k];
    if (!buf) return;
    if (lofiPlayer.src) {
      try { lofiPlayer.src.onended = null; lofiPlayer.src.stop(); } catch (e) {}
      try { lofiPlayer.src.disconnect(); } catch (e) {}
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(layers.lofi);
    lofiPlayer.src = src;
    lofiPlayer.current = k;
    state.lofiTrack = { index: k, name: LOFI_TRACKS[k].name };
    src.onended = () => {
      if (disposed) return;
      const next = (k + 1) % n;
      if (lofiPlayer.buffers[next]) playLofiTrack(next);
      else playLofiTrack(k);
    };
    try { src.start(); } catch (e) {}
  }

  // Render the remaining playlist tracks later while track 1 is playing, so
  // the first ambience click stays snappy (~1 s) and doesn't jank the first
  // few seconds. (Track 1 is ~38-44 s, plenty of time.)
  function scheduleLofiRest() {
    for (let k = 1; k < LOFI_TRACKS.length; k++) {
      if (lofiPlayer.buffers[k] || lofiPlayer.timers[k]) continue;
      lofiPlayer.timers[k] = setTimeout(() => {
        lofiPlayer.timers[k] = null;
        if (disposed || !ctx || lofiPlayer.buffers[k] || !state.enabled) return;
        try {
          lofiPlayer.buffers[k] = floatBufferToAudio(ctx, (sr) => synthLofi(sr, k));
        } catch (e) { /* track stays unavailable; the playlist skips it */ }
      }, 7000 + (k - 1) * 8000);
    }
  }

  function build() {
    if (ctx) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try { ctx = new AC({ latencyHint: 'playback' }); } catch (e) { try { ctx = new AC(); } catch (e2) { ctx = null; } }
    if (!ctx) return false;

    master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);

    const white = makeNoiseBuffer(ctx, 4, false);
    const brown = makeNoiseBuffer(ctx, 4, true);
    burstBuffer = makeNoiseBuffer(ctx, 0.07, false);

    const mk = () => { const g = ctx.createGain(); g.gain.value = 0; g.connect(master); return g; };
    const out = { rain: mk(), wind: mk(), lofi: mk(), fire: mk() };
    layers = out;

    // --- rain: bright hiss shaped into soft glass-taps; slow LFOs breathe it.
    const rainSrc = noiseSource(white);
    const rainHP = ctx.createBiquadFilter(); rainHP.type = 'highpass'; rainHP.frequency.value = 480;
    const rainLP = ctx.createBiquadFilter(); rainLP.type = 'lowpass'; rainLP.frequency.value = 4800; rainLP.Q.value = 0.4;
    const rainTone = ctx.createGain(); rainTone.gain.value = 0.55;
    lfo(0.09, 1100, rainLP.frequency);
    lfo(0.13, 0.08, rainTone.gain);
    rainSrc.connect(rainHP).connect(rainLP).connect(rainTone).connect(out.rain);
    rainSrc.start();
    const rainLow = noiseSource(brown);
    const rainLowLP = ctx.createBiquadFilter(); rainLowLP.type = 'lowpass'; rainLowLP.frequency.value = 420;
    const rainLowG = ctx.createGain(); rainLowG.gain.value = 0.22;
    rainLow.connect(rainLowLP).connect(rainLowG).connect(out.rain);
    rainLow.start();

    // --- wind: low warm wash with slow swell + occasional softer gusts.
    const windSrc = noiseSource(brown);
    const windLP = ctx.createBiquadFilter(); windLP.type = 'lowpass'; windLP.frequency.value = 520; windLP.Q.value = 0.5;
    const windG = ctx.createGain(); windG.gain.value = 0.6;
    lfo(0.31, 0.1, windG.gain);
    lfo(0.07, 190, windLP.frequency);
    windSrc.connect(windLP).connect(windG).connect(out.wind);
    windSrc.start();

    // --- lo-fi radio: 3-track generative playlist (first track now, rest soon).
    try {
      if (!lofiPlayer.buffers[0]) lofiPlayer.buffers[0] = floatBufferToAudio(ctx, (sr) => synthLofi(sr, 0));
      playLofiTrack(0);
      scheduleLofiRest();
    } catch (e) { /* synth failed: layer stays silent, other layers still work */ }

    // --- fireplace: crackling embers + warm low roar loop.
    try {
      const fireSrc = noiseSource(floatBufferToAudio(ctx, synthFire));
      const fireG = ctx.createGain(); fireG.gain.value = 0.95;
      fireSrc.connect(fireG).connect(out.fire);
      fireSrc.start();
    } catch (e) { /* synth failed: layer stays silent */ }

    apply();
    return true;
  }

  function mixSum() {
    return Object.values(state.mix).reduce((a, b) => a + (Number(b) || 0), 0);
  }

  function apply() {
    if (!ctx) return;
    const anyMix = state.enabled && mixSum() > 0.02;
    const now = ctx.currentTime;
    const target = anyMix ? state.volume * 0.85 : 0;
    try { master.gain.cancelScheduledValues(now); } catch (e) {}
    master.gain.setTargetAtTime(target, now, anyMix ? 0.35 : 0.2);
    if (layers) {
      for (const key of Object.keys(layers)) {
        const v = state.enabled ? clamp01(state.mix[key]) : 0;
        const g = layers[key].gain;
        try { g.cancelScheduledValues(now); } catch (e) {}
        g.setTargetAtTime(v, now, 0.25);
      }
    }
    if (anyMix) {
      if (ctx.state === 'suspended') { ctx.resume().catch(() => {}); }
      startGusts();
    }
  }

  function gust() {
    if (!ctx || !layers || !state.enabled || state.mix.wind < 0.02) return;
    try {
      const src = noiseSource(burstBuffer, false);
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 700 + Math.random() * 1500; bp.Q.value = 1.4;
      const g = ctx.createGain();
      const t = ctx.currentTime;
      const peak = (0.05 + Math.random() * 0.16) * Math.max(0.25, state.mix.wind);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16 + Math.random() * 0.1);
      src.connect(bp).connect(g).connect(layers.wind);
      src.start(t);
      src.stop(t + 0.32);
    } catch (e) { /* a missed gust is nothing */ }
  }

  function startGusts() {
    if (gustTimer || disposed) return;
    const tick = () => {
      gustTimer = null;
      if (disposed || !ctx) return;
      if (state.enabled && state.mix.wind > 0.02 && ctx.state === 'running') gust();
      gustTimer = setTimeout(tick, 140 + Math.random() * 520);
    };
    gustTimer = setTimeout(tick, 250);
  }

  const api = {
    // Presets: off | rain | cozy | fireside (or 'custom' after editing a slider)
    setPreset(id) {
      const p = AMBIENCE_PRESETS.find((x) => x.id === id);
      if (!p) return api.getState();
      state.preset = p.id;
      state.mix = { ...p.mix };
      state.enabled = p.id !== 'off';
      if (state.enabled) { if (build()) { apply(); scheduleLofiRest(); } else state.enabled = false; }
      else apply();
      return api.getState();
    },
    setEnabled(on) {
      state.enabled = !!on;
      if (state.enabled) { if (build()) { apply(); scheduleLofiRest(); } else state.enabled = false; }
      else apply();
      return api.getState();
    },
    setVolume(v) {
      state.volume = clamp01(v);
      apply();
      return api.getState();
    },
    setLayer(layer, v) {
      if (!Object.prototype.hasOwnProperty.call(state.mix, layer)) return api.getState();
      state.mix[layer] = clamp01(v);
      state.preset = 'custom';
      state.enabled = mixSum() > 0.02;
      if (state.enabled) { if (build()) { apply(); scheduleLofiRest(); } } else apply();
      return api.getState();
    },
    getState() {
      return {
        version: 3,
        enabled: state.enabled,
        preset: state.preset,
        mix: { ...state.mix },
        volume: state.volume,
        lofiTrack: state.lofiTrack ? { ...state.lofiTrack } : null,
        lofiTracks: LOFI_TRACKS.length,
      };
    },
    dispose() {
      disposed = true;
      if (gustTimer) { clearTimeout(gustTimer); gustTimer = null; }
      for (const t of lofiPlayer.timers) { if (t) clearTimeout(t); }
      lofiPlayer.timers = [];
      if (lofiPlayer.src) { try { lofiPlayer.src.onended = null; lofiPlayer.src.stop(); } catch (e) {} lofiPlayer.src = null; }
      try { if (ctx) ctx.close(); } catch (e) {}
      ctx = null; layers = null; master = null;
    },
  };
  return api;
}
