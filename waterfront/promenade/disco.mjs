// A handful of 1970s looks. The choice belongs to the walker, never to its
// position, animation, skin tone, or the order in which the meshes arrive.
import { Color, SphereGeometry, Vector3 } from 'three';
import { dropGeometry } from '../../src/render/drop-geometry.ts';

const prints = [
  ['#d84917', '#ffb835', '#ffe7ac', '#742036', '#322539', '#281916'],
  ['#007e87', '#52dbbf', '#fff1bc', '#1c2749', '#292b51', '#38221c'],
  ['#953473', '#ff755c', '#ffe590', '#362459', '#422441', '#201714'],
  ['#bf7312', '#ecb710', '#fff6ce', '#4b3b25', '#312625', '#52291c'],
].map(([top, second, cream, ink, bottom, hair], i) => ({
  top, second, cream, ink, bottom, hair, name: 'disco_' + i,
}));

// These rigs wear trousers and have no boots or long coat covering the hem.
const cut = new Set([
  'Female_Adult_01', 'Female_Adult_03', 'Female_Adult_05', 'Male_Adult_02',
  'Male_Adult_04', 'Male_Adult_06', 'Male_Adult_08', 'Male_Adult_12',
].map(name => 'models/crowd/' + name + '.glb'));

export function discoLook(id, file, dancer = false) {
  let h = Math.imul(id ^ 0x8b51c281, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h = (h ^ (h >>> 16)) >>> 0;
  if (!cut.has(file) || h % (dancer ? 2 : 6)) return null;
  return prints[(h >>> 16) % prints.length];
}

export function registerPrints(meta) {
  for (const { name, top, second, bottom } of prints) {
    meta.palette.outfits[name] = { top, bottom, shoes: '#251812', outer: top, accent: second, sole: '#201918' };
  }
}

// The compact atlas uses a one-row roughness map. Its unused vertical UV
// identifies whole connected cloth panels, so skin and shoes cannot pick up
// the print when a hand swings in front of a patterned shirt.
function panels(g) {
  const p = g.attributes.position;
  const parent = Uint32Array.from({ length: p.count }, (_, i) => i);
  const root = i => {
    while (i !== parent[i]) i = parent[i] = parent[parent[i]];
    return i;
  };
  const idx = g.index.array;
  for (let i = 0; i < idx.length; i += 3) {
    const a = root(idx[i]);
    parent[root(idx[i+1])] = a;
    parent[root(idx[i+2])] = a;
  }
  const all = [];
  for (let i = 0; i < p.count; i++) {
    const k = parent[i] = root(i);
    const b = all[k] ??= { low: Infinity, high: -Infinity, front: Infinity, side: Infinity };
    b.low = Math.min(b.low, p.getY(i));
    b.high = Math.max(b.high, p.getY(i));
    b.front = Math.min(b.front, p.getZ(i));
    b.side = Math.min(b.side, Math.abs(p.getX(i)));
  }
  return i => all[parent[i]];
}

// In the same compact draw as the body, swap the authored cutout cards for
// a rounded cap with a raised hairline. Retain all original skin weights on
// the body, including through the shin flare and foot planting.
function costume(mesh, file) {
  const head = mesh.skeleton.bones.findIndex(b => b.name === 'Bip01_Head');
  if (head < 0) return null;
  const pivot = new Vector3().setFromMatrixPosition(mesh.skeleton.boneInverses[head].clone().invert())
    .applyMatrix4(mesh.bindMatrix.clone().invert());
  const g = mesh.geometry.clone();
  const { position: p, normal, skinIndex, skinWeight, uv, uv2, tangent, color } = g.attributes;
  const offset = p.count;
  const panel = panels(g);
  for (let i = 0; i < offset; i++) {
    if (uv2.getX(i) >= .33) continue;
    const { low, high, side } = panel(i);
    // The sleeveless top has separate straps above the torso panels.
    const bareArm = side > .27 || (side > .09 && high > 1.4 && low < 1.07 && file.endsWith('Female_Adult_03.glb'));
    if (low > .73 && low < 1.23 && high > 1.28 && !bareArm) uv2.setY(i, .25);
    if (low > .2 || high < .5) continue;
    uv2.setY(i, 0);
    const y = p.getY(i);
    if (y > .46) continue;
    const x = p.getX(i), z = p.getZ(i);
    const flare = Math.min(1, ((.46-y)/.37)**2);
    p.setX(i, x + (x - Math.sign(x)*.116) * flare * .68);
    p.setZ(i, z + (z - pivot.z) * flare * .48);
  }

  const cap = new SphereGeometry(1, 48, 32);
  const radius = .138 + .009 * (offset % 5);
  const n = cap.attributes.position.count;
  // Grow each shared interleaved buffer just once. Other NPCs still use the
  // unmodified original. A given cast member can reuse the cut across dyes.
  for (const buffer of new Set(Object.values(g.attributes).map(a => a.data ?? a))) {
    const array = new buffer.array.constructor(buffer.array.length + n * (buffer.stride ?? buffer.itemSize));
    array.set(buffer.array);
    buffer.array = array;
    buffer.count += n;
  }
  const v = new Vector3();
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(cap.attributes.position, i);
    const { x, y, z } = v;
    const crown = 1 + .044*Math.sin(31*x+45*y)*Math.sin(46*z-27*x) + .032*Math.cos(59*y-18*z);
    const front = Math.max(0, -z);
    const j = offset + i;
    p.setXYZ(j, pivot.x + radius*x*crown,
      pivot.y + .154 + radius*.95*y*crown + .12*front*Math.max(0,-y),
      pivot.z + .025 + radius*z*crown + .1*front*Math.max(0,-y));
    uv.setXY(j, cap.attributes.uv.getX(i), cap.attributes.uv.getY(i));
    uv2.setXY(j, .16, 1);
    skinIndex.setXYZW(j, head, 0, 0, 0);
    skinWeight.setXYZW(j, 1, 0, 0, 0);
    tangent?.setXYZW(j, z, 0, -x, 1);
    if (color) for (let k = 0; k < color.itemSize; k++) color.setComponent(j, k, 1);
  }
  const index = [];
  for (let i = 0; i < g.index.count; i += 3) {
    const j = g.index.getX(i);
    if (mesh.userData.sourcePrimitives === 3 && uv2.getX(j) > .67) continue;
    // A ponytail is authored as part of the face on some rigs.
    if (uv2.getX(j) > .33 && panel(j).front > .14) continue;
    index.push(j, g.index.getX(i+1), g.index.getX(i+2));
  }
  for (const i of cap.index.array) index.push(offset+i);
  g.setIndex(index);
  // Preserve the authored split normals on cloth and face.
  for (let i = 0; i < n; i++) cap.attributes.position.setXYZ(i, p.getX(offset+i), p.getY(offset+i), p.getZ(offset+i));
  cap.computeVertexNormals();
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(cap.attributes.normal, i);
    normal.setXYZ(offset+i, v.x, v.y, v.z);
  }
  cap.dispose();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

// Print in the unposed model's metres. The pattern bends with the sleeves,
// stays aligned across UV seams, and fades into the average colour at range.
function printed(source, look) {
  const material = source.clone();
  material.onBeforeCompile = shader => {
    for (const k of ['top','second','cream','ink','bottom','hair']) {
      shader.uniforms['print_' + k] = { value: new Color(look[k]) };
    }
    shader.uniforms.print_motif = { value: prints.indexOf(look) };
    shader.vertexShader = 'varying vec3 cloth;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\ncloth = position;');
    shader.fragmentShader = `
      varying vec3 cloth;
      uniform float print_motif;
      uniform vec3 print_top, print_second, print_cream, print_ink, print_bottom, print_hair;
    ` + shader.fragmentShader.replace('#include <map_fragment>', `
      #include <map_fragment>
      if (vRoughnessMapUv.y > .75) {
        vec2 tuft = floor(vMapUv * vec2(350.,175.));
        float curl = fract(52.982 * fract(dot(tuft,vec2(.06711,.00584))));
        float fade = clamp(1. - 180.*length(fwidth(vMapUv)),0.,1.);
        diffuseColor = vec4(print_hair * (1. + (curl-.5)*1.6*fade), 1.);
      } else if (vRoughnessMapUv.x < .33) {
        float light = dot(diffuseColor.rgb, vec3(.30,.55,.15));
        float band = cloth.y * 6. + .36*sin(cloth.x*23. + cloth.z*9. + sin(cloth.y*13.));
        if (print_motif == 1.) band = (cloth.y + abs(cloth.x)*.68 + cloth.z*.18)*6.;
        if (print_motif == 2.) band = 1.5*length(fract(cloth.xy*5. + cloth.z*.4)-.5);
        float a = abs(fract(band)-.5);
        float aa = clamp(fwidth(band)*.7,.015,.2);
        vec3 dye = mix(print_cream, print_second, smoothstep(.057-aa,.057+aa,a));
        dye = mix(dye, print_top, smoothstep(.19-aa,.19+aa,a));
        dye = mix(dye, print_ink, smoothstep(.39-aa,.39+aa,a));
        if (vRoughnessMapUv.y > .1 && vRoughnessMapUv.y < .35) {
          diffuseColor.rgb = mix(dye, print_top, smoothstep(.16,.5,fwidth(band))) * (.42 + light*2.);
        } else if (vRoughnessMapUv.y < .1) {
          diffuseColor.rgb = print_bottom * (.5 + light*4.);
        }
      }`).replace('#include <normal_fragment_maps>', `
        if (vRoughnessMapUv.y < .75) {
          #include <normal_fragment_maps>
        }`);
  };
  return material;
}

export function discoWardrobe() {
  const cuts = new Map(), styles = new Map();
  return {
    fit(mesh, look, file) {
      if (!mesh.skeleton || !mesh.geometry.index) return;
      const body = mesh.geometry;
      if (!cuts.has(body)) {
        cuts.set(body, costume(mesh, file));
        // The costume goes with the body it was cut from, and a dye with its picture.
        body.addEventListener('dispose', () => {
          if (cuts.get(body)) dropGeometry(cuts.get(body));
          cuts.delete(body);
        });
      }
      const shape = cuts.get(body);
      if (!shape) return;
      const key = mesh.material.id + look.name;
      if (!styles.has(key)) {
        styles.set(key, printed(mesh.material, look));
        mesh.material.map?.addEventListener('dispose', () => styles.delete(key));
      }
      mesh.geometry = shape;
      mesh.material = styles.get(key);
    },
    dispose() {
      for (const shape of cuts.values()) shape?.dispose();
      for (const material of styles.values()) material.dispose();
      cuts.clear();
      styles.clear();
    },
  };
}
