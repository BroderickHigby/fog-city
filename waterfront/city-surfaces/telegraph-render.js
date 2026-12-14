import { heightOnField } from '../../src/sim/world.ts';
import { regradeGround, regradePavement } from '../marine-drive/render.js';
import { telegraphSource } from './telegraph.mjs';

// Keep the baked road's lift over the graded terrain. TileStreamer then
// splits the ribbon on the same triangles used by wheels and pedestrians.
export function prepareTelegraphMesh(root, ground) {
  const source = telegraphSource(ground);
  if (!source) return;
  root.updateMatrixWorld(true);
  root.traverse(mesh => {
    if (!mesh.isMesh) return;
    if (mesh.material?.name === 'ground') regradeGround(mesh, source.original, ground, source.changed);
    if (mesh.material?.name === 'road') regradePavement(mesh, (x, z) => {
      if (x < ground.x0 || x > ground.x0 + 500 || z < ground.z0 || z > ground.z0 + 500) return null;
      return { base: heightOnField(source.original, x, z), graded: heightOnField(ground, x, z) };
    });
  });
}
