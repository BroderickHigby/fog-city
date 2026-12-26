import { heightOnField } from '../../src/sim/world.ts';
import { regradeGround, regradePavement } from '../marine-drive/render.js';
import { benchSource, nearBench } from './road-bench.mjs';
import { levelSource } from '../road-level/index.mjs';
import { telegraphSource } from './telegraph.mjs';

// Keep the baked road's lift over the graded terrain. TileStreamer then
// splits the ribbon on the same triangles used by wheels and pedestrians.
// A ribbon runs a few metres past its own tile, so `fieldAt` gives the
// neighbour's ground there.
export function prepareTelegraphMesh(root, ground, fieldAt = () => ground) {
  const source = levelSource(ground) ?? telegraphSource(ground) ?? benchSource(ground);
  const graded = (x, z) => {
    const field = fieldAt(x, z);
    if (!field || x < field.x0 || x > field.x0 + 500 || z < field.z0 || z > field.z0 + 500) return null;
    const from = levelSource(field) ?? telegraphSource(field) ?? benchSource(field);
    return from ? { base: heightOnField(from.original, x, z), graded: heightOnField(field, x, z) } : null;
  };
  if (!source && !nearBench(ground)) return;
  root.updateMatrixWorld(true);
  root.traverse(mesh => {
    if (!mesh.isMesh) return;
    if (source && mesh.material?.name === 'ground') regradeGround(mesh, source.original, ground, source.changed, source.base);
    if (mesh.material?.name === 'road') regradePavement(mesh, graded);
  });
}
