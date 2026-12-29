// "Rain on the window" — procedural desk ambience. Everything is synthesized
// in the browser with WebAudio (filtered noise + slow LFOs + tiny crackle
// pops): no audio files, no downloads, no network, works offline. The same
// tiny idea powers the Hangout rooms (each room picks a preset) and Focus
// Mode ("Focus rain" starts with the timer if the user opted in).

export const AMBIENCE_LAYERS = [
  ['rain', 'Rain on glass'],
  ['fire', 'Lamp crackle'],
  ['hum', 'Room hum'],
  ['cafe', 'Café murmur'],
];

export const AMBIENCE_PRESETS = [
  { id: 'off', name: 'Off', mix: { rain: 0, fire: 0, hum: 0, cafe: 0 } },
  { id: 'rain', name: 'Rain on the window', mix: { rain: 0.85, fire: 0, hum: 0.4, cafe: 0 } },
  { id: 'cozy', name: 'Cozy lamp', mix: { rain: 0.12, fire: 0.62, hum: 0.45, cafe: 0 } },
  { id: 'cafe', name: 'Café murmur', mix: { rain: 0.2, fire: 0, hum: 0.3, cafe: 0.78 } },
  { id: 'focus', name: 'Focus rain', mix: { rain: 0.7, fire: 0, hum: 0.55, cafe: 0 } },
];

const clamp01 = (v) => Math.max(0, Math.min(1, Number(v) || 0));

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

export function createAmbienceEngine() {
  let ctx = null;
  let master = null;
  let layers = null; // { rain, fire, hum, cafe } -> { gain }
  let burstBuffer = null;
  let crackleTimer = null;
  let disposed = false;
  const state = {
    enabled: false,
    preset: 'rain',
    mix: { rain: 0.85, fire: 0, hum: 0.4, cafe: 0 },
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
    const out = { rain: mk(), fire: mk(), hum: mk(), cafe: mk() };
    layers = out;

    // rain: bright hiss shaped into soft glass-taps; a slow LFO breathes the lowpass.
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

    // room hum: warm brown wash + a faint low tone so the room feels occupied.
    const humSrc = noiseSource(brown);
    const humLP = ctx.createBiquadFilter(); humLP.type = 'lowpass'; humLP.frequency.value = 240;
    const humG = ctx.createGain(); humG.gain.value = 0.65;
    humSrc.connect(humLP).connect(humG).connect(out.hum);
    humSrc.start();
    const humOsc = ctx.createOscillator(); humOsc.type = 'sine'; humOsc.frequency.value = 57;
    const humOscG = ctx.createGain(); humOscG.gain.value = 0.06;
    humOsc.connect(humOscG).connect(out.hum);
    humOsc.start();

    // lamp crackle: low warm roar + random tiny pops (scheduled in crackleTick).
    const fireSrc = noiseSource(brown);
    const fireLP = ctx.createBiquadFilter(); fireLP.type = 'lowpass'; fireLP.frequency.value = 520;
    const fireG = ctx.createGain(); fireG.gain.value = 0.7;
    fireSrc.connect(fireLP).connect(fireG).connect(out.fire);
    fireSrc.start();
    lfo(0.31, 0.12, fireG.gain);

    // café murmur: two band-limited noise beds that swell and recede slowly.
    const cafeA = noiseSource(white);
    const cafeABP = ctx.createBiquadFilter(); cafeABP.type = 'bandpass'; cafeABP.frequency.value = 620; cafeABP.Q.value = 0.7;
    const cafeAG = ctx.createGain(); cafeAG.gain.value = 0.5;
    lfo(0.07, 0.22, cafeAG.gain);
    cafeA.connect(cafeABP).connect(cafeAG).connect(out.cafe);
    cafeA.start();
    const cafeB = noiseSource(white);
    const cafeBBP = ctx.createBiquadFilter(); cafeBBP.type = 'bandpass'; cafeBBP.frequency.value = 1350; cafeBBP.Q.value = 0.9;
    const cafeBG = ctx.createGain(); cafeBG.gain.value = 0.24;
    lfo(0.11, 0.1, cafeBG.gain);
    cafeB.connect(cafeBBP).connect(cafeBG).connect(out.cafe);
    cafeB.start();

    apply();
    return true;
  }

  function apply() {
    if (!ctx) return;
    const anyMix = state.enabled && (state.mix.rain + state.mix.fire + state.mix.hum + state.mix.cafe) > 0.02;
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
      startCrackle();
    }
  }

  function pop() {
    if (!ctx || !layers || !state.enabled || state.mix.fire < 0.02) return;
    try {
      const src = noiseSource(burstBuffer, false);
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1300 + Math.random() * 2200; bp.Q.value = 2.2;
      const g = ctx.createGain();
      const t = ctx.currentTime;
      const peak = (0.06 + Math.random() * 0.22) * Math.max(0.25, state.mix.fire);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05 + Math.random() * 0.05);
      src.connect(bp).connect(g).connect(layers.fire);
      src.start(t);
      src.stop(t + 0.14);
    } catch (e) { /* a missed pop is nothing */ }
  }

  function startCrackle() {
    if (crackleTimer || disposed) return;
    const tick = () => {
      crackleTimer = null;
      if (disposed || !ctx) return;
      if (state.enabled && state.mix.fire > 0.02 && ctx.state === 'running') pop();
      crackleTimer = setTimeout(tick, 90 + Math.random() * 380);
    };
    crackleTimer = setTimeout(tick, 200);
  }

  const api = {
    // Presets: off | rain | cozy | cafe | focus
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
      state.enabled = state.mix.rain + state.mix.fire + state.mix.hum + state.mix.cafe > 0.02;
      if (state.enabled) { if (build()) apply(); } else apply();
      return api.getState();
    },
    getState() {
      return { enabled: state.enabled, preset: state.preset, mix: { ...state.mix }, volume: state.volume };
    },
    dispose() {
      disposed = true;
      if (crackleTimer) { clearTimeout(crackleTimer); crackleTimer = null; }
      try { if (ctx) ctx.close(); } catch (e) {}
      ctx = null; layers = null; master = null;
    },
  };
  return api;
}
