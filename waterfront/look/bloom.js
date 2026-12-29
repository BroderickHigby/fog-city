// The glow round lamps, lit windows, brake lights and the sun's glint on water, in normal play (levels
// Medium, High and Ultra; the cinema level has its own, wider one in cinema.js).
//
//   const bloom = createBloom(renderer);
//   const tex = bloom.render(picture, { threshold, knee, intensity }, camera);  // a quarter-size picture, linear light
//
// It works at a quarter of the frame's width and height and smaller, so all its passes together read about as
// many texels as one full-screen pass. A weather with intensity 0 costs nothing.
import * as T from 'three';

const VERT = /* glsl */`
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const BRIGHT = /* glsl */`
varying vec2 vUv;
uniform sampler2D tSrc, tDepth;
uniform vec2 uTexel;
uniform vec2 uCut;      // threshold, knee (display values)
vec4 tap(vec2 o) {
  vec3 c = texture2D(tSrc, vUv + o * uTexel).rgb;
  float peak = max(c.r, max(c.g, c.b));
  float k = smoothstep(uCut.x - uCut.y, uCut.x + uCut.y, peak);
  // one hard bright pixel must not flash as the camera moves: weigh each tap by its own brightness
  float w = 1.0 / (1.0 + peak * k * 2.0);
  return vec4(pow(c, vec3(2.2)) * k * w, w);
}
void main() {
  // four bilinear taps cover the 4 x 4 pixels under this texel
  vec4 s = tap(vec2(-1.0, -1.0)) + tap(vec2(1.0, -1.0)) + tap(vec2(-1.0, 1.0)) + tap(vec2(1.0, 1.0));
  float sky = step(0.99999, texture2D(tDepth, vUv).x);   // the sky is not a lamp
  gl_FragColor = vec4(s.rgb / s.a * (1.0 - 0.85 * sky), 1.0);
}`;

const DOWN = /* glsl */`
varying vec2 vUv;
uniform sampler2D tSrc;
uniform vec2 uTexel;
void main() {
  vec3 s = texture2D(tSrc, vUv).rgb * 4.0;
  s += texture2D(tSrc, vUv + uTexel).rgb + texture2D(tSrc, vUv - uTexel).rgb;
  s += texture2D(tSrc, vUv + vec2(uTexel.x, -uTexel.y)).rgb + texture2D(tSrc, vUv + vec2(-uTexel.x, uTexel.y)).rgb;
  gl_FragColor = vec4(s / 8.0, 1.0);
}`;

const UP = /* glsl */`
varying vec2 vUv;
uniform sampler2D tSrc, tBase;
uniform vec2 uTexel;
// A lamp is a few bright texels here, a lit shopfront is many: hold the many back, or the levels add up to a white blob.
vec3 held(vec3 c) { return c / (1.0 + 14.0 * max(c.r, max(c.g, c.b))); }
void main() {
  vec3 s = texture2D(tSrc, vUv + vec2(uTexel.x * 2.0, 0.0)).rgb + texture2D(tSrc, vUv - vec2(uTexel.x * 2.0, 0.0)).rgb
    + texture2D(tSrc, vUv + vec2(0.0, uTexel.y * 2.0)).rgb + texture2D(tSrc, vUv - vec2(0.0, uTexel.y * 2.0)).rgb;
  s += 2.0 * (texture2D(tSrc, vUv + uTexel).rgb + texture2D(tSrc, vUv - uTexel).rgb
    + texture2D(tSrc, vUv + vec2(uTexel.x, -uTexel.y)).rgb + texture2D(tSrc, vUv + vec2(-uTexel.x, uTexel.y)).rgb);
  gl_FragColor = vec4(held(texture2D(tBase, vUv).rgb) + s / 12.0, 1.0);
}`;

const LEVELS = 5;

export function createBloom(renderer) {
  const ortho = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1), scene = new T.Scene();
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const mesh = new T.Mesh(geometry);
  mesh.frustumCulled = false;
  scene.add(mesh);
  const material = (fragmentShader, uniforms) => new T.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false });
  const texel = () => ({ value: new T.Vector2() });
  const bright = material(BRIGHT, { tSrc: { value: null }, tDepth: { value: null }, uTexel: texel(), uCut: { value: new T.Vector2() } });
  const down = material(DOWN, { tSrc: { value: null }, uTexel: texel() });
  const up = material(UP, { tSrc: { value: null }, tBase: { value: null }, uTexel: texel() });
  let downs = [], ups = [], size = '';

  function release() { for (const t of [...downs, ...ups]) t.dispose(); downs = []; ups = []; size = ''; }
  function resize(w, h) {
    if (size === w + 'x' + h) return;
    release();
    size = w + 'x' + h;
    // 11 bits a channel hold a lamp's light without bands at half the bytes of a half-float picture
    const make = (k) => {
      const t = new T.WebGLRenderTarget(Math.max(1, Math.round(w / 4 / 2 ** k)), Math.max(1, Math.round(h / 4 / 2 ** k)), { type: T.UnsignedInt101111Type, format: T.RGBFormat, depthBuffer: false });
      t.texture.minFilter = t.texture.magFilter = T.LinearFilter;
      t.texture.generateMipmaps = false;
      return t;
    };
    for (let k = 0; k < LEVELS; k++) { downs.push(make(k)); if (k < LEVELS - 1) ups.push(make(k)); }
  }
  function draw(m, target) { mesh.material = m; renderer.setRenderTarget(target); renderer.render(scene, ortho); }

  /** The glow of `picture` (a render target with a depth texture); null when this weather has none. */
  function render(picture, { threshold = 0.85, knee = 0.1, intensity = 0 } = {}) {
    if (!(intensity > 0)) return null;
    resize(picture.width, picture.height);
    bright.uniforms.tSrc.value = picture.texture;
    bright.uniforms.tDepth.value = picture.depthTexture;
    bright.uniforms.uTexel.value.set(1 / picture.width, 1 / picture.height);
    bright.uniforms.uCut.value.set(threshold, knee);
    draw(bright, downs[0]);
    for (let k = 1; k < LEVELS; k++) {
      const src = downs[k - 1];
      down.uniforms.tSrc.value = src.texture;
      down.uniforms.uTexel.value.set(1 / src.width, 1 / src.height);
      draw(down, downs[k]);
    }
    let last = downs[LEVELS - 1];
    for (let k = LEVELS - 2; k >= 0; k--) {
      up.uniforms.tSrc.value = last.texture;
      up.uniforms.tBase.value = downs[k].texture;
      up.uniforms.uTexel.value.set(1 / last.width, 1 / last.height);
      draw(up, ups[k]);
      last = ups[k];
    }
    return last.texture;
  }
  /** post.js warm(). */
  function warm(w, h) {
    resize(w, h);
    for (const m of [bright, down, up]) { mesh.material = m; renderer.setRenderTarget(downs[0]); renderer.compile(scene, ortho); }
  }
  return { render, warm, dispose() { release(); for (const m of [bright, down, up]) m.dispose(); geometry.dispose(); } };
}
