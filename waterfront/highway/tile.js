// A city tile on its way into the game (city.js), made ready for the highway that view.js draws.
import * as T from 'three';
import { GROUND, TUNNEL, highwayLines, highwaysAt } from './index.mjs';
import { sections } from './sections.mjs';

const ROOM = 5;
const inZone = (x, z) => x > -7440 && x < -4753 && z > -1800 && z < 1019;
/** Take the flat ribbons of these roads out of a tile (view.js draws them), and the ground out of the tunnels' mouths. */
export function clearHighwayTile(root) {
  const v = new T.Vector3();
  const drop = (mesh, gone) => {
    const geo = mesh.geometry, idx = geo.index, pos = geo.getAttribute('position'), keep = [];
    if (!idx) return;
    for (let i = 0; i < idx.count; i += 3) {
      const m = [0, 0, 0], t = [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)];
      for (const j of t) { v.fromBufferAttribute(pos, j).applyMatrix4(mesh.matrixWorld); m[0] += v.x / 3; m[1] += v.y / 3; m[2] += v.z / 3; }
      if (!gone(...m)) keep.push(...t);
    }
    if (keep.length < idx.count) geo.setIndex(keep);
  };
  root.updateWorldMatrix(true, true);
  root.traverse(mesh => {
    if (!mesh.isMesh) return;
    const name = mesh.material?.name ?? '';
    if (/freeway/.test(name + mesh.name)) drop(mesh, (x, y, z) => inZone(x, z));
    else if (name === 'ground' || name === 'fc:ground') drop(mesh, (x, y, z) => inTunnel(x, y, z) || mouths().some(m => {
      const px = x - m.x, pz = z - m.z, along = (px * m.dx + pz * m.dz) * m.dir, off = pz * m.dx - px * m.dz;
      return along > -2.6 && along < 4.5 && off > -m.left - .6 && off < m.right + .6 && y > m.y + .3;
    }));
  });
}
/** A bit of the hill that comes through a tunnel's wall, where another road is cut into the hill beside it. */
const inTunnel = (x, y, z) => inZone(x, z) && highwaysAt(x, z, 1.2).some(h => h.kind === TUNNEL && y > h.y - .5 && y < h.y + ROOM + .4);
let found = null;
const mouths = () => found ??= highwayLines().flatMap(line => sections(line).flatMap((c, i, all) => c.kind === TUNNEL && c.drawLeft + c.drawRight > 8 ? [-1, 1].filter(d => all[i + d] && all[i + d].kind === GROUND).map(dir => ({ ...c, dir })) : []));
