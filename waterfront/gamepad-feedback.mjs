// A wheel strike is a short, higher-frequency tap. A body impact uses the
// slower motor too. Smooth asphalt produces neither.
export function impactFeedback(suspension, previous, car, before) {
  const strike = suspension.impact - previous.impact > 0.1 ? suspension.impact : 0;
  const impulse =
    car.hits > before.hits
      ? Math.min(car.impactSpeed, Math.hypot(car.speed - before.speed, car.lateral - before.lateral))
      : 0;
  const landing = !before.grounded && car.grounded ? car.landingSpeed : 0;
  const body = Math.min(1, Math.max(0, impulse, landing) / 9);
  if (strike < 0.16 && body < 0.08) return null;
  return {
    duration: Math.round(42 + 80 * body + 25 * strike),
    strongMagnitude: Math.min(0.85, body * 0.8 + strike * 0.3),
    weakMagnitude: Math.min(0.9, strike * 0.8 + body * 0.28),
  };
}
