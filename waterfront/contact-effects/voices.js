// Impact and scrape sounds for the cab, synthesised in Web Audio so each
// material has its own impulse. Runs in an AudioContext or an
// OfflineAudioContext (the QA renders every voice offline).
//
// The cab is a 1.4 t sedan: every body hit carries a low chassis thump that
// falls in pitch, with the material on top of it:
//   wall      rigid masonry: a sharp crack, a short whump, no ring
//   post      a steel pole: a clank and an inharmonic ring
//   vehicle   panel on panel: crumpling grains, a sheet-metal ring, glass at speed
//   streetcar 20 t of steel: a deep, long ring under the crunch
//   cone      hollow plastic: a light bonk, then the cone skitters away
//   curb      rubber on stone: a soft tyre thump and a suspension clunk
//   landing   the body on its bump stops
//   scrape    a continuous grind (concrete, panel, steel or post) that follows
//             the sliding speed and the force into the surface
// Event fields come from impacts.mjs: kind, sub, level, gain, pan, behind, speed.
// Crashes into cars, walls, streetcars and posts play recorded crash clips the same way
// (crash-sounds.mjs: the synthesised recipe is only a quiet body under the recording).
// Kerbs and landings also play recorded clips when `samples` (a Map of clip id to AudioBuffer,
// filled by street-audio.js) holds them: kerb-sounds.mjs picks the clip, level and pitch; the
// synthesised recipe stays under the recording. The floor sliding on a kerb plays the recorded
// underbody loop. Until the clips arrive (or if a fetch fails) the synthesised sounds play alone.
import { jumpThud, kerbPlan, underbodyLoop } from './kerb-sounds.mjs';
import { crashPlan } from './crash-sounds.mjs';

const KIND_GAIN = { wall: 0.9, post: 0.8, vehicle: 0.9, streetcar: 0.95, cone: 1, curb: 0.9, landing: 0.8 };
const SCRAPE_GAIN = { concrete: 0.55, panel: 0.42, steel: 0.4, post: 0.4 };
const clamp01 = (v) => Math.max(0, Math.min(1, v));

// Inside the cab the panels muffle the high end. Behind the listener the head
// shades it: a shelf 7 dB down above 2.5 kHz.
function shade(filter, inCar, behind) {
  if (inCar) {
    filter.type = 'lowpass';
    filter.frequency.value = 3000;
    filter.Q.value = 0.5;
  } else {
    filter.type = 'highshelf';
    filter.frequency.value = 2500;
    filter.gain.value = behind ? -7 : 0;
  }
}

const buffers = new WeakMap();
function sharedBuffers(ctx) {
  let b = buffers.get(ctx);
  if (b) return b;
  let seed = 7919;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const rate = ctx.sampleRate;
  const noise = ctx.createBuffer(1, Math.round(rate * 1.5), rate);
  const n = noise.getChannelData(0);
  for (let i = 0; i < n.length; i++) n[i] = rand() * 2 - 1;
  // Grit: noise under stick-slip bursts, for a grinding contact.
  const grit = ctx.createBuffer(1, Math.round(rate * 2), rate);
  const g = grit.getChannelData(0);
  let envelope = 0,
    nextSlip = 0;
  for (let i = 0; i < g.length; i++) {
    if (i >= nextSlip) {
      envelope = 0.45 + rand() * 0.55;
      nextSlip = i + Math.round(rate * (0.004 + rand() * 0.012));
    }
    envelope *= 0.9993;
    g[i] = (rand() * 2 - 1) * (0.35 + envelope);
  }
  b = { noise, grit };
  buffers.set(ctx, b);
  return b;
}

export function createImpactVoices(ctx, bus, { maxVoices = 10, makeup = 2.2, samples = null } = {}) {
  const { noise, grit } = sharedBuffers(ctx);
  // Impacts sit 8 dB above the engine and road at speed. A fast limiter holds
  // the hardest hits under full scale instead of letting them clip.
  const master = ctx.createGain(),
    limiter = ctx.createDynamicsCompressor();
  master.gain.value = makeup;
  limiter.threshold.value = -6;
  limiter.knee.value = 8;
  limiter.ratio.value = 6;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.12;
  master.connect(limiter);
  limiter.connect(bus);
  const active = [];
  let started = 0,
    stolen = 0,
    scraper = null,
    looper = null,
    strikes = 0;
  // What the recordings did (for tests and QA: events, not ears).
  const recorded = { played: {}, loops: 0, synthOnly: 0 };

  function voice(event, when, inCar) {
    while (active.length >= maxVoices) {
      // Steal the voice with the least sound left in it.
      let weakest = 0;
      for (let i = 1; i < active.length; i++)
        if (active[i].remaining(when) < active[weakest].remaining(when)) weakest = i;
      active[weakest].stop(when);
      stolen++;
    }
    const sum = ctx.createGain(),
      tone = ctx.createBiquadFilter(),
      level = ctx.createGain(),
      panner = ctx.createStereoPanner();
    shade(tone, inCar, event.behind);
    level.gain.value = clamp01(event.gain ?? event.level) * (KIND_GAIN[event.kind] ?? 0.8);
    panner.pan.value = (event.pan ?? 0) * (inCar ? 0.6 : 1);
    sum.connect(tone);
    tone.connect(level);
    level.connect(panner);
    panner.connect(master);
    const sources = [];
    let end = when,
      live = 0;
    let seed = (Math.round((event.speed ?? 1) * 997) ^ (started * 2654435761)) >>> 0 || 1;
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const finish = () => {
      if (--live > 0) return;
      for (const s of sources) s.disconnect();
      sum.disconnect();
      tone.disconnect();
      level.disconnect();
      panner.disconnect();
      const at = active.indexOf(v);
      if (at >= 0) active.splice(at, 1);
    };
    const track = (source, stopAt) => {
      sources.push(source);
      live++;
      source.onended = finish;
      end = Math.max(end, stopAt);
      source.stop(stopAt);
    };
    const envelope = (t, amp, attack, decay) => {
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(amp, t + attack);
      g.gain.setTargetAtTime(0, t + attack, decay / 3);
      g.connect(sum);
      sources.push(g);
      return g;
    };
    const tools = {
      rand,
      thump(t, f0, f1, decay, amp) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f0, t);
        osc.frequency.exponentialRampToValueAtTime(f1, t + decay);
        osc.connect(envelope(t, amp, 0.0025, decay));
        osc.start(t);
        track(osc, t + decay * 2.4 + 0.01);
      },
      // `amp` is the band's own level: a narrow band of noise carries a small
      // share of white noise's power, so it is raised by sqrt(Nyquist / bandwidth).
      noise(t, type, f, q, decay, amp, attack = 0.0008, rate = 1) {
        const nyquist = ctx.sampleRate / 2;
        const width = type === 'bandpass' ? f / q : type === 'lowpass' ? f : nyquist - f;
        amp *= Math.min(12, Math.sqrt(nyquist / Math.max(40, width))) * 0.6;
        const src = ctx.createBufferSource();
        src.buffer = noise;
        src.loop = true;
        src.playbackRate.value = rate;
        const filter = ctx.createBiquadFilter();
        filter.type = type;
        filter.frequency.value = f;
        filter.Q.value = q;
        src.connect(filter);
        filter.connect(envelope(t, amp, attack, decay));
        sources.push(filter);
        src.start(t, rand() * 1.2);
        track(src, t + attack + decay * 2.6 + 0.01);
      },
      ring(t, partials, decay, amp) {
        partials.forEach((f, i) => {
          const osc = ctx.createOscillator();
          osc.type = 'sine';
          osc.frequency.value = f * (1 + (rand() - 0.5) * 0.03);
          const d = decay / (1 + 0.45 * i);
          osc.connect(envelope(t, amp / (1 + 0.35 * i), 0.0015, d));
          osc.start(t);
          track(osc, t + d * 2.4 + 0.01);
        });
      },
      // A recorded clip (an AudioBuffer) at `amp` and `rate`, through this voice's tone and pan.
      sample(t, buffer, amp, rate = 1) {
        const src = ctx.createBufferSource(),
          g = ctx.createGain();
        src.buffer = buffer;
        src.playbackRate.value = rate;
        g.gain.value = amp;
        src.connect(g);
        g.connect(sum);
        sources.push(g);
        src.start(t);
        track(src, t + buffer.duration / rate + 0.01);
      },
      grains(t, count, spread, lo, hi, q, decay, amp, delay = 0) {
        for (let i = 0; i < count; i++) {
          const r = rand();
          const at = t + delay + spread * r ** 1.7;
          tools.noise(at, 'bandpass', lo * (hi / lo) ** rand(), q, decay * (0.6 + rand() * 0.8), amp * (0.45 + 0.55 * rand()) * (1 - (0.5 * i) / count));
        }
      },
    };
    const v = {
      kind: event.kind,
      level: level.gain.value,
      start: when,
      get end() {
        return end;
      },
      remaining: (t) => (end <= t ? 0 : v.level * ((end - t) / Math.max(0.05, end - v.start))),
      stop(t) {
        level.gain.cancelScheduledValues(t);
        level.gain.setValueAtTime(level.gain.value, t);
        level.gain.linearRampToValueAtTime(0, t + 0.015);
        for (const s of sources) if (typeof s.stop === 'function') s.stop(t + 0.02);
        const at = active.indexOf(v);
        if (at >= 0) active.splice(at, 1);
      },
    };
    // Kerbs and landings, or a crash into a car, wall, streetcar or post (crash-sounds.mjs).
    // Reserve the metal slam for actual hard touchdowns. A kerb never selects it.
    const direct = event.kind === 'cone' || event.kind === 'splash' ||
      (event.kind === 'landing' && event.level >= .6);
    const plan = direct && samples?.has(event.kind)
      ? { layers: [{ clip: event.kind, gain: event.gain ?? event.level, rate: 1.06 - .12 * event.level, delay: 0 }, ...jumpThud(event)], synth: .12 }
      : samples ? kerbPlan(event, strikes) ?? crashPlan(event, strikes) : null;
    const ready = plan && plan.layers.every((l) => samples.get(l.clip));
    if (plan) strikes++;
    if (ready) {
      for (const l of plan.layers) {
        tools.sample(when + l.delay, samples.get(l.clip), l.gain / Math.max(0.05, level.gain.value / (KIND_GAIN[event.kind] ?? 0.8)), l.rate);
        recorded.played[l.clip] = (recorded.played[l.clip] ?? 0) + 1;
      }
      // (the synthesised thump under it, at its share)
      RECIPES[event.kind]?.(scaled(tools, plan.synth), when, event, inCar);
    } else {
      if (plan) recorded.synthOnly++;
      RECIPES[event.kind]?.(tools, when, event, inCar);
    }
    active.push(v);
    started++;
    return v;
  }

  /** Play one impact event (impacts.mjs) at `when`. */
  function hit(event, when = ctx.currentTime, { inCar = false } = {}) {
    if (!RECIPES[event.kind] || !(event.gain ?? event.level)) return null;
    return voice(event, when, inCar);
  }

  /** Follow a scrape each tick: a state from impacts.mjs, or null when it ends. */
  function scrape(state, when = ctx.currentTime, { inCar = false } = {}) {
    // The floor on a kerb: the recorded underbody loop when it is loaded, else the synthesised grind.
    const loop = underbodyLoop(state), buffer = loop && samples?.get('underbody-scrape');
    if (buffer) {
      if (scraper && !scraper.fading) synthScrape(null, when, inCar);
      followLoop(loop, buffer, state, when, inCar);
      return;
    }
    if (looper) endLoop(when);
    synthScrape(state, when, inCar);
  }

  function followLoop(loop, buffer, state, when, inCar) {
    if (!looper) {
      const src = ctx.createBufferSource(),
        tone = ctx.createBiquadFilter(),
        level = ctx.createGain(),
        panner = ctx.createStereoPanner();
      src.buffer = buffer;
      src.loop = true;
      shade(tone, inCar, state.behind);
      level.gain.value = 0;
      src.connect(tone);
      tone.connect(level);
      level.connect(panner);
      panner.connect(master);
      // (a random point in the loop: two scrapes in a row do not start the same way)
      src.start(when, ((strikes * 0.618) % 1) * buffer.duration);
      src.onended = () => {
        for (const n of [src, tone, level, panner]) n.disconnect();
      };
      looper = { src, tone, level, panner, inCar, behind: !!state.behind };
      recorded.loops++;
    }
    looper.level.gain.setTargetAtTime(loop.gain, when, 0.04);
    looper.src.playbackRate.setTargetAtTime(loop.rate, when, 0.06);
    looper.panner.pan.setTargetAtTime((state.pan ?? 0) * (inCar ? 0.6 : 1), when, 0.03);
    if (looper.inCar !== inCar || looper.behind !== !!state.behind) {
      shade(looper.tone, inCar, state.behind);
      looper.inCar = inCar;
      looper.behind = !!state.behind;
    }
  }

  function endLoop(when) {
    looper.level.gain.setTargetAtTime(0, when, 0.06);
    looper.src.stop(when + 0.4);
    looper = null;
  }

  function synthScrape(state, when, inCar) {
    if (!state) {
      if (scraper && !scraper.fading) {
        scraper.fading = true;
        scraper.level.gain.setTargetAtTime(0, when, 0.05);
        scraper.stopAt = when + 0.35;
        for (const s of scraper.sources) s.stop(scraper.stopAt);
      }
      return;
    }
    if (scraper && (scraper.material !== state.material || scraper.fading)) {
      scraper.level.gain.setTargetAtTime(0, when, 0.03);
      for (const s of scraper.sources) s.stop(when + 0.2);
      scraper = null;
    }
    if (!scraper) scraper = startScrape(state.material, when);
    const s = scraper;
    const speed = state.speed;
    const loud =
      clamp01(state.gain ?? 1) * (SCRAPE_GAIN[state.material] ?? 0.45) * clamp01(0.18 + speed / 16) * (0.45 + 0.55 * clamp01(state.pressure));
    s.level.gain.setTargetAtTime(loud, when, 0.03);
    s.grind.playbackRate.setTargetAtTime(0.55 + speed / 14, when, 0.05);
    s.band.frequency.setTargetAtTime(s.base + s.slope * speed, when, 0.05);
    s.panner.pan.setTargetAtTime((state.pan ?? 0) * (inCar ? 0.6 : 1), when, 0.03);
    if (s.inCar !== inCar || s.behind !== !!state.behind) {
      shade(s.tone, inCar, state.behind);
      s.inCar = inCar;
      s.behind = !!state.behind;
    }
    // A touch inside the scrape knocks the panel.
    if (state.pulse > 0.08) hit({ kind: 'knock', level: 1, gain: clamp01(state.pulse / 1.2) * loud * 1.6, pan: state.pan, behind: state.behind, speed: state.pulse }, when, { inCar });
  }

  function startScrape(material, when) {
    const grind = ctx.createBufferSource();
    grind.buffer = grit;
    grind.loop = true;
    const band = ctx.createBiquadFilter(),
      squeal = ctx.createBiquadFilter(),
      tone = ctx.createBiquadFilter(),
      level = ctx.createGain(),
      panner = ctx.createStereoPanner();
    const metal = material !== 'concrete';
    band.type = 'bandpass';
    band.Q.value = metal ? 2.4 : 0.85;
    squeal.type = 'peaking';
    squeal.frequency.value = material === 'steel' ? 2150 : material === 'post' ? 760 : 2900;
    squeal.Q.value = metal ? 9 : 1;
    squeal.gain.value = material === 'post' ? 2 : metal ? 9 : 0;
    shade(tone, false, false);
    level.gain.value = 0;
    grind.connect(band);
    band.connect(squeal);
    squeal.connect(tone);
    tone.connect(level);
    level.connect(panner);
    panner.connect(master);
    const sources = [grind],
      nodes = [grind, band, squeal, tone, level, panner];
    // Concrete also rumbles through the body.
    if (!metal) {
      const rumble = ctx.createBufferSource(),
        low = ctx.createBiquadFilter(),
        lg = ctx.createGain();
      rumble.buffer = noise;
      rumble.loop = true;
      low.type = 'lowpass';
      low.frequency.value = 240;
      lg.gain.value = 0.55;
      rumble.connect(low);
      low.connect(lg);
      lg.connect(tone);
      rumble.start(when);
      sources.push(rumble);
      nodes.push(rumble, low, lg);
    }
    grind.start(when);
    const s = {
      material,
      grind,
      band,
      tone,
      level,
      panner,
      sources,
      base: material === 'concrete' ? 620 : material === 'steel' ? 1050 : 1450,
      slope: material === 'concrete' ? 55 : 85,
      fading: false,
      inCar: false,
      behind: false,
    };
    grind.onended = () => {
      for (const node of nodes) node.disconnect();
    };
    return s;
  }

  return {
    hit,
    scrape,
    info: () => ({
      active: active.length,
      started,
      stolen,
      scraping: looper ? 'underbody' : scraper && !scraper.fading ? scraper.material : null,
      recorded: { played: { ...recorded.played }, loops: recorded.loops, synthOnly: recorded.synthOnly, loaded: samples ? [...samples.keys()] : [] },
    }),
  };
}

// The same tools with every level times `share` (the synthesised layer under a recording).
function scaled(tools, share) {
  return {
    ...tools,
    thump: (t, f0, f1, decay, amp) => tools.thump(t, f0, f1, decay, amp * share),
    noise: (t, type, f, q, decay, amp, attack, rate) => tools.noise(t, type, f, q, decay, amp * share, attack, rate),
    ring: (t, partials, decay, amp) => tools.ring(t, partials, decay, amp * share),
    grains: (t, count, spread, lo, hi, q, decay, amp, delay) => tools.grains(t, count, spread, lo, hi, q, decay, amp * share, delay),
  };
}

// Each recipe: (tools, start time, event, inCar). `L` is the event's loudness.
const RECIPES = {
  wall(k, t, e, inCar) {
    const s = clamp01(e.speed / 14),
      body = inCar ? 1.3 : 1;
    k.thump(t, 62 + 12 * s, 38, 0.11 + 0.1 * s, 0.6 * body);
    k.noise(t, 'lowpass', 650, 0.7, 0.06 + 0.04 * s, 0.5 * body);
    k.noise(t, 'highpass', 2400, 0.7, 0.008, 0.45 + 0.45 * s);
    k.grains(t, 3 + Math.round(10 * s), 0.02 + 0.06 * s, 700, 3200, 3, 0.013, 0.6);
    k.ring(t, [94, 149], 0.09, 0.2);
    if (s > 0.5) k.grains(t, 2 + Math.round(6 * (s - 0.5)), 0.22, 3400, 7200, 14, 0.035, 0.22, 0.04);
  },
  post(k, t, e) {
    // Hollow impact, then a loose sign rebounds at a much lower pitch.
    const pitch=.93+k.rand()*.14, hard=clamp01((e.speed ?? 4)/10);
    k.thump(t,142*pitch,57,.14,.82);
    k.noise(t,'bandpass',540,1,.055,.24);
    k.thump(t+.027,259*pitch,99*pitch,.24,.43);
    k.ring(t+.012,[173*pitch,322*pitch,514*pitch],.21,.15);
    k.thump(t+.14,154*pitch,89,.13,.13+hard*.17);
  },
  vehicle(k, t, e, inCar) {
    const s = clamp01(e.speed / 12),
      body = inCar ? 1.3 : 1;
    k.thump(t, 74 + 10 * s, 48, 0.14 + 0.1 * s, 0.55 * body);
    k.noise(t, 'bandpass', 1100, 0.7, 0.05 + 0.03 * s, 0.55);
    k.ring(t, [118, 187, 263, 342, 517].map((f) => f * (1 + (k.rand() - 0.5) * 0.08)), 0.22 + 0.28 * s, 0.34);
    k.grains(t, 6 + Math.round(20 * s), 0.05 + 0.17 * s, 450, 4200, 2.5 + 2.5 * k.rand(), 0.016, 0.95);
    if (s > 0.45) k.grains(t, 3 + Math.round(8 * (s - 0.45)), 0.26, 3000, 7500, 16, 0.03, 0.32, 0.035);
  },
  streetcar(k, t, e, inCar) {
    const s = clamp01(e.speed / 10);
    k.thump(t, 56 + 8 * s, 34, 0.22 + 0.1 * s, 0.7 * (inCar ? 1.3 : 1));
    k.ring(t, [88, 141, 233, 389, 612, 1013], 0.75 + 0.4 * s, 0.5);
    k.noise(t, 'highpass', 1500, 0.8, 0.014, 0.5);
    k.grains(t, 5 + Math.round(12 * s), 0.04 + 0.12 * s, 500, 3500, 3, 0.016, 0.75);
  },
  cone(k, t, e) {
    const s = clamp01(e.speed / 12);
    k.thump(t, 190, 130, 0.05, 0.25);
    k.noise(t, 'bandpass', 420 + 60 * s, 6, 0.06, 0.8);
    k.ring(t, [330 + 40 * k.rand(), 770 + 80 * k.rand()], 0.075, 0.38);
    k.noise(t, 'highpass', 1600, 0.7, 0.006, 0.35);
    // The cone tumbles and skitters on the asphalt.
    k.grains(t, 2 + Math.round(4 * s), 0.45, 850, 2600, 3, 0.012, 0.32, 0.11);
  },
  curb(k, t, e, inCar) {
    const climb = e.sub !== 'drop';
    k.thump(t, climb ? 92 : 78, climb ? 56 : 48, 0.08, 0.8 * (inCar ? 1.2 : 1));
    k.noise(t, 'lowpass', 340, 0.7, 0.045, 0.6);
    k.noise(t, 'bandpass', 165, 2.5, 0.07, 0.42, 0.004);
    if (climb && e.level > 0.7) k.noise(t, 'bandpass', 2200, 2, 0.006, 0.16);
  },
  splash(k,t) {
    k.thump(t,94,32,.54,.83);
    k.noise(t,'lowpass',1200,.7,.42,.6);
    k.noise(t+.13,'bandpass',2100,.6,.67,.28);
  },
  landing(k, t, e, inCar) {
    k.thump(t, 50, 31, 0.26, 0.9 * (inCar ? 1.2 : 1));
    k.noise(t, 'lowpass', 520, 0.7, 0.07, 0.65);
    k.grains(t, 2, 0.03, 140, 420, 4, 0.03, 0.5);
  },
  // A single panel knock inside a scrape (a touch of the solver's contact).
  knock(k, t) {
    k.noise(t, 'bandpass', 900 + 500 * k.rand(), 2, 0.018, 0.8);
    k.thump(t, 120, 80, 0.04, 0.4);
  },
};
