// A held key turns the wheel progressively. A short press at road speed should
// make a lane correction; crossing the wheel back through centre is quicker.
export function keyboardSteering(previous, direction, speed, dt) {
  const sign = Math.sign(direction);
  const speedRatio = Math.min(1, Math.abs(speed) / 25);
  const windRate = 6.3 - speedRatio * 1.45;
  const unwindRate = 8.0;
  let travelTime = dt;
  let value = previous;
  if (value !== 0 && Math.sign(value) !== sign) {
    const unwind = Math.min(Math.abs(value), travelTime * unwindRate);
    travelTime = Math.max(0, travelTime - unwind / unwindRate);
    value = Math.sign(value) * (Math.abs(value) - unwind);
  }
  return value + sign * Math.min(Math.abs(sign - value), travelTime * windRate);
}
