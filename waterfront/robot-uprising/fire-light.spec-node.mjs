// Issue 550, test 5: "The ground, near walls, near robots and the player's jacket turn warm in the light of the fire, by day and at night."
// (seen on Dec 30: the street and the car shone, the houses beside them stayed black: the light hung 4.4 m high, under a fire of 12 m)
import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, MathUtils, Scene, Vector3 } from 'three';
import { createExplosions } from './explosions.js';
import { createEffects } from './effects.js';
import { fcUniforms } from '../../src/render/materials.ts';

const DT = 1 / 60, WALL = 10; // (the houses of a usual street are 10 m from its middle)
/** What a spot light of three.js sends to a surface at `at` that looks along `way` (unit): its cone, its distance, the angle on the surface. */
function arrives(lamp, at, way) {
  if (!lamp.visible) return 0;
  const to = lamp.position.clone().sub(new Vector3(...at)), d = to.length(), l = to.divideScalar(d), down = lamp.position.clone().sub(lamp.target.position).normalize();
  const cone = MathUtils.smoothstep(l.dot(down), Math.cos(lamp.angle), Math.cos(lamp.angle * (1 - lamp.penumbra)));
  return lamp.intensity * cone * Math.max(0, 1 - (d / lamp.distance) ** 4) ** 2 / Math.max(d ** lamp.decay, .01) * Math.max(0, l.dot(new Vector3(...way)));
}
/** One explosion of this seed at the middle of a street, `t` s after it began. */
function fire(seed, day) {
  let s = seed; const random = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  const scene = new Scene(), group = new Group(), booms = createExplosions(group, scene, random), lamp = scene.getObjectByName('uprising:boom-light'); booms.day = day;
  booms.start(0, 0, 0); let t = 0;
  return { lamp, to(at) { while (t < at - 1e-6) { booms.frame(DT); t += DT; } return lamp; } };
}
const wall = (lamp, high) => arrives(lamp, [WALL, high, 0], [-1, 0, 0]), street = (lamp, x) => arrives(lamp, [x, 0, 0], [0, 1, 0]);

test('the walls beside an explosion turn warm up to the second floor, not the street alone', () => {
  for (const day of [0, 1]) for (let seed = 1; seed <= 8; seed++) {
    const f = fire(seed * 977, day);
    for (const t of [.15, .4]) {
      const lamp = f.to(t), under = street(lamp, 0);
      for (const high of [1, 2, 3, 4, 5]) assert.ok(wall(lamp, high) > under * .25, `seed ${seed}, ${t} s, ${high} m up: ${wall(lamp, high).toFixed(2)}, the street under the fire ${under.toFixed(2)}`);
    }
  }
});

test('the light lasts as long as the fire is bright, and then the headlights have their places again', () => {
  for (let seed = 1; seed <= 8; seed++) {
    const f = fire(seed * 977, 0), first = street(f.to(.05), WALL), late = street(f.to(.8), WALL);
    assert.ok(late > first * .12, `seed ${seed}: ${(late / first).toFixed(3)} of the first light at 0.8 s`);
    assert.equal(f.to(1.9).visible, false, 'the lamp is out');
  }
});

test('at night the street lamps light the smoke, not a sun: it is dark before the fire; the fire itself shines as strongly as by day', () => {
  // (seen on Dec 30: nobody told the smoke that it was night, and gray balls hung in the dark street)
  const was = fcUniforms.fcNight.value, seen = {};
  try {
    for (const night of [0, 1]) {
      fcUniforms.fcNight.value = night; let n = 1; const scene = new Scene(), fx = createEffects(scene, () => (n = (n * 16807 + 11) % 2147483647) / 2147483647);
      fx.broke({ id: 1, x: 0, y: 0, z: 0, heading: 0, drop: 0, lost: 0 }, 0, 0); fx.frame(DT); fx.frame(DT);
      const days = ['uprising:fire', 'uprising:boom-ball', 'uprising:boom-tower', 'uprising:boom-burst'].map((name) => scene.getObjectByName(name).material.uniforms.day.value);
      assert.equal(new Set(days).size, 1, days.join(' ')); seen[night] = { sky: days[0], light: scene.getObjectByName('uprising:boom-light').intensity }; fx.dispose();
    }
  } finally { fcUniforms.fcNight.value = was; }
  assert.equal(seen[0].sky, 1); assert.ok(seen[1].sky > .15 && seen[1].sky < .45, `${seen[1].sky}`);
  assert.equal(seen[1].light, seen[0].light);
});
