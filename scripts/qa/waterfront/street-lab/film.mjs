// The game's own camera in the street lab, and how much of its picture the cars of a chase take.
//
//   const film = createFilm(lab), seen = [];
//   await playMission(lab, row, { look: film.look, each: (m) => seen.push(film.cover(m.chases[0].pack.list)) });
//   seen: how much of the picture they take (0 to 1), frame by frame
import * as T from 'three';
import { createChase } from '../../../../waterfront/chase.js';
import { carsAmong } from '../../../../waterfront/chase-room.mjs';
import { DT } from './core.mjs';

/** So many rays across and down the picture. A car farther from the camera than `farM` takes too little to count. */
const GRID = Object.freeze({ across: 32, down: 20, farM: 16 });

/** A car as two boxes, its body and its cabin, seen from the camera's place `o`: what a ray (dx, dy, dz) meets first, m, or Infinity. */
const boxes = (car, o, { length, width, height }) => {
  const s = Math.sin(car.heading), c = Math.cos(car.heading), ox = o.x - car.x, oz = o.z - car.z, along = ox * s - oz * c, across = ox * c + oz * s, y = car.y;
  return [[-length / 2, length / 2, width / 2, y + 0.25, y + height * 0.6], [-length / 2 + 0.3, length / 2 - 1.3, width / 2 - 0.1, y + height * 0.6, y + height]].map(([a0, a1, half, y0, y1]) => (dx, dy, dz) => {
    let near = 0, far = Infinity;
    for (const [from, way, low, top] of [[along, dx * s - dz * c, a0, a1], [across, dx * c + dz * s, -half, half], [o.y, dy, y0, y1]]) {
      if (Math.abs(way) < 1e-9) { if (from < low || from > top) return Infinity; continue; }
      const a = (low - from) / way, b = (top - from) / way;
      near = Math.max(near, Math.min(a, b)); far = Math.min(far, Math.max(a, b));
    }
    return far >= near ? near : Infinity;
  });
};
const first = (list, d) => list.reduce((least, hit) => Math.min(least, hit(d.x, d.y, d.z)), Infinity);

/** `aspect`: the picture's width by its height. */
export function createFilm(lab, { aspect = 1.6 } = {}) {
  const camera = lab.camera, chase = createChase(camera, lab.world), d = new T.Vector3();
  let begun = false;
  Object.assign(chase.rig, { boom: 0.9, rise: 0.7, aim: 1 }); // (the Foschia's, cars/index.js)
  camera.aspect = aspect; camera.near = 0.15; camera.updateProjectionMatrix();
  return {
    camera,
    /** As main.js puts it, each frame: behind the player's car, or where a mission's scene (`shot`) wants it. */
    look(shot) {
      const car = lab.car, dt = 2 * DT;
      chase.near = T.MathUtils.damp(chase.near, shot?.near ?? 0, 5, dt); chase.high = T.MathUtils.damp(chase.high, shot?.high ?? 0, 2.5, dt);
      chase.cars = carsAmong([...lab.traffic.nearby(car), ...lab.traffic.overhead(car), ...(lab.parked?.circles(car) ?? [])]);
      chase(car, dt, !begun); begun = true;
      if (shot?.to) { camera.position.set(shot.x, shot.y, shot.z); camera.lookAt(shot.to.x, shot.to.y, shot.to.z); }
      camera.updateMatrixWorld();
    },
    /** The next play starts somewhere else. */
    cut() { begun = false; chase.high = chase.near = 0; },
    /** How much of the picture the hunters of a chase take (0 to 1), less what stands behind the player's own car. */
    cover(hunters) {
      const o = camera.position, near = hunters.filter((h) => Number.isFinite(h.x) && Math.hypot(h.x - o.x, h.z - o.z) < GRID.farM);
      if (!near.length) return 0;
      const theirs = near.flatMap((h) => boxes(h, o, { length: h.v0?.model?.lengthM ?? 4.7, width: h.v0?.model?.bodyWidthM ?? 1.95, height: h.v0?.model?.dimensions?.bodyHeight ?? 1.75 }));
      const own = boxes(lab.car, o, { length: 4.5, width: 1.95, height: 1.15 });
      let n = 0;
      for (let j = 0; j < GRID.down; j++) for (let i = 0; i < GRID.across; i++) {
        d.set(((i + 0.5) / GRID.across) * 2 - 1, 1 - ((j + 0.5) / GRID.down) * 2, 0.5).unproject(camera).sub(o).normalize();
        const at = first(theirs, d);
        if (at < Infinity && at < first(own, d)) n++;
      }
      return n / (GRID.across * GRID.down);
    },
  };
}
