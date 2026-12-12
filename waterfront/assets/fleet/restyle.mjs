// Offline refit of Fog City's original textured fleet. The in-tree legacy exporter builds
// different bodies. Read the last unmodified release so this operation is repeatable.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import * as T from 'three';
import specs from '../../../src/render/vehicle-models.json' with { type: 'json' };
import { compactMaps } from './compact-maps.mjs';
import { modernWheels } from './wheels.mjs';

const original = 'c39fc2ba1ef0e5f5932f218b4c66f411f478c95b';
const root = fileURLToPath(new URL('../../../', import.meta.url));
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

// Heights of the belt, lens centre and tail lamp in the source mesh. The remaining
// dimensions set the new shoulder height, windscreen rake and rear roof sweep, in metres.
const profiles = {
  sedan: { belt: 0.9, head: 0.646, tail: 0.91, width: 0.81, rise: 0.064, rake: 0.13, sweep: 0.18 },
  'compact-hatch': { belt: 0.86, head: 0.626, tail: 0.86, width: 0.78, rise: 0.082, rake: 0.13, sweep: -0.15 },
  'utility-suv': { belt: 1.05, head: 0.815, tail: 1.04, width: 0.84, rise: 0.105, rake: 0.095, sweep: -0.12 },
  'short-pickup': { belt: 1.08, head: 0.84, tail: 0.94, width: 0.84, rise: 0.08, rake: 0.075, sweep: 0.08 },
  'cargo-van': { belt: 1.1, head: 0.76, tail: 0.96, width: 0.85, rise: 0.04, rake: 0.08, sweep: 0 },
};
const electric = {
  'bay-fastback': { base: 'sedan', rake: 0.2, sweep: 0.27, rise: 0.023 },
  'bay-crossover': { base: 'utility-suv', rake: 0.15, sweep: -0.23, rise: 0.026 },
};
const smooth = T.MathUtils.smoothstep;
const vector = (x, y, z) => new T.Vector3(x, y, z);

function form({ belt, rise, rake, sweep, base }, height) {
  return (x, y, z) => {
    const upper = smooth(y, belt - 0.1, height);
    const shoulder = smooth(y, 0.46, belt) * (1 - upper);
    const nose = 1 - smooth(z, -1.9, -0.6);
    const aboveWheels = smooth(y, 0.73, 0.92);
    // Swept greenhouse, rising belt, wider rear haunches and a shallow scallop below the doors.
    const side = smooth(Math.abs(x), 0.51, 0.81) * (1 - smooth(Math.abs(x), 0.87, 0.94));
    const hip = 0.026 * shoulder * aboveWheels * (0.65 + 0.35 * smooth(z, 0.55, 1.1));
    const hollow = 0.021 * smooth(y, 0.2, 0.4) * (1 - smooth(y, 0.4, 0.77)) * (1 - smooth(Math.abs(z), 0.54, 0.94));
    const hood = smooth(y, 0.26, belt - 0.18) * nose;
    // Pull the electric models' rear glass forward and arc the roof down to the tail.
    // The high point over the front passengers and the wheel centres stay put.
    const crossover = base === 'utility-suv';
    const drop = base
      ? upper *
        (crossover
          ? 0.247 * smooth(z, 0.17, 2.05) + 0.07 * smooth(-z, 0.04, 1.1) - 0.043
          : 0.095 * smooth(z, 0.2, 1.85) + 0.045 * smooth(-z, 0.07, 0.97))
      : 0;
    return vector(
      x + Math.sign(x) * side * (hip - hollow - 0.024 * upper),
      y - drop + rise * (shoulder * aboveWheels * (0.64 + 0.36 * smooth(z, -0.8, 1.1)) + hood * 0.7),
      z + upper * (1 - smooth(z, 1.35, 2.0)) * T.MathUtils.lerp(rake, sweep, smooth(z, -0.45, 0.52)),
    );
  };
}

// Transform the existing smooth normals and tangents with the local derivative.
// Re-welding would erase the sharp door gaps and split the highlights at UV seams.
function sculpt(prim, shape) {
  const pos = prim.getAttribute('POSITION'),
    normal = prim.getAttribute('NORMAL'),
    tangent = prim.getAttribute('TANGENT');
  const m = new T.Matrix4(),
    n = new T.Matrix3(),
    e = 0.0001;
  for (let i = 0; i < pos.getCount(); ++i) {
    const [x, y, z] = pos.getElement(i, []),
      p = shape(x, y, z);
    pos.setElement(i, p.toArray());
    if (!normal) continue;
    m.makeBasis(shape(x + e, y, z).sub(p), shape(x, y + e, z).sub(p), shape(x, y, z + e).sub(p));
    const dir = new T.Vector3().fromArray(normal.getElement(i, []));
    normal.setElement(i, dir.applyNormalMatrix(n.getNormalMatrix(m)).toArray());
    if (tangent) {
      const t = tangent.getElement(i, []);
      tangent.setElement(i, [...dir.fromArray(t).transformDirection(m).toArray(), t[3]]);
    }
  }
}

// Sample the actual bumper and lens envelopes so the small trim panels follow the
// radius of each corner on both levels of detail. All of this runs at export time.
function surface(nodes) {
  const meshes = nodes.map((node) => {
    const prim = node.getMesh().listPrimitives()[0];
    const geo = new T.BufferGeometry().setAttribute(
      'position',
      new T.BufferAttribute(prim.getAttribute('POSITION').getArray(), 3),
    );
    geo.setIndex(new T.BufferAttribute(prim.getIndices().getArray(), 1));
    return new T.Mesh(geo, new T.MeshBasicMaterial({ side: T.DoubleSide }));
  });
  const ray = new T.Raycaster();
  return (x, y, end) => {
    if (end === 0) ray.set(vector(3, y, x), vector(-1, 0, 0));
    else ray.set(vector(x, y, end * 4), vector(0, 0, -end));
    const hit = ray.intersectObjects(meshes)[0];
    if (!hit) throw new Error('Missing fascia at ' + [x, y, end]);
    return end === 0 ? hit.point.x : hit.point.z;
  };
}

// Reuse the lamp, tail and lens batches, including their live brake and night controls.
// Each ribbon consists of pairs of vertices along the upper and lower edges.
function fascia(doc, nodes, id, profile, shape, near, length) {
  const { head, tail, width } = profile;
  const ev = electric[id],
    crossover = id === 'bay-crossover';
  const batch = () => ({ pos: [], indices: [], colors: [] });
  const nose = batch();
  const panelZ = (x, y) =>
    -length * 0.5 +
    0.011 +
    0.124 * x * x +
    0.156 * (y - head) +
    1.1 * (y - head) ** 2 +
    0.035 * smooth(y - head, 0.067, 0.113);
  const skin = surface(nodes);
  const trim = batch(),
    front = batch(),
    rear = batch();
  const black = 0x12171c,
    satin = 0x434b53,
    chrome = 0xb9c4ca;
  const truck = id === 'short-pickup',
    suv = id === 'utility-suv',
    van = id.startsWith('cargo');
  const hatch = id === 'compact-hatch';
  function strip(target, end, color, path, thickness, lift) {
    for (const sign of [-1, 1]) {
      const c = new T.Color(color);
      for (let k = 0; k < path.length; k++) {
        const [x, y, h = thickness] = path[k],
          i = target.pos.length / 3;
        for (const edge of [-1, 1]) {
          const v = y + h * edge * 0.5;
          const p =
            target === nose
              ? shape(sign * x, v, panelZ(x, v))
              : end === -1 && crossover && v > head - 0.02 && v < head + 0.06 && x <= 0.49
                ? shape(sign * x, v, panelZ(x, v) - (target === trim ? 0.004 : 0.009))
                : end === 0
                  ? shape(sign * (skin(x, v, end) + lift), v, x)
                  : shape(sign * x, v, skin(x, v, end) + end * lift);
          p.z = T.MathUtils.clamp(p.z, -0.5 * length, 0.5 * length);
          target.pos.push(...p.toArray());
          target.colors.push(...c.toArray());
        }
        if (k)
          target.indices.push(
            ...(sign === (end || -1) ? [i - 2, i, i - 1, i - 1, i, i + 1] : [i - 2, i - 1, i, i - 1, i + 1, i]),
          );
      }
    }
  }
  const grille = truck ? 0.56 : van ? 0.49 : suv ? 0.445 : 0.37;
  const inside = grille + 0.018,
    outer = width - 0.01;
  const delta = truck || van ? 0 : hatch ? 0.052 : suv ? 0.011 : 0.035;
  const lamp = (x) => head + delta * ((x - inside) / (outer - inside));
  const row = (a, b, n, at) =>
    Array.from({ length: n + 1 }, (_, i) => {
      const x = T.MathUtils.lerp(a, b, i / n);
      return [x, at(x)];
    });
  const steps = near ? 12 : 7;
  const tall = truck || van;
  if (ev) {
    // One continuous painted panel between the lamps, instead of an intake.
    const edge = crossover ? 0.49 : 0.42;
    const base = head - (crossover ? 0.104 : 0.062);
    const dy = (head + 0.113 - base) / 4;
    for (let i = 0; i < 4; i++)
      strip(
        nose,
        -1,
        0xffffff,
        row(0, edge, 11, () => base + dy * (i + 0.5)),
        dy,
        0,
      );
    const lightLine = (x) => head + (0.038 * (x - edge)) / (width - edge);
    strip(trim, -1, black, row(edge - 0.012, width, 10, lightLine), 0.098, 0.013);
    strip(
      front,
      -1,
      0xffffff,
      row(edge, outer, 10, (x) => lightLine(x) + 0.023),
      0.018,
      0.03,
    );
    if (crossover) {
      strip(
        trim,
        -1,
        black,
        row(0, edge, 12, () => head + 0.022),
        0.043,
        0.053,
      );
      strip(
        front,
        -1,
        0xffffff,
        row(0.009, edge, 12, () => head + 0.024),
        0.013,
        0.062,
      );
    }
    strip(
      front,
      -1,
      0xffffff,
      row(edge + 0.085, outer - 0.045, 6, (x) => lightLine(x) - 0.013),
      0.021,
      0.027,
    );
    const lip = head - (crossover ? 0.335 : 0.302);
    strip(
      trim,
      -1,
      black,
      [
        [0.43, lip - 0.042, 0.032],
        [0.55, lip - 0.013, 0.04],
        [0.64, lip, 0.042],
        [0.702, lip + 0.01, 0.04],
        [0.74, lip + 0.027, 0.063],
        [0.755, lip + 0.05, 0.083],
      ],
      0.02,
      0.017,
    );
  } else {
    const height = tall ? 0.17 : suv ? 0.111 : 0.096;
    strip(trim, -1, black, row(grille, width, steps, lamp), height, 0.009);
    const light = (a, b, dy, h) =>
      strip(
        front,
        -1,
        0xffffff,
        row(a, b, Math.max(1, Math.round(((b - a) * steps) / 0.38)), (x) => lamp(x) + dy),
        h,
        0.025,
      );
    light(inside, outer, height * 0.28, 0.019);
    if (tall) light(inside, outer, -0.052, 0.018);
    if (hatch || truck) light(outer - 0.021, outer, -0.005, height * 0.75);
    const count = suv ? 3 : 2;
    for (let i = 0; i < count; i++) {
      const x = inside + 0.025 + (i * (outer - inside) * 0.66) / count;
      light(x, x + ((outer - inside) * 0.45) / count, -0.015, 0.029);
    }
    // Body-width dark mask with narrow intake vanes above the plate.
    const gh = tall ? 0.156 : suv ? 0.126 : 0.08;
    const g = row(0, grille, near ? 9 : 7, () => head);
    strip(trim, -1, black, g, gh, 0.014);
    for (const dy of [-0.32, 0.32])
      strip(
        trim,
        -1,
        satin,
        g.map(([x, y]) => [x, y + dy * gh]),
        0.008,
        0.022,
      );
    if (near) {
      for (let x = 0.024; x < grille - 0.01; x += suv ? 0.068 : 0.046)
        strip(
          trim,
          -1,
          satin,
          [
            [x, head],
            [x + 0.008, head],
          ],
          gh * 0.54,
          0.025,
        );
      strip(
        trim,
        -1,
        chrome,
        row(0.005, grille, 8, () => head + gh * 0.5),
        0.006,
        0.023,
      );
    }
    // Side air curtains and their bright lower return. Leave the number plate and
    // the existing central intake visible between them.
    if (!truck) {
      const low = head - (van ? 0.34 : suv ? 0.29 : 0.27);
      const vent = [
        [0.415, low - 0.054, 0.035],
        [0.53, low - 0.037, 0.068],
        [0.62, low - 0.009, 0.105],
        [0.676, low + 0.008, 0.126],
        [0.709, low + 0.029, 0.145],
        [0.748, low + 0.05, 0.151],
        [0.767, low + 0.06, 0.141],
      ];
      strip(trim, -1, black, vent, 0.06, 0.022);
      strip(
        trim,
        -1,
        chrome,
        vent.map(([x, y, h]) => [x, y - h * 0.5 + 0.008]),
        0.01,
        0.029,
      );
      if (near)
        for (const dy of [-0.018, 0.015])
          strip(
            trim,
            -1,
            satin,
            row(0.56, 0.733, 7, (x) => low + dy + (x - 0.61) * 0.38),
            0.008,
            0.03,
          );
    }

    // Sill blade and a narrow shoulder moulding. Keep clear of both wheel arches,
    // the door mirrors and the shaded relief in the door handle pockets.
  }
  if (!van) {
    const low = suv ? 0.43 : truck ? 0.375 : 0.283;
    const run = hatch ? 0.77 : 0.88;
    const sill = row(-run, run, near ? 18 : 9, (z) => low + 0.024 * smooth(z, 0.3, run));
    strip(trim, 0, black, sill, 0.042, 0.011);
    strip(
      trim,
      0,
      suv ? chrome : satin,
      sill.map(([z, y]) => [z, y + 0.012]),
      0.009,
      0.017,
    );
    if (suv || id === 'sedan') {
      const line = row(-0.7, suv ? 1.65 : 1.24, near ? 23 : 12, (z) => profile.belt - 0.02 + 0.015 * z);
      strip(trim, 0, chrome, line, 0.01, 0.008);
    }
  }

  if (ev) {
    const span = crossover ? 0.82 : 0.798;
    const tailPath = (x) => tail + 0.013 + 0.026 * smooth(x, 0.46, 0.78);
    strip(trim, 1, black, row(crossover ? 0 : 0.36, span, 14, tailPath), 0.106, 0.014);
    strip(
      rear,
      1,
      0xffffff,
      row(crossover ? 0.025 : 0.375, span, 14, (x) => tailPath(x) + 0.016),
      0.018,
      0.024,
    );
    strip(
      rear,
      1,
      0xffffff,
      row(0.545, span, 7, (x) => tailPath(x) - 0.014),
      0.015,
      0.025,
    );
    strip(
      rear,
      1,
      0xffffff,
      [
        [0.775, tail + 0.01],
        [0.796, tail + 0.017],
      ],
      0.072,
      0.025,
    );
  } else if (tall) {
    const x = van ? 0.807 : 0.8;
    strip(
      trim,
      1,
      black,
      [
        [x - 0.05, tail],
        [x, tail],
        [x + 0.054, tail],
      ],
      0.28,
      0.009,
    );
    strip(
      rear,
      1,
      0xffffff,
      [
        [x - 0.03, tail],
        [x - 0.006, tail],
      ],
      0.225,
      0.017,
    );
    for (const dy of [-0.095, 0.095])
      strip(
        rear,
        1,
        0xffffff,
        [
          [x - 0.01, tail + dy],
          [x + 0.04, tail + dy],
        ],
        0.022,
        0.019,
      );
  } else {
    // Keep the middle of low-deck cars free for the rear registration plate.
    const from = hatch ? 0.58 : 0.38;
    const crown = (x) => tail + (suv ? 0.007 : 0.029) * smooth(x, 0.48, outer);
    const surround = row(suv ? 0 : from - 0.035, outer, near ? 18 : 9, crown);
    if (!suv) surround[0].push(0.047);
    strip(trim, 1, black, surround, suv ? 0.122 : 0.11, 0.012);
    strip(
      rear,
      1,
      0xffffff,
      row(from, outer, steps, (x) => crown(x) + 0.017),
      0.024,
      0.023,
    );
    strip(
      rear,
      1,
      0xffffff,
      row(from + 0.075, outer - 0.02, steps, (x) => crown(x) - 0.019),
      0.014,
      0.022,
    );
    if (hatch)
      strip(
        rear,
        1,
        0xffffff,
        [
          [0.7, tail - 0.031],
          [0.715, tail - 0.027],
        ],
        0.116,
        0.024,
      );
  }
  function replace(name, data, material) {
    const p =
      data === nose
        ? doc.createPrimitive()
        : nodes
            .find((n) => n.getName() === name)
            .getMesh()
            .listPrimitives()[0];
    const buffer = doc.getRoot().listBuffers()[0];
    const attr = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
    if (data !== nose) for (const a of [...p.listAttributes(), p.getIndices()]) a.dispose();
    const geo = new T.BufferGeometry()
      .setAttribute('position', new T.Float32BufferAttribute(data.pos, 3))
      .setIndex(data.indices);
    geo.computeVertexNormals();
    if (data === nose) {
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i),
          y = pos.getY(i);
        const normal = vector(0.248 * x, 0.156 + 2.2 * (y - head - 0.014), -1).normalize();
        geo.attributes.normal.setXYZ(i, normal.x, normal.y, normal.z);
      }
    }
    p.setAttribute('POSITION', attr('VEC3', geo.attributes.position.array));
    p.setAttribute('NORMAL', attr('VEC3', geo.attributes.normal.array));
    p.setIndices(attr('SCALAR', new Uint16Array(data.indices)));
    if (data === nose) {
      const mesh = doc.createMesh(name).addPrimitive(p.setMaterial(material));
      doc.getRoot().listScenes()[0].listChildren()[0].addChild(doc.createNode(name).setMesh(mesh));
    } else if (material) {
      p.setAttribute(
        'COLOR_0',
        attr('VEC3', new Uint8Array(data.colors.map((v) => Math.round(v * 255)))).setNormalized(true),
      );
      p.getMaterial().dispose();
      p.setMaterial(material);
    }
  }
  if (ev) replace('nose', nose, doc.createMaterial('paint').setMetallicFactor(0.05).setRoughnessFactor(0.21));
  replace('body_lamp_cover', trim, doc.createMaterial('fascia').setMetallicFactor(0.34).setRoughnessFactor(0.24));
  replace('body_light_headlight', front);
  replace('body_light_taillight', rear);
}

// The electric bodies have no exhaust outlet. The crossover also dispenses with
// the raised rails. Drop unused vertices so the bounds represent the new silhouette.
function removeHardware(prim, crossover) {
  const pos = prim.getAttribute('POSITION'),
    idx = prim.getIndices();
  const faces = idx.getArray(),
    keep = [],
    remap = new Map();
  const exhaust = ([x, y, z]) => y < 0.35 && z > 1.88 && Math.abs(x + 0.5) < 0.04;
  for (let i = 0; i < faces.length; i += 3) {
    const tri = faces.slice(i, i + 3);
    const points = Array.from(tri, (k) => pos.getElement(k, []));
    if (points.every(exhaust) || (crossover && points.every(([, y]) => y > 1.57))) continue;
    for (const k of tri) {
      if (!remap.has(k)) remap.set(k, remap.size);
      keep.push(remap.get(k));
    }
  }
  idx.setArray(new faces.constructor(keep));
  for (const attr of prim.listAttributes()) {
    const old = attr.getArray(),
      size = attr.getElementSize();
    const packed = new old.constructor(size * remap.size);
    for (const [from, to] of remap) packed.set(old.subarray(from * size, from * size + size), to * size);
    attr.setArray(packed);
  }
}

const fleet = { ...profiles, 'cargo-van-rack': profiles['cargo-van'], ...electric };
for (const [id, design] of Object.entries(fleet)) {
  const donor = design.base ?? id;
  const profile = { ...profiles[donor], ...design };
  const tiers = design.base
    ? [['', 'mid']]
    : [
        ['.lod0', 'near'],
        ['', 'mid'],
        ['.lod2', 'far'],
      ];
  for (const [suffix, tier] of tiers) {
    const path = 'public/models/waterfront-fleet/' + donor + suffix + '.glb';
    const bytes = execFileSync('git', ['show', original + ':' + path], { cwd: root, maxBuffer: 8 * 1024 * 1024 });
    const doc = await io.readBinary(bytes),
      scene = doc.getRoot().listScenes()[0].listChildren()[0];
    if (design.base) {
      scene.setName(id).setExtras({ ...scene.getExtras(), fcFamily: id, baseFamily: donor });
      await compactMaps(doc);
    }
    const nodes = scene.listChildren().filter((n) => n.getName().startsWith('body_'));
    const rack = id === 'cargo-van-rack';
    const spec = specs.find((m) => m.id === (rack ? 'cargo-van' : donor));
    const pose = form(profile, rack ? 1.89 : spec.heightM);
    if (tier !== 'far') fascia(doc, nodes, id, profile, pose, tier === 'near', spec.lengthM);
    for (const node of nodes) {
      if (node.getName().includes('lamp') || node.getName().includes('light')) continue;
      for (const p of node.getMesh().listPrimitives()) {
        if (design.base && ['body_plastic', 'body_metal'].includes(node.getName()))
          removeHardware(p, id === 'bay-crossover');
        sculpt(p, pose);
        // A contrast canopy on the EVs, SUV and hatch, independently of the owner's paint.
        if (node.getName() === 'body_paint' && (design.base || id === 'utility-suv' || id === 'compact-hatch')) {
          const pos = p.getAttribute('POSITION');
          const color = new Uint8Array(pos.getCount() * 3);
          for (let i = 0; i < pos.getCount(); ++i) {
            const y = pos.getElement(i, [])[1];
            const dark = design.base
              ? smooth(y, spec.heightM - 0.25, spec.heightM - 0.13)
              : smooth(y, profile.belt + 0.115, profile.belt + 0.156);
            color.fill(Math.round(255 - 249 * dark), i * 3, i * 3 + 3);
          }
          p.setAttribute(
            'COLOR_0',
            doc
              .createAccessor()
              .setType('VEC3')
              .setArray(color)
              .setBuffer(doc.getRoot().listBuffers()[0])
              .setNormalized(true),
          );
        }
      }
    }
    if (tier !== 'far') modernWheels(doc, id, tier);
    await io.write(root + path.replace(donor, id), doc);
    console.log(id, tier);
  }
}
