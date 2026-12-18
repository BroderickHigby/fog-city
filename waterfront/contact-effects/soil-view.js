// Draws the soil particles from soil.mjs: three instanced meshes, one draw
// each, sized to the pool. Colours vary per particle from a small palette.
import * as T from 'three';

// Torn grass shows its paler underside and cut ends in the light; the turf
// around it is darker, so lifted grass reads against it.
const PALETTE = {
  clippings: ['#a9c463', '#b8cd6f', '#c6d27e', '#9dbb57'],
  blades: ['#8fb350', '#a2c15c', '#7ea345', '#b3c96b', '#c2cf7a'],
  earth: {
    meadow: ['#4a3727', '#5a4330', '#3d2d20', '#66503a'],
    sand: ['#a8916c', '#b9a27b', '#9a845f'],
    wetland: ['#4a3d2c', '#3c3224', '#56483a'],
  },
};
const TURF = '#4d6b2b';

function bladeGeometry() {
  // A tapered, slightly bent strip 11 cm long.
  const g = new T.BufferGeometry();
  const w = 0.0065,
    h = 0.11;
  const p = [-w, 0, 0, w, 0, 0, -w * 0.7, h * 0.5, 0.006, w * 0.7, h * 0.5, 0.006, 0, h, 0.018];
  g.setAttribute('position', new T.Float32BufferAttribute(p, 3));
  g.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4]);
  g.translate(0, -h / 2, 0);
  g.computeVertexNormals();
  return g;
}

function tuftGeometry() {
  // Three crossed 4 cm strips: a pinch of clippings that holds together in the air.
  const parts = [0, 1, 2].map((i) => {
    const strip = new T.PlaneGeometry(0.008, 0.04);
    strip.rotateY((i * Math.PI) / 3);
    strip.rotateX(0.35 * (i - 1));
    return strip;
  });
  const g = new T.BufferGeometry();
  const position = [],
    index = [];
  let base = 0;
  for (const part of parts) {
    position.push(...part.getAttribute('position').array);
    index.push(...Array.from(part.getIndex().array, (v) => v + base));
    base += part.getAttribute('position').count;
  }
  g.setAttribute('position', new T.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

export function createSoilView(scene, soil) {
  const geometries = {
    clippings: tuftGeometry(),
    blades: bladeGeometry(),
    earth: new T.IcosahedronGeometry(0.02, 0),
  };
  const meshes = {};
  const colors = {};
  for (const kind of Object.keys(geometries)) {
    const material = new T.MeshStandardMaterial({
      roughness: kind === 'earth' ? 0.97 : 0.82,
      metalness: 0,
      side: kind === 'earth' ? T.FrontSide : T.DoubleSide,
    });
    const mesh = new T.InstancedMesh(geometries[kind], material, soil.capacity);
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    mesh.instanceColor = new T.InstancedBufferAttribute(new Float32Array(soil.capacity * 3), 3).setUsage(
      T.DynamicDrawUsage,
    );
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = kind !== 'earth';
    mesh.name = 'Tyre ' + kind;
    mesh.visible = false;
    scene.add(mesh);
    meshes[kind] = mesh;
  }
  for (const [kind, list] of Object.entries(PALETTE))
    colors[kind] = Array.isArray(list)
      ? list.map((c) => new T.Color(c))
      : Object.fromEntries(Object.entries(list).map(([s, l]) => [s, l.map((c) => new T.Color(c))]));
  const matrix = new T.Matrix4(),
    rotation = new T.Quaternion(),
    axis = new T.Vector3(),
    scale = new T.Vector3(),
    place = new T.Vector3(),
    flat = new T.Quaternion(),
    tint = new T.Color(),
    turf = new T.Color(TURF),
    level = new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), -Math.PI / 2);
  function update() {
    const n = { clippings: 0, blades: 0, earth: 0 };
    for (const q of soil.particles) {
      if (!q) continue;
      const mesh = meshes[q.kind],
        i = n[q.kind]++;
      axis.set(q.ax, q.ay, q.az);
      if (axis.lengthSq() < 1e-6) axis.set(0, 1, 0);
      axis.normalize();
      rotation.setFromAxisAngle(axis, q.angle);
      if (q.resting && q.kind !== 'earth') {
        // Settled grass lies on the turf, turned about the vertical only.
        flat.setFromAxisAngle(axis.set(0, 1, 0), q.angle);
        rotation.copy(flat).multiply(level);
      }
      const fade = soil.opacity(q);
      scale.setScalar(q.size * (q.resting ? 0.6 + 0.4 * fade : 1));
      place.set(q.x, q.y, q.z);
      matrix.compose(place, rotation, scale);
      mesh.setMatrixAt(i, matrix);
      const set = q.kind === 'earth' ? colors.earth[q.surface] ?? colors.earth.meadow : colors[q.kind];
      tint.copy(set[Math.floor(q.tone * set.length) % set.length]);
      // Fading debris darkens into the turf colour instead of popping out.
      if (fade < 1) tint.lerp(turf, 1 - fade);
      mesh.setColorAt(i, tint);
    }
    for (const [kind, mesh] of Object.entries(meshes)) {
      mesh.count = n[kind];
      mesh.visible = n[kind] > 0;
      if (n[kind]) {
        mesh.instanceMatrix.needsUpdate = true;
        mesh.instanceColor.needsUpdate = true;
      }
    }
  }
  return { update, meshes };
}
