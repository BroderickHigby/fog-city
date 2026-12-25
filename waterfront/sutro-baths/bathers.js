// The bathers as real people: the head, hair and hands of a crowd body (park-life/near-bodies.js) on a sculpted
// body in a wool suit of 1896 (bathers.glb, from make-bathers.mjs). One geometry and one draw a bather.
// The suit is drawn in the shader from the rest pose, so its stripes follow every seam as the body bends.
import * as T from 'three';
import { CROWD_FILES } from '../../src/render/crowd-humans.ts';
import { createGltfLoader } from '../../src/render/gltf-loader.ts';
import { BODIES } from './bather-suit.mjs';

// Skin at the hand and at the neck, and wet hair, measured on each crowd body (sRGB).
const SKIN = {
  Female_Adult_01: [[212, 161, 138], [185, 136, 104], [96, 70, 44]], Female_Adult_02: [[219, 160, 128], [188, 133, 107], [26, 16, 11]],
  Female_Adult_03: [[205, 151, 128], [176, 124, 96], [15, 12, 10]], Female_Adult_05: [[205, 145, 119], [182, 126, 91], [22, 17, 14]],
  Female_Adult_07: [[210, 157, 134], [192, 141, 107], [32, 19, 12]], Female_Adult_09: [[207, 153, 122], [169, 121, 89], [46, 32, 22]],
  Female_Adult_11: [[198, 144, 111], [188, 136, 91], [23, 16, 12]], Male_Adult_02: [[206, 153, 132], [177, 133, 103], [22, 16, 11]],
  Male_Adult_03: [[193, 135, 113], [184, 116, 90], [96, 76, 65]], Male_Adult_04: [[153, 102, 74], [123, 83, 57], [23, 17, 13]],
  Male_Adult_06: [[188, 133, 110], [171, 120, 87], [40, 26, 18]], Male_Adult_08: [[189, 132, 111], [175, 120, 89], [34, 21, 15]],
  Male_Adult_10: [[212, 145, 98], [150, 100, 59], [15, 10, 4]], Male_Adult_12: [[135, 88, 67], [80, 50, 34], [14, 11, 8]],
};
// Suits for hire: navy, black, dark red and bottle green, each with its own braid. Linear light.
const SUITS = [
  { wool: [.013, .020, .048], braid: [.62, .60, .52] }, { wool: [.014, .014, .017], braid: [.36, .035, .03] },
  { wool: [.105, .013, .013], braid: [.62, .58, .48] }, { wool: [.010, .036, .026], braid: [.60, .55, .40] },
  { wool: [.016, .017, .022], braid: [.58, .56, .50] },
];
const name = url => url.match(/(\w+)\.glb/)[1];
const linear = rgb => new T.Color().setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, T.SRGBColorSpace);

/** Bather i: the crowd body it borrows and its suit. Neighbors (i, i+6, i+12) never share either. */
export function batherLook(i) {
  const body = (i * 5 + (i / 14 | 0) * 3) % CROWD_FILES.length;
  const [hand, neck, hair] = SKIN[name(CROWD_FILES[body])];
  const suit = SUITS[(i * 2 + (i / 5 | 0)) % SUITS.length];
  return { skin: linear(neck.map((v, k) => (v + hand[k]) / 2)).toArray(), hair: linear(hair).toArray(), seed: body << 3, woman: CROWD_FILES[body].includes('Female'), suit, hand, neck };
}

const f = v => v.toFixed(4);
// bather-suit.mjs covered(), in GLSL: metres inside the suit, negative on skin.
const covered = b => {
  const [sx, sy] = b.shoulder, long = Math.hypot(b.elbow[0] - sx, b.elbow[1] - sy);
  const [dx, dy] = [(b.elbow[0] - sx) / long, (b.elbow[1] - sy) / long];
  return `vec3 suitEdges(vec3 p) {
    p.x = abs(p.x);
    vec2 arm = p.xy - vec2(${f(sx)}, ${f(sy)});
    float along = dot(arm, vec2(${f(dx)}, ${f(dy)})), beside = abs(arm.x * ${f(dy)} - arm.y * ${f(dx)});
    return vec3(p.y - ${f(b.hem.knee)}, along > 0. && beside < .09 ? ${f(b.hem.sleeve)} - along : 1.,
      length(p * vec3(.92, 1., 1.) - vec3(0., ${f(b.hem.neck[0])}, ${f(b.hem.neck[1])})) - ${f(b.hem.neck[2])});
  }`;
};

function suited(source, look, body) {
  const material = source.clone();
  material.side = T.FrontSide;
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, {
      skinHand: { value: linear(look.hand) }, skinNeck: { value: linear(look.neck) },
      wool: { value: new T.Color(...look.suit.wool) }, braid: { value: new T.Color(...look.suit.braid) },
    });
    shader.vertexShader = 'varying vec3 rest;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nrest = position;');
    shader.fragmentShader = `
      varying vec3 rest;
      uniform vec3 skinHand, skinNeck, wool, braid;
      float hash13(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
      float grain(vec3 p) {
        vec3 i = floor(p), f = fract(p); f *= f * (3. - 2. * f);
        return mix(mix(mix(hash13(i), hash13(i + vec3(1,0,0)), f.x), mix(hash13(i + vec3(0,1,0)), hash13(i + vec3(1,1,0)), f.x), f.y),
          mix(mix(hash13(i + vec3(0,0,1)), hash13(i + vec3(1,0,1)), f.x), mix(hash13(i + vec3(0,1,1)), hash13(i + vec3(1,1,1)), f.x), f.y), f.z);
      }
      ${covered(body)}
      float stripe(float d, float at, float w) { float a = length(fwidth(rest)) * .6 + 1e-5; return smoothstep(-a, a, w * .5 - abs(d - at)); }
    ` + shader.fragmentShader
      .replace('#include <map_fragment>', `
        #include <map_fragment>
        bool sculpted = vRoughnessMapUv.y > .75;
        float inSuit = 0., soaked = grain(rest * 9.);
        if (sculpted) {
          vec3 edge = suitEdges(rest);
          float d = min(edge.x, min(edge.y, edge.z));
          inSuit = smoothstep(-.001, .001, d);
          // Skin: paler inside the arm, redder at knees, elbows and toes, never one flat color.
          vec3 skin = mix(skinNeck, skinHand, smoothstep(.2, .5, abs(rest.x)) + .45 * step(rest.y, .8));
          float joint = exp(-pow((rest.y - .5) / .045, 2.)) * step(rest.z, .02) + smoothstep(.09, .02, rest.y) * .8;
          skin *= 1. + .16 * (grain(rest * 38.) - .5) + .12 * (grain(rest * 9. + 4.) - .5);
          skin *= mix(vec3(1.), vec3(1.05, .84, .80), joint * .6);
          vec3 cloth = wool * (.72 + .5 * grain(rest * vec3(60., 24., 60.)) + .35 * soaked);
          float knit = .5 + .5 * sin(atan(rest.z - .02, abs(rest.x) - .06) * 160.);
          cloth *= mix(1., .82 + .3 * knit, clamp(1. - 900. * length(fwidth(rest)) * .25, 0., 1.));
          float trim = max(stripe(d, .011, .008), stripe(d, .027, .008));
          ${body.skirt ? `trim = max(trim, max(stripe(rest.y, ${f(body.skirt[0] + .022)}, .008), stripe(rest.y, ${f(body.skirt[0] + .04)}, .008)));` : ''}
          cloth = mix(cloth, braid * (.75 + .3 * soaked), trim);
          diffuseColor = vec4(mix(skin, cloth, inSuit), 1.);
        } else if (HAIR_ZONE) diffuseColor.rgb *= .62; // wet hair
      `)
      .replace('#include <roughnessmap_fragment>', `
        #include <roughnessmap_fragment>
        // Water beads on skin and hair; wool holds it and shines in patches.
        roughnessFactor = mix(mix(.30, .55, grain(rest * 55.)), mix(.58, .88, soaked), inSuit);
      `)
      .replace('#include <normal_fragment_maps>', 'if (!sculpted) {\n#include <normal_fragment_maps>\n}');
  };
  material.customProgramCacheKey = () => 'bather' + (body.skirt ? 1 : 0) + material.defines?.HAIR_ZONE;
  return material;
}

// The face and hair above the collar and the two hands, joined to the sculpted body.
function assemble(mesh, body, sculpted, tone) {
  const g = mesh.geometry, bones = mesh.skeleton.bones.map(b => b.name), three = mesh.userData.sourcePrimitives === 3;
  const { position: p, skinIndex, skinWeight, uv2 } = g.attributes, first = three ? .33 : .5;
  const hand = bones.map(n => /_(Hand|Finger)/.test(n));
  const [y, z, r] = body.hem.neck, { elbow, wrist } = body, reach = wrist.map((v, k) => v - elbow[k]), long = Math.hypot(...reach);
  // Metres past the wrist. Near it, a cuff is told from skin by its color.
  const past = i => ((Math.abs(p.getX(i)) - wrist[0]) * reach[0] + (p.getY(i) - wrist[1]) * reach[1] + (p.getZ(i) - wrist[2]) * reach[2]) / long;
  const { data, width, height } = mesh.material.map.image, { uv } = g.attributes;
  const cuff = i => {
    if (past(i) > .05) return false;
    if (!data) return past(i) < .024;
    const at = 4 * (Math.min(height - 1, uv.getY(i) * height | 0) * width + Math.min(width - 1, uv.getX(i) * width | 0));
    const all = data[at] + data[at + 1] + data[at + 2] + 1, skin = tone[0] + tone[1] + tone[2];
    return all < skin * .36 || Math.abs(data[at] / all - tone[0] / skin) + Math.abs(data[at + 2] / all - tone[2] / skin) > .13;
  };
  const kept = Uint8Array.from({ length: p.count }, (_, i) => {
    if (uv2.getX(i) > first) return Math.hypot(p.getX(i) * .92, p.getY(i) - y, p.getZ(i) - z) < r + .004 || p.getY(i) > y || uv2.getX(i) > .67 && three;
    let w = 0;
    for (let k = 0; k < 4; k++) if (hand[skinIndex.getComponent(i, k)]) w += skinWeight.getComponent(i, k);
    return w > .4 && past(i) > -.012 && !cuff(i);
  });
  const map = new Int32Array(p.count).fill(-1), from = [], index = [];
  for (let i = 0; i < g.index.count; i += 3) {
    const t = [0, 1, 2].map(k => g.index.getX(i + k));
    if (!t.every(v => kept[v])) continue;
    for (const v of t) { if (map[v] < 0) { map[v] = from.length; from.push(v); } index.push(map[v]); }
  }
  // The hand's open end goes into the forearm.
  const thin = body === BODIES.man ? .026 : .022;
  const tuck = i => {
    const t = Math.min(1, Math.max(0, (.028 - past(i)) / .03)), side = Math.sign(p.getX(i)), along = past(i) / long;
    const at = [side * (wrist[0] + reach[0] * along), wrist[1] + reach[1] * along, wrist[2] + reach[2] * along];
    const off = at.map((v, k) => p.getComponent(i, k) - v), far = Math.hypot(...off), s = 1 - t * t * (3 - 2 * t) * Math.max(0, 1 - thin / far);
    return at.map((v, k) => v + off[k] * s);
  };
  const s = sculpted.geometry, n = from.length, more = s.attributes.position.count, out = new T.BufferGeometry();
  for (const [key, a] of Object.entries(g.attributes)) {
    const size = a.itemSize, whole = key === 'skinIndex', array = new (whole ? Uint16Array : Float32Array)((n + more) * size);
    for (let i = 0; i < n; i++) for (let k = 0; k < size; k++) array[i * size + k] = a.getComponent(from[i], k);
    out.setAttribute(key, new T.BufferAttribute(array, size));
  }
  for (let i = 0; i < n; i++) if (uv2.getX(from[i]) <= first && past(from[i]) < .028) out.attributes.position.setXYZ(i, ...tuck(from[i]));
  const bone = sculpted.userData.bones.map(b => bones.indexOf(T.PropertyBinding.sanitizeNodeName(b))), v = new T.Vector3(), a = out.attributes, S = s.attributes;
  for (let i = 0; i < more; i++) {
    const j = n + i;
    v.fromBufferAttribute(S.position, i).applyMatrix4(sculpted.matrix); a.position.setXYZ(j, v.x, v.y, v.z);
    v.fromBufferAttribute(S.normal, i).normalize(); a.normal.setXYZ(j, v.x, v.y, v.z);
    a.uv2.setXY(j, first / 2, 1);
    a.tangent?.setXYZW(j, 1, 0, 0, 1);
    if (a.color) for (let k = 0; k < a.color.itemSize; k++) a.color.setComponent(j, k, 1);
    for (let k = 0; k < 4; k++) {
      a.skinIndex.setComponent(j, k, Math.max(0, bone[S._joint.getComponent(i, k)]));
      a.skinWeight.setComponent(j, k, S._weight.getComponent(i, k));
    }
  }
  for (let i = 0; i < s.index.count; i++) index.push(n + s.index.getX(i));
  out.setIndex(index);
  out.computeBoundingBox(); out.computeBoundingSphere();
  return out;
}

/** The `dress` of near-bodies.js. A member carries `bather`, its batherLook. */
export function batherDress() {
  const shapes = new Map(), skins = new Map(), bodies = {};
  const dress = {
    ready: false,
    fit(mesh, member, url) {
      const look = member.bather, kind = look.woman ? 'woman' : 'man', body = BODIES[kind];
      if (!shapes.has(url)) shapes.set(url, assemble(mesh, body, bodies[kind], look.hand));
      const key = url + SUITS.indexOf(look.suit);
      if (!skins.has(key)) {
        const material = suited(mesh.material, look, body), three = mesh.userData.sourcePrimitives === 3;
        material.defines = { ...material.defines, HAIR_ZONE: three ? 'vRoughnessMapUv.x > .67' : `rest.y > ${f(body.top + .15)}` };
        skins.set(key, material);
      }
      mesh.geometry = shapes.get(url);
      mesh.material = skins.get(key);
    },
  };
  if (typeof document !== 'undefined') createGltfLoader().loadAsync(new URL('./bathers.glb', import.meta.url).href).then(({ scene }) => {
    for (const kind of Object.keys(BODIES)) { bodies[kind] = scene.getObjectByName(kind); bodies[kind].updateMatrix(); }
    dress.ready = true;
  }).catch(error => console.warn('Bathers stay simple figures', error));
  return dress;
}
