// The people near the cab who are knocked over, leap or get up (waterfront/promenade/tumble.mjs, the
// game's crowd tumble, run by the drive core): in the air, on the ground or getting up their skinned
// body follows the tumble's fourteen joints after its clips. view.js poses a near body so
// (`const falling=w.fall?.points??null;` ... `fallers.get(rigId).pose((w.jog?runners:humans).rootOf(rigId),w);`)
// and run-club.js a runner who is down (`if(down)a.body.pose(a.model,w);`), both with
// promenade/tumble-body.js over skateboard/body.js. The core hands the app what tumble-body.js hands
// the body's pose; the app poses the bones from it after the clips (FogCityDriveKit
// TumblePose.swift; tools/near-pose.mjs nearTumble is the same in JavaScript, held to the game's own
// bodies by tests/near-falls.spec-node.mjs).

/**
 * A fall: the person's id; whether the fall has a look (`f.look`) and the look; whether the shoes
 * are set and the way they point; then the tumble's fourteen joints (skateboard/points.mjs `J`:
 * crown, neck, shoulders, hips, elbows, hands, knees, ankles), x, y, z each.
 */
export const NEAR_FALL = Object.freeze({ head: Object.freeze(['id', 'looks', 'lookX', 'lookY', 'lookZ', 'shod', 'shoesX', 'shoesY', 'shoesZ']), joints: 14 });

/** The fall of `w` (one whose `w.fall.points` are set) onto `out`, NEAR_FALL. Returns `out`. */
export function packNearFall(out, w) {
  const f = w.fall;
  // (tumble-body.js pose: `const ahead = [Math.sin(w.heading), 0, -Math.cos(w.heading)];` and
  // `const shoes = f.phase === 'air' || f.phase === 'lie' || (f.phase === 'up' && !(f.shoes > 0)) ? null : [ahead, ahead];`,
  // then `body.pose(root, points, f.look ?? null, shoes)`)
  const ahead = [Math.sin(w.heading), 0, -Math.cos(w.heading)];
  const shoes = f.phase === 'air' || f.phase === 'lie' || (f.phase === 'up' && !(f.shoes > 0)) ? null : [ahead, ahead];
  const look = f.look ?? null;
  out.push(w.id, look ? 1 : 0, look ? look[0] : 0, look ? look[1] : 0, look ? look[2] : 0, shoes ? 1 : 0, shoes ? shoes[0][0] : 0, shoes ? shoes[0][1] : 0, shoes ? shoes[0][2] : 0);
  for (const point of f.points) out.push(point[0], point[1], point[2]);
  return out;
}

/** The falls of a packed list, by id: { points, look, shoes } (the test's and the tools' reading of NEAR_FALL). */
export function readNearFalls(packed) {
  const out = new Map(), width = NEAR_FALL.head.length + NEAR_FALL.joints * 3;
  for (let i = 0; i + width <= packed.length; i += width) {
    const r = Array.from(packed.slice(i, i + width)), points = [];
    for (let j = 0; j < NEAR_FALL.joints; j++) points.push(r.slice(9 + j * 3, 12 + j * 3));
    out.set(r[0], { points, look: r[1] ? r.slice(2, 5) : null, shoes: r[5] ? r.slice(6, 9) : null });
  }
  return out;
}
