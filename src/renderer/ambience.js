// "Rain on the window" — procedural desk ambience. Everything is synthesized
// live in the browser with WebAudio / plain JS DSP: no audio files, no
// downloads, no network, works offline.
//
// Layers (v2, after beta-test feedback):
//   rain  Rain on glass        filtered noise + slow breathing lowpass
//   wind  Wind                 low warm wash + occasional soft gusts
//   lofi  Lo-fi radio          a tiny generative lo-fi track (electric-piano
//                              chords, soft bass, boom-bap drums, vinyl dust)
//                              rendered once into a seamless 4-bar loop
//   cafe  Café murmur          formant-synthesized background chatter (several
//                              distant "voices" babbling in syllables)
//
// The Hangout rooms keep their own lightweight per-room amobience copy.

export const AMBIENCE_LAYERS = [
  ['rain', 'Rain on glass'],
  ['wind', 'Wind'],
  ['lofi', 'Lo-fi radio'],
  ['cafe', 'Café murmur'],
];

export const AMBIENCE_PRESETS = [
  { id: 'off', name: 'Off', mix: { rain: 0, wind: 0, lofi: 0, cafe: 0 } },
  { id: 'rain', name: 'Rain on the window', mix: { rain: 0.85, wind: 0.12, lofi: 0.35, cafe: 0 } },
  { id: 'cozy', name: 'Cozy night', mix: { rain: 0.1, wind: 0.55, lofi: 0.45, cafe: 0 } },
  { id: 'cafe', name: 'Café murmur', mix: { rain: 0.15, wind: 0, lofi: 0.25, cafe: 0.75 } },
  { id: 'focus', name: 'Focus rain', mix: { rain: 0.7, wind: 0.1, lofi: 0.3, cafe: 0 } },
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
// Lo-fi radio: a small generative track rendered to a seamless stereo loop.
// 72 bpm, 4 bars: Fmaj7 | Em7 | Dm7 | Cmaj7. Electric-piano chords with a
// short melodic echo, round bass, soft boom-bap kick/snare, swung hats and
// vinyl crackle, all gently low-passed. Pure JS DSP (no WebAudio nodes) so it
// can be unit-tested in Node too.
// ---------------------------------------------------------------------------
export function synthLofi(sampleRate) {
  const sr = sampleRate || 44100;
  const bpm = 72;
  const beat = 60 / bpm;
  const bars = 4;
  const seconds = bars * 4 * beat; // ~13.33 s loop
  const len = Math.round(seconds * sr);
  const L = new Float32Array(len);
  const R = new Float32Array(len);
  const rnd = makeRng(20261229);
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

  const chords = [
    [53, 57, 60, 64, 67], // Fmaj9
    [52, 55, 59, 62, 66], // Em9
    [50, 53, 57, 60, 64], // Dm9
    [48, 52, 55, 59, 62], // Cmaj9
  ];
  const roots = [41, 40, 38, 36]; // F2, E2, D2, C2

  for (let b = 0; b < bars; b++) {
    const t0 = b * 4 * beat;
    const chord = chords[b];
    // Struck/strummed e-piano chord on beat 1 (humanized).
    for (let nIdx = 0; nIdx < chord.length; nIdx++) {
      const strum = nIdx * 0.016 + (rnd() - 0.5) * 0.007;
      epNote(t0 + strum, chord[nIdx], 3.4, nIdx === 0 ? 0.075 : 0.062, (nIdx - 2) * 0.22);
    }
    // Soft little melody / echo notes on beats 3 and 4& (top chord tones, octave up).
    epNote(t0 + 2 * beat + (rnd() - 0.5) * 0.012, chord[(b % 2) ? 3 : 2] + 12, 1.7, 0.036, (b % 2) ? -0.25 : 0.25);
    epNote(t0 + 3.5 * beat + (rnd() - 0.5) * 0.012, chord[(b % 2) ? 4 : 3] + 12, 1.2, 0.03, (b % 2) ? 0.3 : -0.2);
    // Round bass: root on 1, fifth-ish pickup on 3&.
    bassNote(t0, roots[b], 1.8, 0.17);
    bassNote(t0 + 2.5 * beat, roots[b] + 7, 1.15, 0.115);
    // Boom-bap drums.
    kick(t0, 0.36);
    kick(t0 + 2 * beat, 0.31);
    if (b % 2 === 1) kick(t0 + 2.75 * beat, 0.15);
    snare(t0 + 1 * beat, 0.125);
    snare(t0 + 3 * beat, 0.125);
    for (let h = 0; h < 8; h++) {
      if (h === 7 && b % 2 === 0) continue;
      const swing = (h % 2 === 0) ? 0 : 0.085 * beat;
      const a = ((h % 2 === 0) ? 0.03 : 0.018) * (0.8 + rnd() * 0.5);
      hat(t0 + h * 0.5 * beat + swing + (rnd() - 0.5) * 0.006, a);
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
  return { L, R, seconds };
}

// ---------------------------------------------------------------------------
// Café murmur: formant-synthesized background chatter — several distant
// "voices" producing syllable-shaped vowels (glottal-ish harmonics through two
// resonant formant filters), random pauses, stereo spread, room tone. Sounds
// like muffled people talking in the next room rather than rain.
// ---------------------------------------------------------------------------
export function synthCafe(sampleRate) {
  const sr = sampleRate || 44100;
  const seconds = 7;
  const len = Math.round(seconds * sr);
  const L = new Float32Array(len);
  const R = new Float32Array(len);
  const rnd = makeRng(424242);
  const add = (i, l, r) => {
    let k = i % len;
    if (k < 0) k += len;
    L[k] += l;
    R[k] += r;
  };
  const vowels = [[730, 1090], [530, 1840], [270, 2290], [570, 840], [300, 870], [660, 1720], [440, 1020], [640, 1190]];
  const speakers = [
    { f0: 110, pan: -0.55, amp: 0.55, rate: 4.0 },
    { f0: 138, pan: 0.38, amp: 0.6, rate: 4.6 },
    { f0: 162, pan: -0.22, amp: 0.45, rate: 4.3 },
    { f0: 202, pan: 0.62, amp: 0.4, rate: 4.9 },
    { f0: 94, pan: 0.08, amp: 0.5, rate: 3.7 },
  ];

  for (const sp of speakers) {
    let t = rnd() * 1.2;
    while (t < seconds) {
      // Breathing pauses between phrases.
      const pauseChance = 0.18 + (sp.rate > 4.4 ? 0.05 : 0);
      if (rnd() < pauseChance) { t += 0.25 + rnd() * 1.0; continue; }
      // A syllable (sometimes two quick ones in a row).
      const dur = 0.1 + rnd() * 0.16;
      const vowel = vowels[Math.floor(rnd() * vowels.length)];
      const f1s = vowel[0] * (0.85 + rnd() * 0.3);
      const f2s = vowel[1] * (0.85 + rnd() * 0.3);
      const f0s = sp.f0 * (0.88 + rnd() * 0.28);
      const glide = (rnd() - 0.5) * 0.16;
      const amp = sp.amp * (0.5 + rnd() * 0.55);
      const r1 = 0.94, c1 = 2 * r1 * Math.cos(TAU * f1s / sr), cr1 = r1 * r1;
      const r2 = 0.955, c2 = 2 * r2 * Math.cos(TAU * f2s / sr), cr2 = r2 * r2;
      let y1a = 0, y1b = 0, y2a = 0, y2b = 0;
      let phase = rnd() * TAU;
      const i0 = Math.floor(t * sr);
      const n = Math.floor(dur * sr);
      const pL = Math.cos((sp.pan + 1) * Math.PI / 4);
      const pR = Math.sin((sp.pan + 1) * Math.PI / 4);
      for (let k = 0; k < n; k++) {
        const u = k / n;
        const env = Math.pow(Math.sin(Math.PI * Math.min(1, u * 1.12)), 0.8);
        phase += TAU * f0s * (1 + glide * u) / sr;
        let src = 0;
        for (let h = 1; h <= 8; h++) src += Math.sin(h * phase) / Math.pow(h, 1.3);
        src = src * 0.32 + (rnd() * 2 - 1) * 0.05;
        const o1 = (1 - r1) * src + c1 * y1a - cr1 * y1b; y1b = y1a; y1a = o1;
        const o2 = (1 - r2) * src + c2 * y2a - cr2 * y2b; y2b = y2a; y2a = o2;
        const s = (o1 + o2 * 0.5) * env * amp;
        add(i0 + k, s * pL, s * pR);
      }
      t += dur + 0.02 + rnd() * 0.06;
    }
  }

  // Distant room tone.
  for (let k = 0; k < len; k++) {
    L[k] += (rnd() * 2 - 1) * 0.012;
    R[k] += (rnd() * 2 - 1) * 0.012;
  }
  // Muffle (lowpass ~3400 Hz) + normalize to a gentle bed.
  const a = 1 - Math.exp(-TAU * 3400 / sr);
  let yL = 0, yR = 0, peak = 0;
  for (let k = 0; k < len; k++) {
    yL += a * (L[k] - yL); L[k] = yL;
    yR += a * (R[k] - yR); R[k] = yR;
    const al = Math.abs(L[k]), ar = Math.abs(R[k]);
    if (al > peak) peak = al;
    if (ar > peak) peak = ar;
  }
  const g = peak > 0 ? 0.55 / peak : 1;
  for (let k = 0; k < len; k++) { L[k] *= g; R[k] *= g; }
  return { L, R, seconds };
}

function floatBufferToAudio(ctx, synth) {
  const data = synth(ctx.sampleRate);
  const buf = ctx.createBuffer(2, data.L.length, ctx.sampleRate);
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
    version: 2,
    enabled: false,
    preset: 'rain',
    mix: { rain: 0.85, wind: 0.12, lofi: 0.35, cafe: 0 },
    volume: 0.5,
  };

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
    const out = { rain: mk(), wind: mk(), lofi: mk(), cafe: mk() };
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
    const windG = ctx.createGain(); windG.gain.value = 0.7;
    lfo(0.31, 0.12, windG.gain);
    lfo(0.07, 190, windLP.frequency);
    windSrc.connect(windLP).connect(windG).connect(out.wind);
    windSrc.start();

    // --- lo-fi radio: a tiny generative track rendered once into a loop.
    try {
      const lofiSrc = noiseSource(floatBufferToAudio(ctx, synthLofi));
      const lofiG = ctx.createGain(); lofiG.gain.value = 0.9;
      lofiSrc.connect(lofiG).connect(out.lofi);
      lofiSrc.start();
    } catch (e) { /* synth failed: layer stays silent, other layers still work */ }

    // --- café murmur: synthesized background chatter loop.
    try {
      const cafeSrc = noiseSource(floatBufferToAudio(ctx, synthCafe));
      const cafeG = ctx.createGain(); cafeG.gain.value = 0.95;
      cafeSrc.connect(cafeG).connect(out.cafe);
      cafeSrc.start();
    } catch (e) { /* synth failed: layer stays silent */ }

    apply();
    return true;
  }

  function apply() {
    if (!ctx) return;
    const anyMix = state.enabled && (state.mix.rain + state.mix.wind + state.mix.lofi + state.mix.cafe) > 0.02;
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
    // Presets: off | rain | cozy | cafe | focus (or 'custom' after editing a slider)
    setPreset(id) {
      const p = AMBIENCE_PRESETS.find((x) => x.id === id);
      if (!p) return api.getState();
      state.preset = p.id;
      state.mix = { ...p.mix };
      state.enabled = p.id !== 'off';
      if (state.enabled) { if (build()) apply(); else state.enabled = false; }
      else apply();
      return api.getState();
    },
    setEnabled(on) {
      state.enabled = !!on;
      if (state.enabled) { if (build()) apply(); else state.enabled = false; }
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
      state.enabled = state.mix.rain + state.mix.wind + state.mix.lofi + state.mix.cafe > 0.02;
      if (state.enabled) { if (build()) apply(); } else apply();
      return api.getState();
    },
    getState() {
      return { version: 2, enabled: state.enabled, preset: state.preset, mix: { ...state.mix }, volume: state.volume };
    },
    dispose() {
      disposed = true;
      if (gustTimer) { clearTimeout(gustTimer); gustTimer = null; }
      try { if (ctx) ctx.close(); } catch (e) {}
      ctx = null; layers = null; master = null;
    },
  };
  return api;
}
