// The Presidio's Lombard Gate (site.mjs, issue #725): four Colusa sandstone piers with their carvings, globe lamps
// and Presidio shields, the low stone walls and the two bronze cannons. main.js makes one call per frame:
//   presidioGate(scene, camera);
// Nothing is built while the camera is more than WAKE_M from the gate: the start costs one distance check a frame.
// Near it: two draws (the stone, bronze and wood in one vertex-coloured mesh; the four white globes), with
// materials of the kinds the game already compiles (park-life's props and glow). Collision: world.mjs adds the
// footprints from build.mjs gateFootprints. window.__presidioGate.info() reports the state for tests.
import * as T from 'three';
import data from './gate.json' with { type: 'json' };
import { ORIGIN, WAKE_M, HIDE_M } from './site.mjs';
import { buildGate } from './build.mjs';

let instance = null;

/** The one per-frame hook. */
export function presidioGate(scene, camera) {
  if (!instance || instance.scene !== scene) instance = createGate(scene);
  instance.update(camera);
  return instance;
}

export function createGate(scene) {
  const root = new T.Group(); root.name = 'Presidio Lombard Gate'; root.visible = false;
  scene.add(root);
  const state = { built: false, near: Infinity, triangles: 0, globes: 0 };

  function build() {
    const g = buildGate(data.ground);
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(g.pos, 3));
    geo.setAttribute('normal', new T.Float32BufferAttribute(g.nor, 3));
    geo.setAttribute('color', new T.Float32BufferAttribute(g.col, 3));
    geo.computeBoundingSphere();
    const stone = new T.Mesh(geo, new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.05 }));
    stone.name = 'Lombard Gate piers, walls and cannons'; stone.castShadow = true; stone.receiveShadow = true; stone.matrixAutoUpdate = false;
    root.add(stone);
    const globe = new T.InstancedMesh(new T.IcosahedronGeometry(0.19, 1), new T.MeshBasicMaterial({ color: 0xfff4dc }), g.globes.length);
    globe.name = 'Lombard Gate globe lamps';
    const m = new T.Matrix4();
    g.globes.forEach(([x, y, z], i) => globe.setMatrixAt(i, m.makeTranslation(x, y, z)));
    globe.computeBoundingSphere();
    root.add(globe);
    state.triangles = g.pos.length / 9 + g.globes.length * 80;
    state.globes = g.globes.length;
    state.built = true;
  }

  function update(camera) {
    const p = camera.position, d = Math.hypot(p.x - ORIGIN[0], p.z - ORIGIN[1]);
    state.near = d;
    if (!state.built && d < WAKE_M) build();
    if (state.built) root.visible = d < HIDE_M;
  }

  if (typeof window !== 'undefined') window.__presidioGate = { info: () => ({ ...state, visible: root.visible }) };
  return { scene, root, update, info: () => ({ ...state, visible: root.visible }) };
}
