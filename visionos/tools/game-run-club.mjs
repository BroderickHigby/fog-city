// The Marina run club's own things as the web game builds them (waterfront/marina-trail/run-club.js
// buildProps), made in Node with its page drawing nothing (game-crowd.mjs withoutPage): the club is
// made on flat ground and drawn once with its camera at the bench, which builds them, and the
// shapes are read back. The chalkboard (its frame and slate, and the lettered sign on it) is a
// piece the knocks move, held about its own base; the lead runner's towel and refill bottles at the
// bench's end are one mesh where the club stands. The coffee truck and its board come from a model
// file the page loads by URL (public/models/props/coffee-truck.glb, which export-scene reads itself),
// so they do not load here: only their places, as the club's `loose` records them.
import { withoutPage } from './game-crowd.mjs';
import { RUN_CLUB } from '../core/run-club.mjs';

/** The truck's model and the node of it that is the truck's own board (run-club.js buildProps). */
export const RUN_CLUB_TRUCK = Object.freeze({ file: 'public/models/props/coffee-truck.glb', board: 'chalkboard_sign' });

/**
 * The club's things: `board` { meshes: [{ geometry (in the board's own frame: about its base, as
 * the piece view holds it), material }] }, `towel` { geometry (about the bench, on the ground's
 * level: its own `by` less the ground), material }, and the club's finishes as the game sets them.
 */
export async function gameRunClubThings() {
  const warn = console.warn;
  // (the runners', the visitors' and the truck's files load by URL, which cannot here: their warnings are expected)
  console.warn = (...args) => { if (!/^Marina (Run Club|Green)/.test(String(args[0]))) warn(...args); };
  try {
    return await withoutPage(async () => {
      const T = await import('three');
      const { createRunClub } = await import('../../waterfront/marina-trail/run-club.js');
      const { createKnocks } = await import('../../waterfront/knockables/knocks.mjs');
      const scene = new T.Scene();
      const [bx, bz] = RUN_CLUB.bench;
      const club = createRunClub(scene, () => 0, 1, createKnocks());
      club.update(1 / 60, { x: bx, z: bz });
      // (let the loads that cannot be made here fail before the page's stand-ins go)
      await new Promise((resolve) => setTimeout(resolve, 20));
      const group = scene.getObjectByName('Marina Run Club');
      const towel = group.getObjectByName('run club towel and bottles');
      const loose = group.getObjectByName('Marina Run Club loose things');
      if (!towel?.isMesh || !loose) throw new Error('run-club.js builds its things another way now');
      // (the piece view's holders, in the order the club adds them: the board now, the truck's two when its file loads)
      if (loose.children.length !== 1) throw new Error(`the run club holds ${loose.children.length} pieces before its truck loads, not the board alone`);
      const holder = loose.children[0];
      const meshes = holder.children.map((mesh) => {
        mesh.updateMatrix();
        return { geometry: mesh.geometry.clone().applyMatrix4(mesh.matrix), material: mesh.material, name: mesh.name };
      });
      towel.updateMatrix();
      const geometry = towel.geometry.clone().applyMatrix4(towel.matrix).translate(-bx, 0, -bz);
      return { T, board: { key: RUN_CLUB.loose.clubBoard.key, meshes }, towel: { geometry, material: towel.material } };
    });
  } finally {
    console.warn = warn;
  }
}
