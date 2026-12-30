// The speed blur's screen boxes (look/speed-blur.js): every point the shader's onCar() calls a car falls inside its car's box,
// so testing the box first changes no pixel; a corner behind the camera gives the whole screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { carScreenBox } from './speed-state.mjs';

// A pinhole camera at the origin looking down -z, 60 degrees tall, square screen.
const t = Math.tan(Math.PI / 6);
const project = (x, y, z) => (z < -0.01 ? [x / (-z * t) * .5 + .5, y / (-z * t) * .5 + .5] : null);
// The shader's onCar() for one car, in world space.
const onCar = (c, p) => {
  const fx = Math.sin(c.heading), fz = -Math.cos(c.heading), g = c.pitch ? Math.tan(c.pitch) : 0;
  const dx = p.x - c.x, dy = p.y - (c.y ?? 0), dz = p.z - c.z;
  const along = dx * fx + dz * fz, side = dx * -fz + dz * fx, up = dy - along * g;
  return Math.abs(along) < 2.75 && Math.abs(side) < 1.3 && up > .05 && up < 2.4;
};

test('every point that onCar() takes for the car is inside its screen box', () => {
  let r = 1;
  const rand = () => { r = (Math.imul(r, 1664525) + 1013904223) >>> 0; return r / 4294967296; };
  for (const c of [{ x: 0, y: -1.5, z: -7, heading: 0 }, { x: 3, y: -1, z: -20, heading: 1.1, pitch: .08 }, { x: -6, y: -2, z: -40, heading: 2.9, pitch: -.1 }]) {
    const box = carScreenBox(c, project);
    let inside = 0;
    for (let i = 0; i < 20000; i++) {
      const p = { x: c.x + (rand() - .5) * 8, y: (c.y ?? 0) + (rand() - .5) * 6, z: c.z + (rand() - .5) * 8 };
      if (!onCar(c, p)) continue;
      const q = project(p.x, p.y, p.z);
      assert.ok(q && q[0] >= box[0] - 1e-9 && q[0] <= box[2] + 1e-9 && q[1] >= box[1] - 1e-9 && q[1] <= box[3] + 1e-9, `point ${JSON.stringify(p)} outside ${box}`);
      inside++;
    }
    assert.ok(inside > 200);
    assert.ok(box[2] - box[0] < 1 && box[3] - box[1] < 1, 'a car ahead covers part of the screen, not all of it');
  }
});

test('a car round the camera is tested everywhere', () => {
  assert.deepEqual(carScreenBox({ x: 0, y: -1, z: 0, heading: 0 }, project), [-1, -1, 2, 2]);
});
