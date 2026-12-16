// The web game's own fare markers in Node: waterfront/markers.js (a page file, but one that needs
// only three.js) made as main.js makes it, `createMarkers(scene, ground, !promenade)`, and shown as
// main.js shows it each frame, `markers(fare, fareTarget(fare), seconds, car)`.
//
// export-scene.mjs takes each piece's shape from it (fare-marks.fcm), export-reference.mjs records
// where it puts each piece for the Swift tests (FareTests), and fares.spec-node.mjs holds the drive
// core's mark rows (fare-session.mjs marks) to what it draws.
import * as THREE from 'three';
import { createMarkers } from '../../waterfront/markers.js';

/** The pieces of a fare's mark, by their names in fare-marks.fcm (each `<piece>-<kind>`); the stand-in rider is one more. */
export const FARE_PIECES = Object.freeze(['band', 'disc', 'column-wide', 'column-narrow', 'beacon', 'halo', 'chevron']);
export const FARE_KINDS = Object.freeze(['pickup', 'drop']);

/**
 * markers.js made with the drive's `ground(x, z)` and, as main.js decides it, a stand-in rider
 * only when there is no crowd. Returns `show(fare, target, seconds, car)` (markers.js's own), the
 * markers' group, its pieces by name (`column` is the shells' group and `rider` the stand-in
 * rider's; `chevron` the chevrons' instanced mesh) and `drawn()`.
 *
 * `drawn()` after a show: how the app should place each piece of fare-marks.fcm to draw what
 * markers.js draws. The file has each piece's shape as markers.js builds it, its own turn baked in
 * (export-scene.mjs exportFareMarks), so a piece's place is its world matrix with that first turn
 * taken out. `{ kind, pieces: { [name]: { matrix, opacity } or null while hidden }, standIn:
 * matrix or null, chevrons: [matrix] }`, matrices column-major as three.js keeps them (the
 * chevrons' in 32-bit floats, as its instanced mesh keeps them); null with no stop marked.
 */
export function gameMarkers(ground, fallbackRider) {
  const scene = new THREE.Scene();
  const show = createMarkers(scene, ground, fallbackRider);
  const group = scene.children[0];
  const of = (type, test = () => true) => group.children.find((c) => c.geometry?.type === type && test(c.geometry.parameters));
  const column = group.children.find((c) => c.isGroup && c.children[0]?.geometry?.type === 'CylinderGeometry');
  const pieces = {
    band: of('RingGeometry', (q) => q.innerRadius > 1),
    disc: of('CircleGeometry'),
    'column-wide': column?.children[0],
    'column-narrow': column?.children[1],
    beacon: of('OctahedronGeometry'),
    halo: of('RingGeometry', (q) => q.innerRadius < 1),
    chevron: group.children.find((c) => c.isInstancedMesh),
    column,
    rider: group.children.find((c) => c.isGroup && c.children[0]?.geometry?.type === 'CapsuleGeometry'),
  };
  for (const [name, piece] of Object.entries(pieces)) if (!piece) throw new Error(`waterfront/markers.js has no ${name} now (update visionos/tools/game-markers.mjs)`);
  if (pieces['column-wide'].geometry.parameters.radiusTop < pieces['column-narrow'].geometry.parameters.radiusTop) throw new Error('markers.js\'s light column has its shells in another order now');
  // (each piece's own turn as markers.js made it, which the file's shapes have baked in)
  const baked = new Map();
  for (const name of FARE_PIECES) {
    const piece = pieces[name];
    piece.updateMatrix();
    baked.set(name, piece.matrix.clone().invert());
  }
  const shown = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
  function drawn() {
    if (!group.visible) return null;
    scene.updateMatrixWorld(true);
    const out = { kind: '#' + pieces.band.material.color.getHexString(), pieces: {}, standIn: null, chevrons: [] };
    for (const name of FARE_PIECES.filter((n) => n !== 'chevron')) {
      const piece = pieces[name];
      out.pieces[name] = shown(piece) ? { matrix: piece.matrixWorld.clone().multiply(baked.get(name)).elements, opacity: piece.material.opacity } : null;
    }
    if (shown(pieces.rider)) out.standIn = [...pieces.rider.matrixWorld.elements];
    const arrows = pieces.chevron;
    if (shown(arrows)) for (let i = 0; i < arrows.count; i++) out.chevrons.push(Array.from(arrows.instanceMatrix.array.subarray(i * 16, i * 16 + 16)));
    return out;
  }
  return { show, group, pieces, drawn };
}
