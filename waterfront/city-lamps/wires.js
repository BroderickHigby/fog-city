// Overhead wires in one draw call: each is one instance of a strip that sags between its two ends and turns to the
// camera. A wire thinner than a pixel is drawn one pixel wide and paler, so far wires thin out and do not flicker.
import * as T from 'three';

const STEPS = 10;
const VERTEX = /* glsl */ `
attribute vec3 wireA;
attribute vec3 wireB;
attribute vec2 wireSag;
uniform vec2 wireView;
varying float vCover;
#include <common>
#include <fog_pars_vertex>
#include <logdepthbuf_pars_vertex>
vec3 wireAt( float t ) { vec3 p = mix( wireA, wireB, t ); p.y -= 4.0 * wireSag.x * t * ( 1.0 - t ); return p; }
void main() {
  float t = position.x;
  vec4 mvPosition = viewMatrix * vec4( wireAt( t ), 1.0 );
  vec3 along = ( viewMatrix * vec4( wireAt( t + 0.02 ) - wireAt( t - 0.02 ), 0.0 ) ).xyz;
  vec3 side = cross( along, mvPosition.xyz );
  side /= max( length( side ), 1e-6 );
  float pixel = max( 0.0, - mvPosition.z ) * 2.0 / ( projectionMatrix[ 1 ][ 1 ] * wireView.y );
  float half_ = max( wireSag.y, 0.6 * pixel );
  vCover = min( 1.0, wireSag.y / half_ * 1.6 ) * ( 1.0 - smoothstep( 0.75 * wireView.x, wireView.x, - mvPosition.z ) );
  mvPosition.xyz += side * position.y * half_;
  gl_Position = projectionMatrix * mvPosition;
  #include <logdepthbuf_vertex>
  #include <fog_vertex>
}`;
const FRAGMENT = /* glsl */ `
varying float vCover;
#include <common>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
void main() {
  #include <logdepthbuf_fragment>
  gl_FragColor = vec4( vec3( 0.012, 0.012, 0.013 ), vCover );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

export function createWires(range) {
  const strip = [], index = [];
  for (let i = 0; i <= STEPS; i++) strip.push(i / STEPS, -1, 0, i / STEPS, 1, 0);
  for (let i = 0; i < STEPS; i++) index.push(2 * i, 2 * i + 2, 2 * i + 1, 2 * i + 1, 2 * i + 2, 2 * i + 3);
  const material = new T.ShaderMaterial({ name: 'city-wires', vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false, side: T.DoubleSide, fog: true,
    uniforms: { ...T.UniformsUtils.clone(T.UniformsLib.fog), wireView: { value: new T.Vector2(range, 900) } } });
  const shape = (count) => {
    const g = new T.InstancedBufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(strip, 3));
    g.setIndex(index);
    for (const [name, n] of [['wireA', 3], ['wireB', 3], ['wireSag', 2]]) g.setAttribute(name, new T.InstancedBufferAttribute(new Float32Array(count * n), n).setUsage(T.DynamicDrawUsage));
    return g;
  };
  // (with its corners from the start: for a shape without them three.js makes a graphics program of another kind, and nothing is ever drawn with that)
  const mesh = new T.Mesh(shape(0), material);
  mesh.name = 'city-lamps-wires';
  mesh.frustumCulled = false;
  mesh.visible = false;
  const size = new T.Vector2();
  mesh.onBeforeRender = (renderer) => { material.uniforms.wireView.value.y = renderer.getRenderTarget()?.height ?? renderer.getDrawingBufferSize(size).y; material.uniformsNeedUpdate = true; };
  let room = 0;
  const make = (count) => {
    mesh.geometry.dispose();
    mesh.geometry = shape(count);
    room = count;
  };
  return {
    mesh,
    /** wires: [ax, ay, az, bx, by, bz, sag, radius] each. */
    set(wires) {
      if (wires.length > room) make(Math.ceil(wires.length * 1.5));
      mesh.visible = wires.length > 0;
      if (!room) return;
      const { wireA, wireB, wireSag } = mesh.geometry.attributes;
      wires.forEach((w, i) => { wireA.setXYZ(i, w[0], w[1], w[2]); wireB.setXYZ(i, w[3], w[4], w[5]); wireSag.setXY(i, w[6], w[7]); });
      for (const a of [wireA, wireB, wireSag]) a.needsUpdate = true;
      mesh.geometry.instanceCount = wires.length;
    },
    dispose() { mesh.geometry.dispose(); material.dispose(); },
  };
}
