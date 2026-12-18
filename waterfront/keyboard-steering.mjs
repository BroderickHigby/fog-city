// A held key turns the wheel progressively. A short press at road speed should
// make a lane correction; crossing the wheel back through centre is quicker.
// `rates` (Race Dax, waterfront/race/tune.mjs RACE_KEYS): the race key map winds and unwinds
// faster; without it the rates are today's.
const TODAY = { wind: 6.3, windDrop: 1.45, unwind: 8.0 };
export function keyboardSteering(previous, direction, speed, dt, rates = TODAY) {
  const sign = Math.sign(direction);
  const speedRatio = Math.min(1, Math.abs(speed) / 25);
  const windRate = rates.wind - speedRatio * rates.windDrop;
  const unwindRate = rates.unwind;
  let travelTime = dt;
  let value = previous;
  if (value !== 0 && Math.sign(value) !== sign) {
    const unwind = Math.min(Math.abs(value), travelTime * unwindRate);
    travelTime = Math.max(0, travelTime - unwind / unwindRate);
    value = Math.sign(value) * (Math.abs(value) - unwind);
  }
  // At road speed give short key taps more travel near centre. Advance
  // in linear time u, then map back to lock with (1-k)u + ku². Inverting
  // before each step preserves the time to full lock and tick independence.
  // Release, crossing back through centre and race controls keep their rates.
  if (sign && rates === TODAY && Math.abs(speed) > 14 && travelTime > 0) {
    const k = .36 * Math.min(1, (Math.abs(speed) - 14) / 14);
    const a = 1 - k;
    const lock = Math.abs(value);
    const u = 2 * lock / (a + Math.sqrt(a * a + 4 * k * lock));
    const next = Math.min(1, u + travelTime * windRate);
    return sign * next * (a + k * next);
  }
  return value + sign * Math.min(Math.abs(sign - value), travelTime * windRate);
}
