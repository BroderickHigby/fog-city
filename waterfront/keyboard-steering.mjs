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
  return value + sign * Math.min(Math.abs(sign - value), travelTime * windRate);
}
