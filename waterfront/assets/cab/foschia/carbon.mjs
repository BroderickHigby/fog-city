// Finish the exposed carbon on the packed Foschia, before any phone simplification.
// Run on a stock packed car with: node carbon.mjs input.glb output.glb
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { exactFilters } from '../../../load-time/exact-filters.mjs';

const clamp = n => Math.max(0, Math.min(1, n));

// Car-space metres: +Y up, -Z toward the nose. The patches made by opening() and grid() in
// build_foschia.py have a single atlas sample at (.5,.5). The original wheel lining does not.
function panelFor(node, material, patch, [x, y, z], surfaceNormal) {
  const side = Math.abs(x);
  if (material === 'trim_black') {
    if (patch) {
      if (node === 'body' && z < -2.15 && y < .35) return 'nose'; // front mouth
      if (node === 'body' && z > 1.70 && side > .85 && y > .37 && y < .72) return 'tail vent';
      if (node !== 'body' && side > .94 && y < .67) return 'side vent';
    } else if (node === 'body' && side > .80 && y > .19) {
      const rear = z > 0, dz = z - (rear ? 1.33 : -1.33), dy = y - (rear ? .355 : .335);
      const r = Math.hypot(dz, dy);
      if (r > .335 && r < .49 && surfaceNormal[1] * dy + surfaceNormal[2] * dz > .65 * r) return 'arch';
    }
  } else {
    if (patch && z < -1.63 && y < .35 && side < .89) return 'nose'; // splitter
    if (side > .85 && Math.abs(z) < 1 && y < .68) return 'rocker';
  }
  return null;
}

function faceNormal(a, b, c) {
  const ab = b.map((v, i) => v - a[i]), ac = c.map((v, i) => v - a[i]);
  const n = [
    ab[1] * ac[2] - ab[2] * ac[1],
    ab[2] * ac[0] - ab[0] * ac[2],
    ab[0] * ac[1] - ab[1] * ac[0],
  ];
  const length = Math.hypot(...n) || 1;
  return n.map(v => v / length);
}

// Reuse the original front corner’s weave at a finer, eight-tile-per-metre scale. The fibres keep
// their direction across triangles, the door shut line, and the bend down over the front lip.
function weave(panel, [x, y, z]) {
  let u, v;
  if (panel === 'arch') {
    const rear = z > 0;
    u = .4 * Math.atan2((rear ? 1.33 : -1.33) - z, y - (rear ? .355 : .335));
    v = Math.abs(x);
  } else if (panel === 'nose') {
    u = x; v = y + z;
  } else if (panel === 'tail vent') {
    u = x; v = y;
  } else {
    u = z; v = y - Math.abs(x);
  }
  return [Math.round(8 * u * 1024) / 1024, 1 - Math.round(8 * v * 1024) / 1024];
}

// A longitudinal crease, the same height on the fixed sill and on the door. Ease out over the
// rolled edges and leave the inner faces alone. Positions, including every silhouette, stay authored.
function rockerNormal([x, y, z], n) {
  if (n[0] * x <= 0) return n;
  const t = clamp((Math.abs(n[0]) - .70) / .24), blend = t * t * (3 - 2 * t);
  const height = y - .045 * z;
  // The upper face leans out, the rolled lip turns up to catch a narrow line of the real sky.
  const lip = (height - .165) / .036;
  const slope = -.18 - .12 * clamp((height - .23) / .18) + 1.04 * Math.exp(-(lip * lip));
  const length = Math.hypot(1, slope), target = [Math.sign(x) / length, slope / length, 0];
  const w = n.map((v, i) => v + blend * (target[i] - v)), norm = Math.hypot(...w) || 1;
  return w.map(v => v / norm);
}

function finishNode(doc, node) {
  const materials = ['carbon', 'trim_black'];
  const prim = {}, parts = {};
  for (const m of materials) {
    prim[m] = node.getMesh().listPrimitives().find(p => p.getMaterial().getName() === m);
    const attributes = Object.fromEntries(prim[m].listSemantics().map(name => [name, []]));
    parts[m] = { index: [], seen: new Map(), attributes };
  }
  if (prim.carbon.getAttribute('COLOR_0')) throw Error('Expected a stock Foschia without a vertex tint');
  parts.carbon.attributes.COLOR_0 = [];
  const at = node.getTranslation();
  for (const m of materials) {
    const p = prim[m];
    const index = p.getIndices().getArray();
    const pos = p.getAttribute('POSITION');
    const normal = p.getAttribute('NORMAL');
    const atlas = p.getAttribute('TEXCOORD_0');
    for (let i = 0; i < index.length; i += 3) {
      const ids = index.subarray(i, i + 3);
      const points = Array.from(ids, j => pos.getElement(j, []).map((v, k) => v + at[k]));
      const centre = points[0].map((_, k) => (points[0][k] + points[1][k] + points[2][k]) / 3);
      const patch = ids.every(j => atlas.getElement(j, []).every(v => v === .5));
      const panel = panelFor(node.getName(), m, patch, centre, faceNormal(...points));
      const out = parts[panel ? 'carbon' : m];
      for (let k = 0; k < 3; k++) {
        const j = ids[k], key = m + '/' + j + '/' + (panel ?? '');
        if (!out.seen.has(key)) {
          out.seen.set(key, out.seen.size);
          for (const [semantic, values] of Object.entries(out.attributes)) {
            let v;
            // Linear tint of the woven resin. White preserves the color of all other carbon.
            if (semantic === 'COLOR_0') v = panel ? [150, 143, 138] : [255, 255, 255];
            else if (semantic === 'TEXCOORD_1' && panel) v = weave(panel, points[k]);
            else if (semantic === 'NORMAL' && panel === 'rocker') v = rockerNormal(points[k], normal.getElement(j, []));
            else v = p.getAttribute(semantic).getElement(j, []);
            values.push(...v);
          }
        }
        out.index.push(out.seen.get(key));
      }
    }
  }
  const posBuffer = prim.carbon.getAttribute('POSITION').getBuffer();
  for (const m of materials) {
    const Index = parts[m].seen.size <= 65536 ? Uint16Array : Uint32Array;
    prim[m].getIndices().setArray(Index.from(parts[m].index));
    for (const [key, values] of Object.entries(parts[m].attributes)) {
      if (key === 'COLOR_0') {
        const color = doc.createAccessor().setBuffer(posBuffer).setType('VEC3').setArray(Uint8Array.from(values)).setNormalized(true);
        prim[m].setAttribute(key, color);
        continue;
      }
      const a = prim[m].getAttribute(key);
      // Canonical +0 keeps the packed positions and texture coordinates on their exact grid.
      a.setArray(key === 'NORMAL'
        ? Int16Array.from(values, v => Math.round(v * 32767))
        : Float32Array.from(values, v => v || 0));
    }
  }
}

export async function finishCarbon(glb) {
  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'meshopt.decoder': MeshoptDecoder,
    'meshopt.encoder': MeshoptEncoder,
  });
  const doc = await io.readBinary(glb);
  for (const name of ['body', 'door_FL', 'door_FR']) {
    const node = doc.getRoot().listNodes().find(n => n.getName() === name);
    finishNode(doc, node);
  }
  return exactFilters(Buffer.from(await io.writeBinary(doc)), { normalBits: 12 });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , source, target] = process.argv;
  await writeFile(target, await finishCarbon(await readFile(source)));
}
