// The panes of the pier sheds' steel windows: one quad per window, and the shader draws the bars and the lights
// between them. Old panes sit a little crooked and differ in tone, so each mirrors its own piece of sky. Far away
// the bars fade into the glass, not into a shimmer.
import * as T from 'three';

export class SashGlass {
  p = []; n = []; c = []; s = [];
  get triangles() { return this.p.length / 9; }
  /** Corners counter-clockwise from the outside, starting at the bottom; `w`, `h` in meters, `bar` its half width. */
  window([a, b, c, d], w, h, cols, rows, bar, color, seed) {
    const e = b.map((v, i) => v - a[i]), f = d.map((v, i) => v - a[i]);
    const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], l = Math.hypot(...n) || 1;
    // The whole number in front of the column tells the windows apart.
    const from = Math.floor(seed * 200) * 16, bars = [bar * cols / w, bar * rows / h];
    const uv = [[0, 0], [cols, 0], [cols, rows], [0, rows]];
    for (const i of [0, 1, 2, 0, 2, 3]) {
      this.p.push(...[a, b, c, d][i]); this.n.push(n[0] / l, n[1] / l, n[2] / l); this.c.push(...color);
      this.s.push(from + uv[i][0], uv[i][1], ...bars);
    }
  }
  geometry() {
    const g = new T.BufferGeometry();
    for (const [name, list, size] of [['position', this.p, 3], ['normal', this.n, 3], ['color', this.c, 3], ['sash', this.s, 4]]) {
      g.setAttribute(name, new T.Float32BufferAttribute(list, size));
    }
    return g;
  }
}

export function sashMaterial() {
  const m = new T.MeshStandardMaterial({ name: 'north-pier-sash-panes', vertexColors: true, roughness: .09, metalness: .6, side: T.DoubleSide });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 sash;\nvarying vec4 vSash;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSash = sash;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
      varying vec4 vSash;
      float sashBar;
      vec3 sashDice;`)
      .replace('#include <color_fragment>', `
      {
        vec2 toBar = .5 - abs(fract(vSash.xy) - .5), px = max(fwidth(vSash.xy), vec2(1e-4));
        vec2 on = clamp((vSash.zw - toBar) / px + .5, 0., 1.);
        // A bar thinner than a pixel covers only its share of it.
        on = mix(on, 2. * vSash.zw, smoothstep(.25, .6, px));
        sashBar = max(on.x, on.y);
        vec2 id = floor(vSash.xy);
        sashDice = fract(sin(vec3(dot(id, vec2(12.71, 31.17)), dot(id, vec2(26.95, 18.33)), dot(id, vec2(41.9, 28.9)))) * 437.585);
        sashDice = mix(sashDice, vec3(.5), smoothstep(.3, .9, max(px.x, px.y)));
        vec3 pane = vec3(.30, .355, .365) * (.72 + .5 * sashDice.x) * (sashDice.x > .93 ? 1.7 : 1.);
        diffuseColor.rgb = mix(pane, vColor.rgb, sashBar);
      }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .7, sashBar);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0., sashBar);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(normal + vec3(sashDice.yz - .5, 0.) * .06 * (1. - sashBar));');
  };
  m.customProgramCacheKey = () => 'north-pier-sash-v2';
  return m;
}
