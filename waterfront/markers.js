import * as T from 'three';
import { createFareArrows } from './fare-arrows.mjs';
export function createMarkers(scene, ground, fallbackRider) {
  const group = new T.Group();
  scene.add(group);
  const arrows = createFareArrows(group, ground);
  const paint = new T.MeshBasicMaterial({
    color: '#b4ffcf',
    side: T.DoubleSide,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  // The stop: a wide bright band (owner, 2026-12-03: "the pickup circle needs to be more clear and
  // bigger") over a faint filled disc, and a light column that reads from blocks away and over roofs.
  const ring = new T.Mesh(new T.RingGeometry(3.5, 4.2, 80), paint);
  ring.rotation.x = -Math.PI / 2;
  group.add(ring);
  // (owner, 2026-12-24: "The color of the drop off should look a lot better". The stop is a pool of light on
  // the road, soft at its edge and brightest at the band, with a low curtain of light that rises from the band
  // and fades upward, as in racing games' checkpoints. Two small shaders, no textures: no new memory.)
  const fill = new T.ShaderMaterial({
    uniforms: { color: { value: new T.Color('#b4ffcf') }, opacity: { value: 0.2 } },
    vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform vec3 color; uniform float opacity; varying vec2 vP;'
      + ' void main(){ float r = length(vP) / 3.85; float band = exp(-pow((r - 1.0) * 9.0, 2.0)); float pool = smoothstep(1.35, 0.0, r) * 0.45;'
      + ' gl_FragColor = vec4(color, clamp((pool + band) * opacity * 2.4, 0.0, 1.0));\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n }',
    transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2,
  });
  const disc = new T.Mesh(new T.CircleGeometry(5.2, 64), fill);
  disc.rotation.x = -Math.PI / 2;
  group.add(disc);
  const CURTAIN_H = 2.6;
  const curtainMat = new T.ShaderMaterial({
    uniforms: { color: { value: new T.Color('#b4ffcf') }, opacity: { value: 0.5 }, time: { value: 0 } },
    vertexShader: 'varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform vec3 color; uniform float opacity; uniform float time; varying vec2 vU;'
      + ' void main(){ float fade = pow(1.0 - vU.y, 1.8); float shimmer = 0.82 + 0.18 * sin(vU.x * 75.398 + time * 2.5);'
      + ' gl_FragColor = vec4(color, fade * shimmer * opacity);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n }',
    transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending, fog: false,
  });
  const curtain = new T.Mesh(new T.CylinderGeometry(3.85, 3.85, CURTAIN_H, 64, 1, true).translate(0, CURTAIN_H / 2, 0), curtainMat);
  curtain.renderOrder = 5;
  group.add(curtain);
  const COLUMN_H = 60;
  // One soft beam: brightest along its middle, clear at its sides and fading out toward the top. It is drawn
  // over the picture, not added to it: added light turned white against the sky and lost its color.
  const beamMat = new T.ShaderMaterial({
    uniforms: { color: { value: new T.Color('#b4ffcf') }, opacity: { value: 0 } },
    vertexShader: 'varying vec3 vN; varying vec3 vV; varying float vH; void main(){ vec4 p = modelViewMatrix * vec4(position, 1.0);'
      + ' vN = normalMatrix * normal; vV = -p.xyz; vH = uv.y; gl_Position = projectionMatrix * p; }',
    fragmentShader: 'uniform vec3 color; uniform float opacity; varying vec3 vN; varying vec3 vV; varying float vH;'
      + ' void main(){ float mid = abs(dot(normalize(vN.xz), normalize(vV.xz))); float a = pow(mid, 2.0) * pow(1.0 - vH, 1.3);'
      + ' gl_FragColor = vec4(color, a * opacity);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n }',
    transparent: true, depthWrite: false, side: T.FrontSide, fog: false,
  });
  const column = new T.Mesh(new T.CylinderGeometry(1.5, 1.5, COLUMN_H, 24, 1, true).translate(0, COLUMN_H / 2, 0), beamMat);
  column.renderOrder = 5;
  group.add(column);
  const halo = new T.Mesh(new T.RingGeometry(0.57, 0.65, 48), paint);
  halo.rotation.x = -Math.PI / 2;
  group.add(halo);
  const rider = new T.Group();
  group.add(rider);
  function shape(g, c, x, y, z) {
    const m = new T.Mesh(g, new T.MeshStandardMaterial({ color: c }));
    m.position.set(x, y, z);
    rider.add(m);
  }
  shape(new T.CapsuleGeometry(0.21, 0.42, 4, 8), '#69988a', 0, 1.05, 0);
  shape(new T.SphereGeometry(0.15, 12, 8), '#b78e72', 0, 1.55, 0);
  for (const d of [-1, 1]) {
    shape(new T.CapsuleGeometry(0.074, 0.54, 3, 8), '#32444d', d * 0.1, 0.42, 0);
    shape(new T.CapsuleGeometry(0.065, 0.3, 3, 8), '#749b90', d * 0.235, 1.05, 0);
  }
  const beacon = new T.Mesh(new T.OctahedronGeometry(0.25), paint.clone());
  group.add(beacon);
  group.visible = false;
  /** `lead`: false while another goal leads the player (the point they set on the map): the stop shows, the arrows to it do not. */
  return function show(fare, target, seconds, car, lead = true) {
    group.visible = !!target;
    if (!target) return arrows(null);
    // (pickup green, drop-off warm gold: saturated enough to read on gray asphalt and in golden-hour light)
    paint.color.set(fare.phase === 'pickup' ? '#5df2a8' : '#ff9f1c');
    arrows(fare.streetRoute, lead ? target : null, car, paint.color);
    fill.uniforms.color.value.copy(paint.color);
    curtainMat.uniforms.color.value.copy(paint.color);
    curtainMat.uniforms.time.value = seconds;
    const { x, z, heading } = target,
      y = ground(x, z);
    // Keep the destination legible on the approach, then clear the view of the
    // curb and the actual passenger while the driver lines up with the door.
    const distance = Math.hypot(car.x - x, car.z - z);
    const approach = T.MathUtils.smoothstep(distance, 7, 22);
    // (the band stays bright at the door; it pulses so it reads against white road paint)
    paint.opacity = 0.62 + 0.18 * approach + 0.12 * Math.sin(seconds * 4);
    fill.uniforms.opacity.value = 0.16 + 0.12 * approach;
    // (the curtain is full on the approach and fades to a hint at the door, so the curb and the rider stay clear)
    curtainMat.uniforms.opacity.value = 0.22 + 0.4 * approach;
    curtain.position.set(x, y + 0.2, z);
    beacon.material.opacity = 0.8 * approach;
    beacon.visible = approach > 0.01;
    ring.position.set(x, y + 0.224, z);
    disc.position.set(x, y + 0.22, z);
    // The column: full from afar, faded out in the last 40 m so it never hides the rider or the curb; it
    // widens with distance so it stays a line on the screen.
    const far = T.MathUtils.smoothstep(distance, 12, 40), w = Math.max(1, Math.min(5, distance / 150));
    column.visible = far > 0.01;
    column.position.set(x, y, z);
    column.scale.set(w, 1, w);
    beamMat.uniforms.color.value.copy(paint.color);
    beamMat.uniforms.opacity.value = 0.95 * far;
    beacon.position.set(x, y + 3.8 + Math.sin(seconds * 2.2) * 0.16, z);
    beacon.rotation.y = seconds * 0.8;
    beacon.material.color.copy(paint.color);
    const rx = x + Math.cos(heading) * 3.1,
      rz = z + Math.sin(heading) * 3.1,
      ry = ground(rx, rz) + 0.4;
    rider.visible = halo.visible = fallbackRider && fare.phase === 'pickup';
    rider.position.set(rx, ry, rz);
    rider.rotation.y = -heading - Math.PI / 2;
    halo.position.set(rx, ry + 0.02, rz);
  };
}
