// The light column over a place in the street that the player can go to (a challenge's start, its next stop, the waypoint):
// brightest along its middle, clear at its sides, fading out toward the top. It is drawn over the picture, not added to it:
// added light turns white against the sky and loses its color. One small shader for all of them, no texture.
import * as T from 'three';

const VERTEX = `varying vec2 vOut; varying vec2 vEye; varying float vUp;
void main(){
  vec4 at = modelMatrix * vec4(position, 1.0);
  vOut = (modelMatrix * vec4(normal, 0.0)).xz; vEye = cameraPosition.xz - at.xz; vUp = uv.y;
  gl_Position = projectionMatrix * viewMatrix * at;
}`;
const FRAGMENT = `uniform vec3 color; uniform float opacity; varying vec2 vOut; varying vec2 vEye; varying float vUp;
void main(){
  float middle = dot(normalize(vOut), normalize(vEye));
  gl_FragColor = vec4(color, middle * middle * pow(1.0 - vUp, 1.3) * opacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** The shape: `height` metres, standing on the ground at its origin. (One geometry serves every beam of a height.) */
export const beamGeometry = (height, radius = 1.5) => new T.CylinderGeometry(radius, radius, height, 24, 1, true).translate(0, height / 2, 0);

export function createBeam(geometry, color) {
  const beam = new T.Mesh(geometry, new T.ShaderMaterial({
    uniforms: { color: { value: new T.Color(color) }, opacity: { value: 1 } },
    vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false, fog: false,
  }));
  beam.renderOrder = 5;
  return beam;
}

/**
 * Each frame: as strong as `opacity` from afar and gone near the place (the ring on the road is enough there, and the view
 * stays clear). It widens with the distance, so it stays a line on the screen. `far`: metres from the eye to its foot.
 */
export function updateBeam(beam, far, { opacity = 1, wide = 6 } = {}) {
  const strength = opacity * T.MathUtils.smoothstep(far, 14, 45), width = T.MathUtils.clamp(far / 150, 1, wide);
  beam.visible = strength > 0.01;
  beam.scale.set(width, 1, width);
  beam.material.uniforms.opacity.value = strength;
}
