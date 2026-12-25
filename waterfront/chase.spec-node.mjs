import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3 } from 'three';
import { createChase } from './chase.js';

const openStreet = () => ({ cells: new Map(), cellBoxes: new Map(), groundIndex: new Map(), heightfields: [], ground: [] });
const bearing = (camera) => { const d = camera.getWorldDirection(new Vector3()); return Math.atan2(d.x, -d.z); };

/** Seconds until the view has made 90 % of a look of 1 rad. */
function lookTime(fps) {
  const camera = new PerspectiveCamera(56, 1.7, 0.15, 1000), chase = createChase(camera, openStreet());
  const car = { x: 0, y: 0, z: 0, heading: 0, speed: 0, lateral: 0 };
  chase(car, 0, true);
  for (let frame = 1; frame < 3 * fps; frame++) {
    chase(car, 1 / fps, false, 0, { yaw: 1, pitch: 0, userLooking: true });
    if (bearing(camera) > 0.9) return frame / fps;
  }
  return Infinity;
}

test('the view goes with the mouse in a tenth of a second or so, whatever the frame rate', () => {
  for (const fps of [120, 60, 30, 15]) assert.ok(lookTime(fps) <= 0.1 + 1 / fps, `${fps} fps: ${lookTime(fps)} s`);
});

test('a look all the way round keeps the camera at its distance from the car', () => {
  const camera = new PerspectiveCamera(56, 1.7, 0.15, 1000), chase = createChase(camera, openStreet());
  const car = { x: 3, y: 0, z: -4, heading: 0.4, speed: 0, lateral: 0 };
  chase(car, 0, true);
  const far = Math.hypot(camera.position.x - car.x, camera.position.z - car.z);
  for (let i = 1; i <= 120; i++) {
    chase(car, 1 / 60, false, 0, { yaw: (i / 120) * 2 * Math.PI, pitch: 0, userLooking: true });
    const now = Math.hypot(camera.position.x - car.x, camera.position.z - car.z);
    assert.ok(Math.abs(now - far) < 0.3, `frame ${i}: ${now} m against ${far} m`);
  }
});
