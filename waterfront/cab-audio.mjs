// A four-speed automatic. Light pedal pressure shifts it early. A hard pull holds the gear.
const gearRpmPerMps = [272, 165, 111, 73];
const upshift = [5.8, 11.1, 17.2], upshiftTravel = [3.2, 4.6, 6.0];
const downshift = [2.6, 6.4, 11.3], kickdownTravel = [2.2, 4.2, 6.6];
const idleRpm = 690;
const ease = (n, target, dt, time) => n + (target - n) * (1 - Math.exp(-dt / time));
const unit = n => Math.max(0, Math.min(1, n));

export function cabAudio(before, speed, input, dt, contact) {
  const v = Math.abs(speed);
  const pedal = unit(Math.abs(input));
  const lastThrottle = before?.throttle ?? 0;
  const throttle = ease(lastThrottle, pedal, dt, pedal > lastThrottle ? .16 : .09);
  const speedChange = (v - (before?.speed ?? v)) / Math.max(.001, dt);
  const acceleration = ease(before?.acceleration ?? 0, speedChange, dt, .24);
  let gear = before?.gear ?? 0;
  let cut = Math.max(0, (before?.cut ?? 0) - dt);
  if (speed < 0 || v < .35) {
    gear = 0;
    cut = 0;
  } else if (gear < 3 && v > upshift[gear] + upshiftTravel[gear] * throttle && cut === 0) {
    gear++;
    cut = .12;
  } else if (gear > 0 && v < downshift[gear - 1] + kickdownTravel[gear - 1] * throttle && cut === 0) {
    gear--;
  }
  const rolling = unit(v / 29);
  const launch = unit(1 - v / 13);
  const converterSlip = throttle * (100 + 430 * launch + 145 * unit(acceleration / 3));
  const wheelRpm = v * (speed < 0 ? 205 : gearRpmPerMps[gear]);
  const targetRpm = Math.min(3850, Math.max(idleRpm + 430 * throttle, wheelRpm + converterSlip));
  const lastRpm = before?.rpm ?? idleRpm;
  const rpm = ease(lastRpm, targetRpm, dt, targetRpm > lastRpm ? .17 : .13);
  const pulling = cut > 0 ? throttle * .22 : throttle;
  const overrun = unit((v - 2) / 8) * (1 - throttle) * (.40 + .60 * unit(-acceleration / 2));
  // Wet pavement hisses. Grass and loose ground roll off the high frequencies.
  // An unloaded wheel continues to spin without feeding road noise into the cab.
  const wet = (contact?.wetness ?? 0) * (1 - (contact?.soft ?? 0));
  const soft = contact?.soft ?? 0;
  const gain = 0.035 * rolling * (contact?.load ?? 1) * (1 + 0.65 * wet + 0.25 * soft);
  const cutoff = (230 + rolling * 780) * (1 - 0.48 * soft) + wet * (320 + rolling * 760);
  return {
    gear,
    cut,
    speed: v,
    acceleration,
    overrun,
    rpm,
    throttle,
    params: {
      firingHz: rpm / 30,
      load: .035 + .79 * pulling + .09 * pulling * unit(acceleration / 3),
      throttle: pulling,
      engineGain: .041 + .03 * pulling + .010 * rolling + .006 * overrun,
      roarCutoff: cutoff,
      roarGain: gain,
      squealGain: 0,
    },
  };
}

// Crankshaft and firing-order harmonics give the closed-throttle coast a soft
// low-mid note. As the driver opens the throttle, the firing harmonic comes forward.
export function cabBody({ rpm, throttle, overrun = 0 }) {
  const strength = .007 + .0075 * throttle + .003 * overrun;
  return {
    fundamentalHz: rpm / 60,
    harmonicHz: rpm / 30,
    strength,
    harmonic: strength * (.31 + .39 * throttle),
  };
}
export function createCabBody(ctx, bus) {
  const sources = [ctx.createOscillator(), ctx.createOscillator()];
  const gains = sources.map((osc) => {
    const gain = ctx.createGain();
    gain.gain.value = 0;
    osc.type = 'sine';
    osc.connect(gain);
    gain.connect(bus);
    osc.start();
    return gain;
  });
  return (state) => {
    // No state (the player is on foot): the body tone fades out.
    if (!state) { for (const gain of gains) gain.gain.setTargetAtTime(0, ctx.currentTime, 0.09); return; }
    const { fundamentalHz, harmonicHz, strength, harmonic } = cabBody(state),
      t = ctx.currentTime;
    sources[0].frequency.setTargetAtTime(fundamentalHz, t, 0.055);
    sources[1].frequency.setTargetAtTime(harmonicHz, t, 0.055);
    gains[0].gain.setTargetAtTime(strength, t, 0.09);
    gains[1].gain.setTargetAtTime(harmonic, t, 0.09);
  };
}
