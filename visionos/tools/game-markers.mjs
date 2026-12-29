// The web game's own fare markers in Node: waterfront/markers.js (a page file, but one that needs
// only three.js) made as main.js makes it, `createMarkers(scene, ground, !promenade)`, and shown as
// main.js shows it each frame, `markers(fare, fareTarget(fare), seconds, car)`.
//
// export-scene.mjs takes each piece's shape from it (fare-marks.fcm) and the pictures of its three
// shaders (the pool of light, the curtain, the beam), export-reference.mjs records where it puts
// each piece for the Swift tests (FareTests), and fares.spec-node.mjs holds the drive core's mark
// rows (fare-session.mjs marks) to what it draws.
import * as THREE from 'three';
import { createMarkers } from '../../waterfront/markers.js';
import { FARE_MARK, curtainTurn, poolLight } from '../core/fare-session.mjs';

/**
 * The pieces of a fare's mark, by their names in fare-marks.fcm (each `<piece>-<kind>`); the
 * stand-in rider is one more. The beam is the app's own shape for the game's: the game's open
 * cylinder lit along its middle as seen from the eye (`mid = abs(dot(normalize(vN.xz),
 * normalize(vV.xz)))`) is, seen from the side, a strip as wide as the cylinder turned to the eye
 * with its light falling off as `1 - s * s` across it (`mid` squared, s from -1 to 1): the app
 * turns the strip about the vertical to face the eye.
 */
export const FARE_PIECES = Object.freeze(['band', 'disc', 'curtain', 'beam', 'beacon', 'halo']);
export const FARE_KINDS = Object.freeze(['pickup', 'drop']);

/** Each shader's lines this file's pictures and the core's rows mirror (with FARE_MARK's numbers in them). */
const C = FARE_MARK.curtain, P = FARE_MARK.pool, B = FARE_MARK.beam;
export const MARK_SHADERS = Object.freeze({
  disc: [`float r = length(vP) / ${P.edge};`, `float band = exp(-pow((r - 1.0) * ${P.sharp.toFixed(1)}, 2.0));`, `float pool = smoothstep(${P.reach}, 0.0, r) * ${P.depth};`,
    `gl_FragColor = vec4(color, clamp((pool + band) * opacity * ${P.gain}, 0.0, 1.0));`],
  curtain: [`float fade = pow(1.0 - vU.y, ${C.fade});`, `float shimmer = ${C.shimmer[0]} + ${C.shimmer[1]} * sin(vU.x * ${C.waves} + time * ${C.rate.toFixed(1)});`,
    'gl_FragColor = vec4(color, fade * shimmer * opacity);'],
  beam: ['float mid = abs(dot(normalize(vN.xz), normalize(vV.xz)));', `float a = pow(mid, ${B.middle.toFixed(1)}) * pow(1.0 - vH, ${B.fade});`, 'gl_FragColor = vec4(color, a * opacity);'],
});

/**
 * markers.js made with the drive's `ground(x, z)` and, as main.js decides it, a stand-in rider
 * only when there is no crowd. Returns `show(fare, target, seconds, car)` (markers.js's own), the
 * markers' group, its pieces by name (`beam` the game's column; `rider` the stand-in rider's
 * group) and `drawn()`.
 *
 * `drawn()` after a show: how the app should place each piece of fare-marks.fcm to draw what
 * markers.js draws. The file has each piece's shape as markers.js builds it, its own turn baked in
 * (export-scene.mjs exportFareMarks), so a piece's place is its world matrix with that first turn
 * taken out; the curtain's then turned as its shimmer is (curtainTurn of the shader's `time`), and
 * the beam's as markers.js places the column (the app turns it to the eye about its foot). `{
 * kind, pieces: { [name]: { matrix, opacity } or null while hidden }, standIn: matrix or null }`,
 * the opacity each piece's paint's or shader's `opacity` (the pool's that times its gain and its
 * peak, as its picture is drawn), matrices column-major as three.js keeps them; null with no stop
 * marked.
 */
export function gameMarkers(ground, fallbackRider) {
  const scene = new THREE.Scene();
  const show = createMarkers(scene, ground, fallbackRider);
  const group = scene.children[0];
  const of = (type, test = () => true) => group.children.find((c) => c.geometry?.type === type && test(c.geometry.parameters));
  const pieces = {
    band: of('RingGeometry', (q) => q.innerRadius > 1),
    disc: of('CircleGeometry'),
    curtain: of('CylinderGeometry', (q) => q.radiusTop === C.radius),
    beam: of('CylinderGeometry', (q) => q.radiusTop === B.radius),
    beacon: of('OctahedronGeometry'),
    halo: of('RingGeometry', (q) => q.innerRadius < 1),
    rider: group.children.find((c) => c.isGroup && c.children[0]?.geometry?.type === 'CapsuleGeometry'),
  };
  for (const [name, piece] of Object.entries(pieces)) if (!piece) throw new Error(`waterfront/markers.js has no ${name} now (update visionos/tools/game-markers.mjs)`);
  for (const [name, lines] of Object.entries(MARK_SHADERS)) {
    const text = pieces[name].material.fragmentShader ?? '';
    for (const line of lines) if (!text.includes(line)) throw new Error(`markers.js's ${name} shader has no \`${line}\` now (update FARE_MARK, game-markers.mjs and the app's pictures)`);
  }
  // (each piece's own turn as markers.js made it, which the file's shapes have baked in)
  const baked = new Map();
  for (const name of FARE_PIECES) {
    const piece = pieces[name];
    piece.updateMatrix();
    baked.set(name, piece.matrix.clone().invert());
  }
  const opacityOf = (piece) => piece.material.uniforms?.opacity?.value ?? piece.material.opacity;
  const shown = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
  const turn = new THREE.Matrix4();
  function drawn() {
    if (!group.visible) return null;
    scene.updateMatrixWorld(true);
    const out = { kind: '#' + pieces.band.material.color.getHexString(), pieces: {}, standIn: null };
    for (const name of FARE_PIECES) {
      const piece = pieces[name];
      if (!shown(piece)) { out.pieces[name] = null; continue; }
      const m = piece.matrixWorld.clone().multiply(baked.get(name));
      if (name === 'curtain') m.multiply(turn.makeRotationY(curtainTurn(piece.material.uniforms.time.value)));
      // (the pool's picture holds its light over its peak: the app draws it at the shader's opacity times its gain and that peak)
      out.pieces[name] = { matrix: m.elements, opacity: name === 'disc' ? Math.min(1, opacityOf(piece) * P.gain * P.peak) : opacityOf(piece) };
    }
    if (shown(pieces.rider)) out.standIn = [...pieces.rider.matrixWorld.elements];
    return out;
  }
  return { show, group, pieces, drawn };
}

/**
 * The pictures the app lays on the three shaded pieces, one byte of opacity a texel, top row first
 * (the top of the picture at uv.y 1, as three.js lays a picture): with the piece's colour and the
 * row's opacity they draw what each shader draws.
 * - disc: `(pool + band) / peak` over the circle's uvs (its square, the disc's diameter across)
 * - curtain: `fade * shimmer` at time 0 round the cylinder's uvs (the shimmer's 12 waves)
 * - beam: `(1 - s * s) * pow(1.0 - vH, fade)` across the strip and up it
 */
export function markPictures({ disc = 256, curtainWidth = 768, curtainHeight = 64, beamWidth = 64, beamHeight = 256 } = {}) {
  const byte = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
  const grid = (w, h, f) => {
    const out = new Uint8Array(w * h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) out[j * w + i] = byte(f((i + 0.5) / w, 1 - (j + 0.5) / h));
    return { width: w, height: h, alpha: out };
  };
  return {
    disc: grid(disc, disc, (u, v) => {
      const x = (u * 2 - 1) * P.radius, y = (v * 2 - 1) * P.radius;
      return poolLight(Math.hypot(x, y) / P.edge) / P.peak;
    }),
    curtain: grid(curtainWidth, curtainHeight, (u, v) => (1 - v) ** C.fade * (C.shimmer[0] + C.shimmer[1] * Math.sin(u * C.waves))),
    beam: grid(beamWidth, beamHeight, (u, v) => { const s = u * 2 - 1; return (1 - s * s) * (1 - v) ** B.fade; }),
  };
}
