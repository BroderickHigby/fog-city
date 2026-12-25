// What flies: the parts of a broken robot (and their way back), sparks, shots and flashes, and the robots' eyes.
// Fixed pools, no draws while no gun is out. No light is added to the scene: a change in the set of
// lights makes three.js rebuild every material (see the frame rate notes), so a flash is drawn, not lit.
import * as T from 'three';
import { createRayEffects } from './ray-effects.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const PARTS = [
  // [shape, x (right), y, z (forward), size x y z, tone]: where each part sits on a standing robot
  ['box', 0, 1.66, .02, .16, .15, .19, .62], ['box', 0, 1.54, .05, .11, .08, .12, .3], ['box', .09, 1.33, 0, .17, .16, .19, .5], ['box', -.09, 1.33, 0, .17, .16, .19, .42], ['box', 0, 1.18, 0, .25, .11, .17, .34], ['rod', 0, 1.05, 0, .12, .16, .12, .12], ['box', 0, .97, 0, .28, .11, .17, .3],
  ['rod', .25, 1.28, .02, .10, .30, .10, .55], ['rod', -.25, 1.28, .02, .10, .30, .10, .55], ['rod', .30, 1.0, .06, .08, .28, .08, .4], ['rod', -.30, 1.0, .06, .08, .28, .08, .4],
  ['rod', .10, .72, 0, .13, .42, .13, .5], ['rod', -.10, .72, 0, .13, .42, .13, .5], ['rod', .10, .29, 0, .10, .42, .10, .45], ['rod', -.10, .29, 0, .10, .42, .10, .45],
  ['box', .12, 1.36, .10, .13, .12, .02, .7], ['box', -.12, 1.30, .10, .12, .14, .02, .75], ['box', .1, 1.1, -.1, .15, .12, .02, .65],
  ['gear', .12, 1.15, .07, .18, .18, .18, .62], ['gear', -.14, 1.24, .05, .13, .13, .13, .73],
  ['wire', .08, 1.08, 0, .31, .31, .31, .12], ['wire', -.09, 1.16, 0, .26, .26, .26, .13],
];
const ROBOTS = 26, SPARKS = 420, BEAMS = 56, EYES = 96;
const HIDE = new T.Matrix4().makeScale(0, 0, 0);

export function createEffects(scene, random = Math.random) {
  const group = new T.Group(); group.name = 'uprising:effects'; group.visible = false; scene.add(group);
  const ray = createRayEffects(group);
  const metal = new T.MeshStandardMaterial({ color: 0xffffff, metalness: .82, roughness: .38 });
  const perKind = { box: PARTS.filter((p) => p[0] === 'box').length, rod: PARTS.filter((p) => p[0] === 'rod').length };
  const pool = (geometry, material, n, name) => {
    const m = new T.InstancedMesh(geometry, material, n);
    m.name = 'uprising:' + name; m.frustumCulled = false; m.count = 0; m.instanceMatrix.setUsage(T.DynamicDrawUsage); group.add(m);
    return m;
  };
  const box = pool(new RoundedBoxGeometry(1, 1, 1, 2, .2), metal, ROBOTS * perKind.box, 'plates');
  const rod = pool(new T.CapsuleGeometry(.5, .6, 3, 8).scale(1, 1 / 1.6, 1), metal, ROBOTS * perKind.rod, 'limbs');
  const cog = new T.Shape();
  for(let i=0;i<40;i++){
    const a=i*Math.PI/20, r=i%4<2?.5:.38;
    if(!i)cog.moveTo(r,0);else cog.lineTo(r*Math.cos(a),r*Math.sin(a));
  }
  cog.closePath();
  const hole=new T.Path(); hole.absarc(0,0,.2,0,Math.PI*2,true); cog.holes.push(hole);
  const gear = pool(new T.ExtrudeGeometry(cog,{depth:.18,bevelEnabled:false}).translate(0,0,-.09),metal,ROBOTS*2,'gears');
  const cable = new T.CatmullRomCurve3([[-.5,0,0],[-.23,.11,0],[.12,-.09,.18],[.48,.06,0]].map(p=>new T.Vector3(...p)));
  const wire = pool(new T.TubeGeometry(cable,12,.027,5),metal,ROBOTS*2,'cables');
  const meshes = {box,rod,gear,wire};
  for (const m of Object.values(meshes)) m.setColorAt(0, new T.Color(1, 1, 1));
  const glow = new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false });
  const beams = pool(new T.BoxGeometry(1, 1, 1), glow, BEAMS, 'shots'); beams.setColorAt(0, new T.Color(1, 1, 1));
  const eyes = pool(new T.SphereGeometry(1, 8, 6), new T.MeshBasicMaterial({ color: 0xff3a14, toneMapped: false }), EYES, 'eyes');

  // Sparks: one draw of points.
  const sp = { at: new Float32Array(SPARKS * 3), v: new Float32Array(SPARKS * 3), life: new Float32Array(SPARKS), of: new Float32Array(SPARKS).fill(1), tint: new Float32Array(SPARKS * 3), floor: new Float32Array(SPARKS), next: 0, live: 0 };
  const sparkGeometry = new T.BufferGeometry();
  sparkGeometry.setAttribute('position', new T.BufferAttribute(sp.at, 3).setUsage(T.DynamicDrawUsage));
  sparkGeometry.setAttribute('color', new T.BufferAttribute(sp.tint, 3).setUsage(T.DynamicDrawUsage));
  const sparks = new T.Points(sparkGeometry, new T.PointsMaterial({ size: .026, vertexColors: true, transparent: true, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false }));
  sparks.name = 'uprising:sparks'; sparks.frustumCulled = false; group.add(sparks);

  const o = new T.Object3D(), m = new T.Matrix4(), color = new T.Color(), v = new T.Vector3(), w = new T.Vector3(), q = new T.Quaternion(), e = new T.Euler();
  const wrecks = [], shots = []; let eyeCount = 0;

  function spark(x, y, z, n, { speed = 5, up = 2, tint = [3, 1.7, .5], life = .5, dir = null, floor = y - 1.2 } = {}) {
    for (let i = 0; i < n; i++) {
      const k = sp.next; sp.next = (sp.next + 1) % SPARKS;
      const a = random() * Math.PI * 2, c = random() * 2 - 1, s = Math.sqrt(1 - c * c), g = speed * (.35 + random());
      sp.at.set([x, y, z], k * 3);
      sp.v.set([Math.cos(a) * s * g + (dir?.x ?? 0), c * g * .7 + up * random() + (dir?.y ?? 0), Math.sin(a) * s * g + (dir?.z ?? 0)], k * 3);
      sp.life[k] = sp.of[k] = life * (.5 + random()); sp.floor[k] = floor;
      sp.tint.set(tint, k * 3);
    }
  }
  /** Where part i of the robot stands when the robot is whole. */
  function seat(i, r, outV, outQ) {
    const p = PARTS[i], fx = Math.sin(r.heading), fz = -Math.cos(r.heading);
    outV.set(r.x - fz * p[1] + fx * p[3], r.y + p[2], r.z + fx * p[1] + fz * p[3]);
    outQ.setFromAxisAngle(v.set(0, 1, 0), -r.heading);
  }
  function broke(r, vx, vz, explosive = false) {
    if(explosive) {
      ray.explode(r);
      spark(r.x,r.y+1.2,r.z,80,{speed:8,up:3,floor:r.y,life:.8});
    }
    let wreck = wrecks.find((x) => x.id === r.id);
    if (!wreck) { if (wrecks.length >= ROBOTS) wrecks.shift(); wrecks.push(wreck = { id: r.id }); }
    Object.assign(wreck, { r, t: 0, back: null, still: false });
    wreck.parts = PARTS.map((p, i) => {
      const at = new T.Vector3(), rot = new T.Quaternion(); seat(i, r, at, rot);
      const force = .35 + random() * .9;
      const burst = explosive ? 1.7 : 1;
      return { at, rot, v: new T.Vector3(vx * force + (random() - .5) * 4.4 * burst, 1.2 + random() * 4 * burst + Math.hypot(vx, vz) * .16, vz * force + (random() - .5) * 4.4 * burst),
        spin: new T.Vector3(random() - .5, random() - .5, random() - .5).multiplyScalar(22), floor: r.y + Math.min(p[4], p[6]) * .5, rest: false, from: null };
    });
    spark(r.x, r.y + 1.2, r.z, 34, { speed: 6, up: 4, floor: r.y, life: .7 });
    spark(r.x, r.y + 1.2, r.z, 8, { speed: 2, up: 2, tint: [.5, 1.6, 3], floor: r.y, life: .9 });
  }
  /** The parts rise and find their places again within `seconds`. */
  function gather(r, seconds) {
    const wreck = wrecks.find((x) => x.id === r.id);
    if (!wreck) return;
    wreck.back = { t: 0, of: Math.max(.05, seconds) }; wreck.still = false;
    for (const p of wreck.parts) p.from = { at: p.at.clone(), rot: p.rot.clone() };
  }
  function whole(r) {
    const i = wrecks.findIndex((x) => x.id === r.id);
    if (i >= 0) wrecks.splice(i, 1);
    spark(r.x, r.y + 1.1, r.z, 10, { speed: 2.5, tint: [3, .9, .2], floor: r.y, life: .35 });
  }
  /** The pistol and shotgun leave a short-lived warm flash. */
  function shot(a, b, { wide = .012 } = {}) {
    shots.push({a:a.clone(), b:b.clone(), t:0, life:.07, wide, tint:[3.2,2.1,.9]});
    if (shots.length > BEAMS - 6) shots.splice(0, shots.length - BEAMS + 6);
  }
  function flash(at, dir, size = 1) {
    shots.push({ a: at.clone(), b: at.clone().add(v.copy(dir).multiplyScalar(.14 * size)), t: 0, life: .05, wide: .034 * size, tint: [4, 2.4, .8] });
    for (let i = 0; i < 6; i++) shots.push({ a: at.clone(), b: at.clone().add(v.copy(dir).multiplyScalar(.13 * size).add(w.set(random() - .5, random() - .5, random() - .5).multiplyScalar(.3 * size))), t: 0, life: .04, wide: .009 * size, tint: [3.2, 1.5, .35] });
  }
  function beginEyes() { eyeCount = 0; }
  function eye(x, y, z, size) {
    if (eyeCount >= EYES) return;
    m.makeScale(size, size, size).setPosition(x, y, z); eyes.setMatrixAt(eyeCount++, m);
  }

  function frame(dt) {
    group.visible = Boolean(ray.active() || wrecks.length || shots.length || eyeCount || sp.live || sp.life.some((l) => l > 0));
    if (!group.visible) return;
    ray.frame(dt);
    eyes.count = eyeCount; eyes.instanceMatrix.needsUpdate = true;
    // --- parts
    for (const mesh of Object.values(meshes)) mesh.count = 0;
    for (const wreck of wrecks) {
      wreck.t += dt; let moving = false;
      const back = wreck.back; if (back) back.t = Math.min(back.of, back.t + dt);
      wreck.parts.forEach((p, i) => {
        const [kind, , , , sx, sy, sz, tone] = PARTS[i];
        if (back) {
          const u = Math.min(1, Math.max(0, back.t / back.of * 1.35 - (i % 5) * .08)), k = u * u * (3 - 2 * u);
          seat(i, wreck.r, w, q);
          p.at.lerpVectors(p.from.at, w, k); p.at.y += Math.sin(k * Math.PI) * .5; p.rot.slerpQuaternions(p.from.rot, q, k);
        } else if (!p.rest) {
          moving = true;
          p.v.y -= 9.81 * dt; p.at.addScaledVector(p.v, dt);
          q.setFromEuler(e.set(p.spin.x * dt, p.spin.y * dt, p.spin.z * dt)); p.rot.premultiply(q);
          if (p.at.y < p.floor) {
            p.at.y = p.floor;
            if (p.v.y < -2.2 && random() < .5) spark(p.at.x, p.at.y + .02, p.at.z, 3, { speed: 1.6, up: 1.5, life: .25, floor: p.floor });
            p.v.y = p.v.y < -.7 ? -p.v.y * .34 : 0; p.v.x *= .66; p.v.z *= .66; p.spin.multiplyScalar(.5);
            if (!p.v.y && Math.hypot(p.v.x, p.v.z) < .25) { p.rest = true; }
          }
        }
        o.position.copy(p.at); o.quaternion.copy(p.rot); o.scale.set(sx, sy, sz); o.updateMatrix();
        const mesh = meshes[kind], at = mesh.count++;
        mesh.setMatrixAt(at, o.matrix); mesh.setColorAt(at, color.setRGB(tone * .8, tone * .82, tone * .85));
      });
      wreck.still = !moving && !back;
    }
    for (const mesh of Object.values(meshes)) if (mesh.count) { mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true; }
    // --- shots
    for (let i = shots.length - 1; i >= 0; i--) if ((shots[i].t += dt) > shots[i].life + dt) shots.splice(i, 1);
    shots.forEach((s, i) => {
      const k = Math.max(0, 1 - s.t / (s.life + .02));
      w.copy(s.b).sub(s.a); const l = w.length() || .001;
      o.position.copy(s.a).addScaledVector(w, .5); o.quaternion.setFromUnitVectors(v.set(0, 0, 1), w.divideScalar(l)); o.scale.set(s.wide, s.wide, l); o.updateMatrix();
      beams.setMatrixAt(i, o.matrix); beams.setColorAt(i, color.setRGB(s.tint[0] * k, s.tint[1] * k, s.tint[2] * k));
    });
    beams.count = shots.length; if (shots.length) { beams.instanceMatrix.needsUpdate = true; beams.instanceColor.needsUpdate = true; }
    // --- sparks
    let live = 0;
    for (let k = 0; k < SPARKS; k++) {
      if (sp.life[k] <= 0) continue;
      sp.life[k] -= dt; const j = k * 3;
      if (sp.life[k] <= 0) { sp.at[j + 1] = -999; continue; }
      live++; sp.v[j + 1] -= 9.81 * dt;
      sp.at[j] += sp.v[j] * dt; sp.at[j + 1] += sp.v[j + 1] * dt; sp.at[j + 2] += sp.v[j + 2] * dt;
      if (sp.at[j + 1] < sp.floor[k]) { sp.at[j + 1] = sp.floor[k]; sp.v[j + 1] *= -.4; sp.v[j] *= .6; sp.v[j + 2] *= .6; }
      const fade = Math.exp(-dt * 2.2); sp.tint[j] *= fade; sp.tint[j + 1] *= fade * .98; sp.tint[j + 2] *= fade * .96;
    }
    sp.live = live; sparks.visible = live > 0;
    if (live) { sparkGeometry.attributes.position.needsUpdate = true; sparkGeometry.attributes.color.needsUpdate = true; }
  }
  // (unused points start under the ground)
  for (let k = 0; k < SPARKS; k++) sp.at[k * 3 + 1] = -999;
  for (const mesh of [box, rod, beams, eyes]) mesh.setMatrixAt(0, HIDE);
  return { group, ray, spark, broke, gather, whole, shot, flash, beginEyes, eye, frame, clear() { ray.clear(); wrecks.length = shots.length = 0; eyeCount = 0; sp.life.fill(0); },
    info: () => ({ ...ray.info(), wrecks: wrecks.length, shots: shots.length, sparks: sp.live, eyes: eyeCount }),
    dispose() { ray.dispose(); group.removeFromParent(); for (const x of group.children) { x.geometry.dispose(); x.material.dispose(); x.dispose?.(); } } };
}
