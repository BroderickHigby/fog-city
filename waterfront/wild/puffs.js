// Dust, spray and steam of the wild surprises: one draw of soft round clouds (up to `most`), made when the first is asked for.
import * as T from 'three';

export function createPuffs(scene, most = 90) {
  let mesh = null, next = 0, live = 0;
  const list = Array.from({ length: most }, () => ({ t: 1, s: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, r: 1, grow: 1, fall: 0 }));
  function make() {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(new Float32Array(most * 3), 3).setUsage(T.DynamicDrawUsage));
    g.setAttribute('puff', new T.BufferAttribute(new Float32Array(most * 2), 2).setUsage(T.DynamicDrawUsage));
    g.setAttribute('tint', new T.BufferAttribute(new Float32Array(most * 3), 3).setUsage(T.DynamicDrawUsage));
    const m = new T.ShaderMaterial({ transparent: true, depthWrite: false, name: 'wild puffs', uniforms: { high: { value: 900 } },
      vertexShader: 'attribute vec2 puff; attribute vec3 tint; uniform float high; varying float a; varying vec3 c; varying float k; void main(){ vec4 p = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * p; gl_PointSize = min(420., puff.x * high * projectionMatrix[1][1] / max(.1, gl_Position.w)); a = puff.y; c = tint; k = position.x + position.z; }',
      fragmentShader: 'varying float a; varying vec3 c; varying float k; void main(){ vec2 q = gl_PointCoord * 2. - 1.; float d = length(q + .16 * sin(q.yx * 5. + k)); float s = smoothstep(1., .15, d); if (s * a < .004) discard; gl_FragColor = vec4(c * (.82 - .18 * q.y), s * a); \n#include <colorspace_fragment>\n}' });
    mesh = new T.Points(g, m); mesh.frustumCulled = false; mesh.name = 'wild puffs'; mesh.renderOrder = 6; scene.add(mesh);
  }
  const color = new T.Color();
  return {
    /** A cloud at x, y, z: r (m), life s, color, speed over the ground and up, how it falls (m/s^2). */
    add(x, y, z, { r = 1, life = 1.2, tone = '#9a8a6c', vx = 0, vy = 0.6, vz = 0, grow = 1.6, fall = 0, alpha = 0.5 } = {}) {
      if (!mesh) make();
      const i = next; next = (next + 1) % most;
      Object.assign(list[i], { t: 0, s: life, x, y, z, vx, vy, vz, r, grow, fall, alpha });
      color.set(tone); mesh.geometry.attributes.tint.setXYZ(i, color.r, color.g, color.b); mesh.geometry.attributes.tint.needsUpdate = true;
    },
    clear() {
      if (!mesh) return;
      for (const b of list) b.t = 1;
      mesh.visible = false;
      live = next = 0;
    },
    frame(dt, height = 900) {
      if (!mesh) return;
      const p = mesh.geometry.attributes.position, q = mesh.geometry.attributes.puff;
      live = 0;
      for (let i = 0; i < most; i++) {
        const b = list[i];
        if (b.t >= 1) { if (q.getY(i) !== 0) q.setXY(i, 0, 0); continue; }
        live++;
        b.t += dt / b.s; b.vy -= b.fall * dt;
        const drag = b.fall ? 1 : Math.exp(-dt * 1.8);
        b.vx *= drag; b.vz *= drag; if (!b.fall) b.vy *= drag;
        b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
        p.setXYZ(i, b.x, b.y, b.z);
        q.setXY(i, b.r * (1 + b.grow * b.t), b.t >= 1 ? 0 : b.alpha * (1 - b.t) * Math.min(1, b.t * 12));
      }
      mesh.visible = live > 0; mesh.material.uniforms.high.value = height;
      p.needsUpdate = q.needsUpdate = true;
    },
    info: () => ({ made: Boolean(mesh), live }),
  };
}
