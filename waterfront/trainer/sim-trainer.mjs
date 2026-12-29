// A trainer that is not there: for trying the ride without one (Menu → Trainer → Try without a trainer, or ?trainer=sim)
// and for tests. It sends the samples a real trainer would, four a second, with a rider's wobble in the watts.
export function createSimTrainer({ onSample = () => {}, now = () => Date.now(), watts = 220, cadence = 88 } = {}) {
  let target = { watts, cadence }, phase = 0, since = 0;
  const wobble = () => Math.sin(phase * 2.1) * 0.04 + Math.sin(phase * 0.37) * 0.03;
  function tick(dt) {
    phase += dt;
    since += dt;
    if (since < 0.25) return;
    since = 0;
    const w = Math.max(0, target.watts * (1 + wobble()));
    onSample({ power: Math.round(w), cadence: target.watts > 0 ? Math.round(target.cadence * (1 + wobble() * 0.3)) : 0, source: 'sim', at: now() });
  }
  return {
    tick,
    set(next) { target = { ...target, ...next }; since = 1; },
    get: () => ({ ...target }),
    info: () => ({ state: 'connected', name: 'Simulated trainer', error: '', features: { power: true, cadence: true, resistance: false, heartRate: false } }),
  };
}
