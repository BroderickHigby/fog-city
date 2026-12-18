import * as T from 'three';
import { NAGA_SITE } from './pond-site.mjs';
import { SculptureKit } from './sculpture-kit.js';

// Rainbow Falls Pond, OpenStreetMap contributors, way 367762681, retrieved 2026-11-26.
// https://www.openstreetmap.org/way/367762681
const rim = [
  [-7414, 2656],
  [-7427, 2656],
  [-7430, 2666],
  [-7431, 2684],
  [-7418, 2675],
  [-7414, 2666],
  [-7405, 2668],
  [-7401, 2662],
];
export function createRainbowPond(parent, ground) {
  const center = NAGA_SITE;
  const waterY = ground(center.x, center.z) + 0.58;
  const outline = rim.map(([x, z]) => new T.Vector2(x - center.x, z - center.z));
  const points = outline.map(({ x, y }) => [x, 0, y]);
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(points.flat(), 3));
  geometry.setIndex(T.ShapeUtils.triangulateShape(outline, []).flatMap(([a, b, c]) => [c, b, a]));
  geometry.computeVertexNormals();
  const normals = geometry.getAttribute('normal');
  for (let i = 0; i < normals.count; i++) normals.setXYZ(i, 0, 1, 0);
  const material = new T.MeshPhysicalMaterial({
    name: 'Rainbow Falls Pond water',
    color: '#649497',
    metalness: 0.32,
    roughness: 0.19,
    clearcoat: 0.7,
    clearcoatRoughness: 0.12,
    side: T.DoubleSide,
  });
  const clock = { value: 0 };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.pondTime = clock;
    shader.vertexShader =
      'varying vec2 pondCoord;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n pondCoord=position.xz;');
    shader.fragmentShader =
      'varying vec2 pondCoord; uniform float pondTime;\n' +
      shader.fragmentShader.replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
      float crest=cos(pondCoord.x*1.8+pondCoord.y*3.12+pondTime*1.51);
      float wave=sin(pondCoord.y*2.5-pondCoord.x*.7-pondTime*.94);
      normal=normalize(normal+mat3(viewMatrix)*vec3(.053*crest,0.,.047*wave));`,
      );
  };
  const group = new T.Group();
  group.name = 'Rainbow Falls Pond';
  group.position.set(center.x, waterY, center.z);
  const water = new T.Mesh(geometry, material);
  water.receiveShadow = true;
  group.add(water);
  // Dress the low side of the coarse city elevation mesh down to the surveyed shore.
  const bank = new T.BufferGeometry(),
    triangles = [];
  for (let i = 0; i < rim.length; i++) {
    const a = rim[i],
      b = rim[(i + 1) % rim.length],
      verts = [a, b].map((p) => {
        const x = p[0] - center.x,
          z = p[1] - center.z,
          l = Math.hypot(x, z);
        const outer = [
          x + (x / l) * 1.15,
          ground(p[0] + (x / l) * 1.15, p[1] + (z / l) * 1.15) - waterY - 0.07,
          z + (z / l) * 1.15,
        ];
        return [[x, 0.035, z], outer];
      });
    const [[a0, a1], [b0, b1]] = verts;
    triangles.push(...a0, ...b0, ...a1, ...a1, ...b0, ...b1);
  }
  bank.setAttribute('position', new T.Float32BufferAttribute(triangles, 3));
  bank.computeVertexNormals();
  const clay = new T.MeshStandardMaterial({ color: '#625f4a', roughness: 0.98, side: T.DoubleSide });
  group.add(new T.Mesh(bank, clay));
  group.visible = false;
  parent.add(group);
  // Site photos show a wooded sandstone ledge behind the serpent. The small
  // stream enters the west corner of the pond below the JFK Drive outlook.
  const site = new SculptureKit(false),
    local = (x, y, z) => [x - center.x, y - waterY, z - center.z];
  const cascade = [
    [-7445, 2651],
    [-7441.6, 2652.1],
    [-7438.8, 2653.2],
    [-7435.3, 2654.6],
    [-7432.0, 2655.0],
    [-7427, 2656],
  ];
  for (let i = 0; i < cascade.length; i++) {
    const [x, z] = cascade[i],
      y = ground(x, z);
    for (let j = 0; j < 3; j++) {
      const xx = x + 0.25 * (j - 1),
        zz = z + (j - 1) * 1.95;
      site.add(
        new T.DodecahedronGeometry(1, 0),
        ['#777263', '#83816d', '#696a5d'][(i + j) % 3],
        local(xx, y - 0.28, zz),
        [0.14 * j, 0.7 * i, 0.06 * i],
        [2.93, 1.26, 2.02],
      );
    }
    if (i + 1 < cascade.length) {
      const [xx, zz] = cascade[i + 1],
        yy = ground(xx, zz);
      const a = local(x, y + 0.74, z + 0.22),
        b = local(xx, yy + 0.68, zz + 0.22);
      site.panel([a, b, [b[0], b[1], b[2] + 0.69], [a[0], a[1], a[2] + 0.69]], '#b6c6be');
      site.tube([a, b], 0.038, '#d2d9ce');
    }
  }
  const rocks = site.finish();
  const landscapeMaterial = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, side: T.DoubleSide });
  const landscape = new T.Mesh(rocks, landscapeMaterial);
  landscape.receiveShadow = true;
  group.add(landscape);
  return {
    waterY,
    update(visible, seconds) {
      group.visible = visible;
      clock.value = Number.isFinite(seconds) ? seconds % 600 : 0;
    },
    dispose() {
      parent.remove(group);
      geometry.dispose();
      material.dispose();
      bank.dispose();
      clay.dispose();
      rocks.dispose();
      landscapeMaterial.dispose();
    },
  };
}
