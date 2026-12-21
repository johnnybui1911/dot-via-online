// Every sound is synthesised with the Web Audio API: no files are downloaded.
//
// Graph: cue buses -> master -> compressor -> limiter -> speaker mute -> speakers
//                                                    \-> recorder stream (for the saved video)
//                                                    \-> analyser (debug level)
// The recorder tap sits before the mute, so a saved video keeps its sound even when the viewer
// has silenced the page.

const AudioCtor = typeof window === "undefined" ? undefined : window.AudioContext || window.webkitAudioContext;
const LOOKAHEAD = 0.15; // seconds of events scheduled ahead of the clock
const TICK_MS = 50;
const FADE = 0.03; // time constant for clickless level changes

const randomBetween = (a, b) => a + Math.random() * (b - a);
// Waiting time to the next event of a Poisson process with the given rate per second.
const nextGap = (rate) => -Math.log(1 - Math.random()) / Math.max(rate, 1e-3);

// Mixer levels, kept gentle for phone speakers; the limiter catches the rest.
const NIGHT_LEVEL = {
  master: 0.85,
  wind: { night: 0.05, warm: 0.022, sway: 0.4 }, // sway: share of the level that breathes
  cricket: { night: 0.011, warm: 0.006 },
  roar: { burn: 0.1, result: 0.028 },
  crackle: 0.12,
  pad: 0.03,
  bell: 0.5,
  tinkle: 0.05,
};

// One sound profile per theme: mixer levels plus the voice of the result bell and of the shower.
// The lacquer theme shares the courtyard's deep temple bell; the gentle theme rings a light bell
// with a short music-box run, rains softer chimes and keeps the ambience low.
const PROFILES = {
  courtyard: { level: NIGHT_LEVEL, bell: "temple", tinkle: "coin" },
  lacquer: { level: NIGHT_LEVEL, bell: "temple", tinkle: "coin" },
  gentle: {
    level: {
      master: 0.85,
      wind: { night: 0.026, warm: 0.012, sway: 0.4 },
      cricket: { night: 0.005, warm: 0.003 },
      roar: { burn: 0.055, result: 0.014 },
      crackle: 0.07,
      pad: 0.018,
      bell: 0.5,
      tinkle: 0.04,
    },
    bell: "chime",
    tinkle: "chime",
  },
};

export const SOUND_THEMES = Object.keys(PROFILES);

function makeNoise(ctx, seconds, brown) {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    if (brown) {
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.5;
    } else data[i] = white;
  }
  return buffer;
}

export function createAudio(themeId = "courtyard") {
  let profile = PROFILES[themeId] ?? PROFILES.courtyard;
  let LEVEL = profile.level;
  let ctx = null;
  let available = Boolean(AudioCtor);
  let muted = !available;
  let phase = "intro";
  let resultAt = 0;
  let timer = 0;
  const counts = { cricket: 0, ignite: 0, crackle: 0, bell: 0, tinkle: 0, warm: 0 };
  const next = { cricket: 0, crackle: 0, tinkle: 0 };
  let nodes = null;

  function build() {
    const master = ctx.createGain();
    master.gain.value = LEVEL.master;
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -20;
    compressor.knee.value = 10;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.005;
    compressor.release.value = 0.25;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -3;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.001;
    limiter.release.value = 0.1;
    const speaker = ctx.createGain();
    speaker.gain.value = muted ? 0 : 1;
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    master.connect(compressor).connect(limiter);
    limiter.connect(speaker).connect(ctx.destination);
    limiter.connect(analyser);
    let record = null;
    if (typeof ctx.createMediaStreamDestination === "function") {
      try {
        record = ctx.createMediaStreamDestination();
        limiter.connect(record);
      } catch (error) {
        console.warn("Audio cannot be recorded in this browser", error);
        record = null;
      }
    }

    const white = makeNoise(ctx, 2, false);
    const brown = makeNoise(ctx, 4, true);
    const loop = (buffer) => {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.start();
      return source;
    };
    const lfo = (frequency, depth, param) => {
      const osc = ctx.createOscillator();
      osc.frequency.value = frequency;
      const gain = ctx.createGain();
      gain.gain.value = depth;
      osc.connect(gain).connect(param);
      osc.start();
    };

    // Wind: brown noise through a slowly wandering band-pass, its level swaying.
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = "bandpass";
    windFilter.frequency.value = 480;
    windFilter.Q.value = 0.6;
    const windGain = ctx.createGain();
    windGain.gain.value = 0;
    const windSway = ctx.createGain();
    windSway.gain.value = 1;
    loop(brown).connect(windFilter).connect(windGain).connect(windSway).connect(master);
    lfo(0.07, 220, windFilter.frequency);
    lfo(0.11, LEVEL.wind.sway, windSway.gain);

    const cricketBus = ctx.createGain();
    cricketBus.gain.value = LEVEL.cricket.night;
    cricketBus.connect(master);

    // Fire bed: low-passed white noise; crackles are scheduled separately.
    const roarFilter = ctx.createBiquadFilter();
    roarFilter.type = "lowpass";
    roarFilter.frequency.value = 650;
    roarFilter.Q.value = 0.5;
    const roarGain = ctx.createGain();
    roarGain.gain.value = 0;
    loop(white).connect(roarFilter).connect(roarGain).connect(master);
    lfo(0.9, 140, roarFilter.frequency);

    // Warm pad for the result: a soft open fifth on A.
    const padFilter = ctx.createBiquadFilter();
    padFilter.type = "lowpass";
    padFilter.frequency.value = 900;
    const padGain = ctx.createGain();
    padGain.gain.value = 0;
    padFilter.connect(padGain).connect(master);
    [110, 164.8, 220.6].forEach((frequency) => {
      const osc = ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.value = frequency;
      osc.connect(padFilter);
      osc.start();
    });

    const fxBus = ctx.createGain();
    fxBus.connect(master);

    return { master, speaker, analyser, record, white, windGain, cricketBus, roarGain, padGain, fxBus };
  }

  // Envelope helper: silent start, short attack, exponential decay, then every node of the voice
  // is released. through: optional filter between source and envelope; offset: buffer offset.
  function voice(source, destination, { at, peak, attack = 0.005, decay, pan = 0, through = null, offset = 0 }) {
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(peak, at + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
    let tail = gain;
    if (pan && typeof ctx.createStereoPanner === "function") {
      const panner = ctx.createStereoPanner();
      panner.pan.value = pan;
      gain.connect(panner);
      tail = panner;
    }
    tail.connect(destination);
    if (through) source.connect(through).connect(gain);
    else source.connect(gain);
    if (offset) source.start(at, offset);
    else source.start(at);
    source.stop(at + attack + decay + 0.05);
    source.onended = () => {
      source.disconnect();
      through?.disconnect();
      gain.disconnect();
      if (tail !== gain) tail.disconnect();
    };
  }

  // A white-noise source and a random start offset that leaves room for `seconds` of sound.
  function noise(seconds) {
    const source = ctx.createBufferSource();
    source.buffer = nodes.white;
    return { source, offset: Math.random() * Math.max(0, nodes.white.duration - seconds - 0.05) };
  }

  function filter(type, frequency, q = 1) {
    const node = ctx.createBiquadFilter();
    node.type = type;
    node.frequency.value = frequency;
    node.Q.value = q;
    return node;
  }

  function cricket(at) {
    counts.cricket += 1;
    const osc = ctx.createOscillator();
    osc.frequency.value = randomBetween(4200, 4700);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, at);
    const pulses = 3 + Math.floor(Math.random() * 3);
    for (let k = 0; k < pulses; k++) {
      const t = at + k * 0.05;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(1, t + 0.008);
      gain.gain.linearRampToValueAtTime(0, t + 0.03);
    }
    const panner = typeof ctx.createStereoPanner === "function" ? ctx.createStereoPanner() : null;
    if (panner) panner.pan.value = randomBetween(-0.8, 0.8);
    osc.connect(gain);
    (panner ? gain.connect(panner) : gain).connect(nodes.cricketBus);
    osc.start(at);
    osc.stop(at + pulses * 0.05 + 0.05);
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
      panner?.disconnect();
    };
  }

  function crackle(at) {
    counts.crackle += 1;
    const duration = randomBetween(0.004, 0.03);
    const { source, offset } = noise(duration);
    const level = phase === "burn" ? 1 : 0.4;
    voice(source, nodes.fxBus, {
      at,
      offset,
      through: filter("bandpass", randomBetween(1400, 5200), 1.4),
      peak: LEVEL.crackle * level * randomBetween(0.25, 1),
      attack: 0.001,
      decay: duration,
      pan: randomBetween(-0.4, 0.4),
    });
  }

  function ignite(at) {
    counts.ignite += 1;
    // Whoosh: a noise band sweeping up as the flame catches.
    const sweep = filter("bandpass", 250, 0.9);
    sweep.frequency.setValueAtTime(250, at);
    sweep.frequency.exponentialRampToValueAtTime(2200, at + 0.7);
    const { source, offset } = noise(1.1);
    voice(source, nodes.fxBus, { at, offset, through: sweep, peak: 0.22, attack: 0.08, decay: 1.0 });
    // Soft low thump under it.
    const thump = ctx.createOscillator();
    thump.frequency.setValueAtTime(90, at);
    thump.frequency.exponentialRampToValueAtTime(45, at + 0.4);
    voice(thump, nodes.fxBus, { at, peak: 0.25, attack: 0.01, decay: 0.45 });
  }

  function bell(at) {
    counts.bell += 1;
    if (profile.bell === "chime") chimeBell(at);
    else templeBell(at);
  }

  // Light bell followed by a short music-box run, for the gentle theme.
  function chimeBell(at) {
    [
      [1, 1, 3.4],
      [2, 0.42, 2.4],
      [3.01, 0.2, 1.5],
      [4.17, 0.09, 0.9],
    ].forEach(([ratio, gain, decay]) => {
      const osc = ctx.createOscillator();
      osc.frequency.value = 587.33 * ratio;
      voice(osc, nodes.fxBus, { at, peak: gain * LEVEL.bell * 0.3, attack: 0.006, decay });
    });
    [880, 1108.7, 1318.5, 1760].forEach((frequency, i) => {
      const start = at + 0.16 + i * 0.11;
      const pan = (i - 1.5) * 0.3;
      const note = ctx.createOscillator();
      note.frequency.value = frequency;
      voice(note, nodes.fxBus, { at: start, peak: 0.07, attack: 0.005, decay: 1.5, pan });
      const sparkle = ctx.createOscillator();
      sparkle.frequency.value = frequency * 2;
      voice(sparkle, nodes.fxBus, { at: start, peak: 0.016, attack: 0.004, decay: 0.5, pan });
    });
  }

  // Deep temple bell: inharmonic partials, lower ones ringing longest, two beating pairs.
  function templeBell(at) {
    const base = 98;
    const partials = [
      [0.5, 0.22, 9],
      [1, 0.45, 7.5],
      [1.004, 0.2, 7.5],
      [1.19, 0.2, 5],
      [1.5, 0.18, 4.5],
      [2, 0.26, 4],
      [2.008, 0.1, 4],
      [2.52, 0.15, 3],
      [3.01, 0.12, 2.4],
      [4.2, 0.08, 1.7],
      [5.43, 0.05, 1.1],
      [6.8, 0.03, 0.8],
    ];
    partials.forEach(([ratio, gain, decay]) => {
      const osc = ctx.createOscillator();
      osc.frequency.value = base * ratio;
      voice(osc, nodes.fxBus, { at, peak: gain * LEVEL.bell, attack: 0.004, decay });
    });
    const { source, offset } = noise(0.08);
    voice(source, nodes.fxBus, { at, offset, through: filter("lowpass", 1800), peak: 0.12, attack: 0.002, decay: 0.07 });
  }

  // Gentle shower: mostly soft chimes on a pentatonic scale, the odd light coin.
  function chimeTinkle(at) {
    const pan = randomBetween(-0.7, 0.7);
    if (Math.random() < 0.35) {
      const base = randomBetween(1900, 3000);
      [
        [1, 1, randomBetween(0.12, 0.25)],
        [2.32, 0.4, 0.1],
      ].forEach(([ratio, gain, decay]) => {
        const osc = ctx.createOscillator();
        osc.frequency.value = base * ratio;
        voice(osc, nodes.fxBus, { at, peak: LEVEL.tinkle * 0.6 * gain, attack: 0.003, decay, pan });
      });
      return;
    }
    const note = [1046.5, 1174.7, 1318.5, 1568, 1760, 2093][Math.floor(Math.random() * 6)];
    [
      [1, 1, 1.4],
      [2.76, 0.35, 0.5],
    ].forEach(([ratio, gain, decay]) => {
      const osc = ctx.createOscillator();
      osc.frequency.value = note * ratio;
      voice(osc, nodes.fxBus, { at, peak: LEVEL.tinkle * 0.8 * gain, attack: 0.004, decay, pan });
    });
  }

  // Coin or gold tinkle: a bright struck-metal triad of inharmonic partials.
  function tinkle(at) {
    counts.tinkle += 1;
    if (profile.tinkle === "chime") {
      chimeTinkle(at);
      return;
    }
    const base = randomBetween(1900, 3400);
    const peak = LEVEL.tinkle * randomBetween(0.35, 1);
    const pan = randomBetween(-0.7, 0.7);
    [
      [1, 1, randomBetween(0.15, 0.35)],
      [2.76, 0.45, 0.12],
      [5.4, 0.2, 0.07],
    ].forEach(([ratio, gain, decay]) => {
      const osc = ctx.createOscillator();
      osc.frequency.value = base * ratio;
      voice(osc, nodes.fxBus, { at, peak: peak * gain, attack: 0.002, decay, pan });
    });
  }

  function cricketRate() {
    if (phase === "burn") return 0.35;
    if (phase === "result") return 0.4;
    return 0.9;
  }

  function crackleRate() {
    if (phase === "burn") return 22;
    if (phase === "result") return 3;
    return 0;
  }

  // The shower starts falling about half a second after the gold arrives, pours for a few
  // seconds and then settles into a lighter, steady rain.
  function tinkleRate(now) {
    if (phase !== "result") return 0;
    const t = now - resultAt;
    if (t < 0.5) return 0;
    const pour = t < 6 ? 1 : Math.exp(-(t - 6) / 3);
    const rampIn = Math.min(1, (t - 0.5) / 0.8);
    return rampIn * (3 + 11 * pour);
  }

  function schedule(kind, rate, play, now) {
    const horizon = now + LOOKAHEAD;
    if (rate <= 0) {
      next[kind] = 0;
      return;
    }
    if (next[kind] < now) next[kind] = now + nextGap(rate);
    while (next[kind] < horizon) {
      play(next[kind]);
      next[kind] += nextGap(rate);
    }
  }

  function tick() {
    if (!ctx || ctx.state !== "running") return;
    const now = ctx.currentTime;
    schedule("cricket", cricketRate(), cricket, now);
    schedule("crackle", crackleRate(), crackle, now);
    schedule("tinkle", tinkleRate(now), tinkle, now);
  }

  function setLevel(param, value, timeConstant = 0.6) {
    param.cancelScheduledValues(ctx.currentTime);
    param.setTargetAtTime(value, ctx.currentTime, timeConstant);
  }

  function applyPhase(previous, { quiet = false } = {}) {
    if (!ctx) return;
    const now = ctx.currentTime;
    const warm = phase === "result";
    setLevel(nodes.windGain.gain, warm ? LEVEL.wind.warm : LEVEL.wind.night, 1.2);
    setLevel(nodes.cricketBus.gain, warm ? LEVEL.cricket.warm : LEVEL.cricket.night, 1.2);
    const roar = phase === "burn" ? LEVEL.roar.burn : phase === "result" ? LEVEL.roar.result : 0;
    setLevel(nodes.roarGain.gain, roar, phase === "burn" ? 0.35 : 0.8);
    setLevel(nodes.padGain.gain, warm ? LEVEL.pad : 0, warm ? 1.2 : 0.4);
    if (quiet) return;
    if (phase === "burn" && previous !== "burn") ignite(now + 0.02);
    if (warm && previous !== "result") {
      resultAt = now;
      counts.warm += 1;
      bell(now + 0.02);
    }
  }

  // Switches the sound character (the viewer picked another theme). Levels follow at once; a
  // sound already ringing finishes in the old voice.
  function setProfile(id) {
    profile = PROFILES[id] ?? PROFILES.courtyard;
    LEVEL = profile.level;
    if (!ctx) return;
    nodes.master.gain.value = LEVEL.master;
    applyPhase(phase, { quiet: true });
  }

  function onVisibility() {
    if (!ctx) return;
    if (document.hidden) ctx.suspend().catch(() => {});
    else ctx.resume().catch(() => {});
  }

  // Must be called from a user gesture. Returns false when this browser cannot play audio.
  function start() {
    if (ctx) {
      ctx.resume().catch(() => {});
      return true;
    }
    if (!available) return false;
    try {
      ctx = new AudioCtor({ latencyHint: "interactive" });
      nodes = build();
    } catch (error) {
      console.warn("Audio is unavailable", error);
      ctx?.close?.().catch(() => {});
      ctx = null;
      nodes = null;
      available = false;
      muted = true;
      return false;
    }
    ctx.resume().catch(() => {});
    document.addEventListener("visibilitychange", onVisibility);
    if (document.hidden) ctx.suspend().catch(() => {});
    timer = window.setInterval(tick, TICK_MS);
    applyPhase(null);
    return true;
  }

  function setMuted(value) {
    muted = !available || Boolean(value);
    if (ctx) setLevel(nodes.speaker.gain, muted ? 0 : 1, FADE);
    return muted;
  }

  function setPhase(nextPhase) {
    const previous = phase;
    phase = nextPhase;
    if (previous !== nextPhase) applyPhase(previous);
  }

  // RMS of the mixed output (before the speaker mute), 0..1.
  function level() {
    if (!nodes) return 0;
    const data = new Float32Array(nodes.analyser.fftSize);
    nodes.analyser.getFloatTimeDomainData(data);
    let sum = 0;
    for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
    return Math.sqrt(sum / data.length);
  }

  function dispose() {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", onVisibility);
    ctx?.close().catch(() => {});
    ctx = null;
    nodes = null;
  }

  return {
    start,
    setMuted,
    setPhase,
    setProfile,
    dispose,
    get available() {
      return available;
    },
    get muted() {
      return muted;
    },
    // Live stream of the mix for MediaRecorder, or null before start / when unsupported.
    get stream() {
      return nodes?.record?.stream ?? null;
    },
    debug: {
      counts,
      level,
      get state() {
        return ctx ? ctx.state : "none";
      },
      get speakerGain() {
        return nodes ? nodes.speaker.gain.value : 0;
      },
    },
  };
}
