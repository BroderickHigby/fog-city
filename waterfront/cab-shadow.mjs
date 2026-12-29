// Size of the alpha mask baked by assets/cab/make-contact-shadow.mjs.
export const SHADOW_WIDTH = 3.1, SHADOW_LENGTH = 5.9;

// The chassis follows the terrain. The tires can be on a flat pier a metre
// above it. Only lift the whole mask when its corners share that surface.
function raisedDeck({ x, z, heading }, streetY, deckAt) {
  const top = deckAt(x, z);
  if (top == null || top <= streetY) return null;
  const cos = Math.cos(heading), sin = Math.sin(heading);
  const w = SHADOW_WIDTH / 2, l = SHADOW_LENGTH / 2;
  const onTop = (r, f) => deckAt(x + r * cos + f * sin, z + r * sin - f * cos) === top;
  return onTop(w, l) && onTop(-w, l) && onTop(w, -l) && onTop(-w, -l) ? top : null;
}

/** How high over the road a crash has the body, m: 0 on its wheels (suspension.mjs tumble). */
export const thrownHeight = (springs) => (springs?.tumble ? Math.max(0, springs.offset ?? 0) : 0);

/** `thrown`: how high over the road a crash has the body, m (vehicle.js): the shade under it goes wide and faint. */
export function placeCabShadow(shadow, chassis, car, crossingDrop, landingPlane, deckAt, drawLift, thrown = 0) {
  const gap = landingPlane ? Math.max(0, car.y - landingPlane.h) : 0;
  shadow.visible = car.grounded !== false || Boolean(landingPlane);
  const up = gap + thrown;
  shadow.material.opacity = 1 / (1 + .55 * up);
  if (shadow.material.userData?.lift) shadow.material.userData.lift.value = up;
  shadow.scale.setScalar(1 + Math.min(4, up) * .09);
  const onLot = !landingPlane && shadow.visible && drawLift?.(car.x, car.z) != null;
  const y = onLot ? chassis.position.y + .015 : (landingPlane?.h ?? car.y) + .262 - crossingDrop;
  const deck = !landingPlane && shadow.visible && deckAt ? raisedDeck(car, y, deckAt) : null;
  shadow.position.set(car.x, deck == null ? y : deck + .015, car.z);
  if (landingPlane) {
    shadow.rotation.set(Math.atan(landingPlane.slopeF), -car.heading, Math.atan(landingPlane.slopeR), 'YXZ');
  } else if (deck != null) {
    shadow.rotation.set(0, -car.heading, 0, 'YXZ');
  } else {
    shadow.quaternion.copy(chassis.quaternion);
  }
  shadow.rotateX(-Math.PI / 2);
}
