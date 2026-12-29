import * as T from 'three';
import { AIR_LITE } from '../air-perf/lite.js';
import { TRAIL_WIDTH } from './alignment.mjs';
import { onTrailCrossing } from './crossings.mjs';
import { advanceRider, createRiderStates, riderSpeed } from './motion.mjs';
import { makeSections } from './sections.mjs';
import { createLaneRiders, stepLaneRider } from './lane.mjs';
import { createBicycle, loadCyclists } from './bikes.js';
import { warm } from '../load-time/warm.js';

import { CITY_ASSET_ROOT } from '../asset-root.mjs';
function trailPavement() {
  const loader = new T.TextureLoader();
  const texture = (file, color) => {
    const t = loader.load(CITY_ASSET_ROOT + 'textures/surfaces/asphalt_' + file + '.webp');
    if (color) t.colorSpace = T.SRGBColorSpace;
    t.wrapS = t.wrapT = T.RepeatWrapping;
    t.anisotropy = 8;
    return t;
  };
  const material = new T.MeshStandardMaterial({
    map: texture('albedo', true), normalMap: texture('normal', false), normalScale: new T.Vector2(.18,.18),
    roughness:.93, metalness:0, polygonOffset:true, polygonOffsetFactor:-1,
  });
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      vec2 uv = vMapUv;
      float edge = abs((uv.x - .5)*${TRAIL_WIDTH.toFixed(2)});
      float aa = min(.07,max(.002,fwidth(edge)));
      float stripe = 1. - smoothstep(.042-aa,.042+aa,edge);
      float cycle = abs(fract(uv.y-.22+.5)-.5)*7.5;
      float run = 1.-smoothstep(1.06,1.06+max(.01,fwidth(cycle)),cycle);
      // Rolled path asphalt: the scan's loose, bright stones are pressed into an even gray-brown.
      vec3 even = texture2D(map,vMapUv,6.).rgb;
      diffuseColor.rgb = mix(even*vec3(.93,.9,.86),diffuseColor.rgb,.38);
      vec3 wornPaint = vec3(.61,.435,.13) * (.76 + diffuseColor.g*.64);
      diffuseColor.rgb = mix(diffuseColor.rgb*1.16,wornPaint,stripe*run*.86);`);
  };
  material.customProgramCacheKey = () => 'marina-asphalt-stripe-v2';
  return material;
}
function cycleSymbol() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const g = c.getContext('2d');
  g.strokeStyle = 'rgba(230,225,204,.86)';
  g.fillStyle = g.strokeStyle;
  g.lineWidth = 6;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const line = (...ps) => {
    g.beginPath();
    g.moveTo(...ps[0]);
    ps.slice(1).forEach((p) => g.lineTo(...p));
    g.stroke();
  };
  for (const x of [30, 96]) {
    g.beginPath();
    g.arc(x, 169, 19, 0, Math.PI * 2);
    g.stroke();
  }
  line([30, 169], [52, 135], [68, 168], [30, 169]);
  line([52, 135], [86, 133], [68, 168]);
  line([96, 169], [84, 123], [75, 123]);
  line([46, 133], [58, 133]);
  g.beginPath();
  g.moveTo(64, 28);
  g.lineTo(86, 63);
  g.lineTo(72, 59);
  g.lineTo(72, 99);
  g.lineTo(56, 99);
  g.lineTo(56, 59);
  g.lineTo(42, 63);
  g.closePath();
  g.fill();
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}
/** White dashes along both edges of the paving where it crosses a street. */
function crossingLines(trail, sections) {
  const DASH = 0.6,
    WIDTH = 0.3,
    edge = TRAIL_WIDTH / 2 - 0.1,
    positions = [],
    index = [];
  for (let s = 0; s + DASH < trail.length; s += DASH * 2) {
    const a = trail.at(s),
      b = trail.at(s + DASH);
    if (!onTrailCrossing(a.x, a.z) || !onTrailCrossing(b.x, b.z)) continue;
    for (const [near, far] of [[-edge, -edge + WIDTH], [edge - WIDTH, edge]]) {
      const base = positions.length / 3;
      for (const [station, offset] of [[s, near], [s, far], [s + DASH, near], [s + DASH, far]]) {
        const p = trail.at(station, offset);
        positions.push(p.x, sections.height(station, offset) + 0.012, p.z);
      }
      index.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const lines = new T.Mesh(
    geometry,
    new T.MeshStandardMaterial({ color: 0xcfccc0, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -3 }),
  );
  lines.name = 'marina-trail:crossings';
  lines.receiveShadow = true;
  return lines;
}
function makePaving(scene, trail, sections) {
  const paving = trailPavement();
  const marks = new T.MeshStandardMaterial({
    map: cycleSymbol(),
    transparent: true,
    alphaTest: 0.12,
    roughness: 0.9,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
  });
  // (air-perf 2: four times longer pieces off the trailer paths: some 30 small draws became 8)
  const piece = AIR_LITE ? 192 : 48;
  for (let start = 0; start < sections.count; start += piece) {
    const end = Math.min(start + piece, sections.count),
      vertices = [],
      uv = [],
      indices = [];
    for (let i = start; i <= end; i++) {
      const s = i * sections.step;
      for (const [offset, base] of [
        [-TRAIL_WIDTH / 2, true],
        [-TRAIL_WIDTH / 2, false],
        [TRAIL_WIDTH / 2, false],
        [TRAIL_WIDTH / 2, true],
      ]) {
        const p = trail.at(s, offset),
          top = sections.height(s, offset);
        vertices.push(p.x, base ? Math.min(top - 0.025, sections.groundTop(p) - 0.1) : top, p.z);
        uv.push(offset / TRAIL_WIDTH + 0.5, s / 7.5);
      }
      if (i > start)
        for (let j = 0; j < 3; j++) {
          const a = (i - start - 1) * 4 + j;
          indices.push(a, a + 1, a + 4, a + 1, a + 5, a + 4);
        }
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
    geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mesh = new T.Mesh(geo, paving);
    mesh.receiveShadow = true;
    mesh.name = 'marina-trail:paving';
    scene.add(mesh);
  }
  scene.add(crossingLines(trail, sections));
  const symbols = new T.InstancedMesh(
    new T.PlaneGeometry(0.81, 1.48),
    marks,
    2 * Math.floor((trail.length - 30) / 115),
  );
  const dummy = new T.Object3D();
  let count = 0;
  for (let s = 32; s + 115 < trail.length; s += 115)
    for (const sign of [1, -1]) {
      const station = s + (sign === -1 ? 2.4 : 0),
        offset = sign * 0.84,
        p = trail.at(station, offset);
      dummy.position.set(p.x, sections.height(station, offset) + 0.018, p.z);
      dummy.rotation.order = 'YXZ';
      dummy.rotation.set(-Math.PI / 2, -p.heading + (sign === -1 ? Math.PI : 0), 0);
      dummy.updateMatrix();
      symbols.setMatrixAt(count++, dummy.matrix);
    }
  symbols.count = count;
  symbols.computeBoundingSphere();
  scene.add(symbols);
  return paving;
}
function createKites(scene, ground) {
  const spots = [
      [-3897, -1235],
      [-4150, -1217],
    ],
    colors = [0xcb593c, 0x349aa5];
  return spots.map(([x, z], i) => {
    const y = ground(x, z) + 0.05,
      person = {
        id: 906201 + i,
        x,
        y,
        z,
        heading: -0.25,
        v: 0,
        visible: true,
        activity: 'watching',
        role: 'kite flier',
        knockable: true,
      };
    const kite = new T.Group(),
      wing = new T.BufferGeometry();
    wing.setAttribute(
      'position',
      new T.Float32BufferAttribute(
        [
          0, 0.52, 0, -0.59, 0.03, 0.04, 0, 0, 0.15, 0, 0.52, 0, 0, 0, 0.15, 0.59, 0.03, 0.04, -0.59, 0.03, 0.04,
          0, -0.73, 0, 0, 0, 0.15, 0.59, 0.03, 0.04, 0, 0, 0.15, 0, -0.73, 0,
        ],
        3,
      ),
    );
    wing.computeVertexNormals();
    const c1 = new T.Color(colors[i]),
      c2 = new T.Color(0xe5cb86);
    wing.setAttribute(
      'color',
      new T.Float32BufferAttribute(
        Array.from({ length: 12 }, (_, n) => (Math.floor(n / 3) % 3 ? c1 : c2).toArray()).flat(),
        3,
      ),
    );
    kite.add(
      new T.Mesh(wing, new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, roughness: 0.8 })),
    );
    const geometry = new T.BufferGeometry(),
      pos = new T.Float32BufferAttribute(new Float32Array(9), 3);
    geometry.setAttribute('position', pos);
    const line = new T.Line(
      geometry,
      new T.LineBasicMaterial({ color: 0x706d64, transparent: true, opacity: 0.7 }),
    );
    line.frustumCulled = false;
    scene.add(kite, line);
    return {
      person,
      update(t, camera) {
        kite.visible = line.visible = Math.hypot(camera.x - x, camera.z - z) < 160;
        if (!kite.visible) return;
        const a = t * 0.49 + i * 3;
        kite.position.set(
          x + 3 + 1.7 * Math.sin(a),
          y + 6.4 + 0.65 * Math.sin(a + 0.7),
          z - 6 - 0.8 * Math.cos(a * 0.7),
        );
        kite.rotation.set(-0.27, 0.12, 0.21 * Math.sin(a));
        pos.setXYZ(0, x + 0.18, y + 1, z - 0.18);
        pos.setXYZ(1, (x + kite.position.x) / 2, y + 3.35, z - 3.1);
        pos.setXYZ(2, kite.position.x, kite.position.y, kite.position.z);
        pos.needsUpdate = true;
      },
    };
  });
}
export function createTrailLife(scene, { trail, ground, curbTop, harborGrade, low, lane = null, laneTop = null }) {
  const sections = makeSections(trail, ground, curbTop, harborGrade);
  const paving = makePaving(scene, trail, sections),
    riders = createRiderStates(trail),
    laneRiders = lane && !low ? createLaneRiders(lane) : [], onLane = [], cab = {};
  const kites = createKites(scene, ground),
    fliers = kites.map((k) => k.person);
  const group = new T.Group();
  scene.add(group);
  group.name = 'waterfront:bicycles';
  let pool = [],
    loading = false,
    clock = 0,
    nextLoad = 0,
    visible = 0;
  const assigned = new Map();
  return {
    fliers,
    /** Height of the path's paving at (x, z), or null beside it. */
    top: sections.top,
    update(dt, car, camera, walkers) {
      clock += dt;
      kites.forEach((k) => k.update(clock, camera));
      const nearby = [];
      for (const r of riders) {
        if (r.person?.fall) { r.speed = 0; if (Math.hypot(r.x - camera.x, r.z - camera.z) < 155) nearby.push({ r, distance: 0 }); else r.person.fall = null; continue; }
        const distance = Math.hypot(r.x - camera.x, r.z - camera.z);
        if (distance < 155) nearby.push({ r, distance });
        const speed = distance < 160 ? riderSpeed(r, car, walkers, riders) : r.cruise;
        r.speed +=
          Math.sign(speed - r.speed) * Math.min(Math.abs(speed - r.speed), dt * (speed < r.speed ? 3.6 : 1.2));
        advanceRider(trail, r, dt);
      }
      if (laneRiders.length) {
        // (the car takes a place in the lane like one more rider, only wider)
        Object.assign(cab, { x: car.x, z: car.z, heading: car.heading, speed: car.speed, reach: 1.7 });
        onLane.length = 0;
        for (const r of laneRiders) if (Math.hypot(r.x - camera.x, r.z - camera.z) < 170) onLane.push(r);
        const ahead = [cab, ...onLane];
        for (const r of laneRiders) {
          const distance = Math.hypot(r.x - camera.x, r.z - camera.z), seen = distance < 170;
          if (r.person?.fall) { r.speed = 0; if (seen) nearby.push({ r, distance: 0 }); else r.person.fall = null; continue; }
          if (distance < 155) nearby.push({ r, distance });
          stepLaneRider(lane, r, dt, { car: seen ? car : null, seen, safe: seen ? riderSpeed(r, null, walkers, ahead, 0.85) : r.cruise });
        }
      }
      if (nearby.length && !loading && clock >= nextLoad) {
        loading = true;
        loadCyclists()
          .then(async (bodies) => {
            const made = Array.from({ length: low ? 4 : 8 }, (_, i) => createBicycle(i, bodies[i % 2]));
            // (a rider comes into view with the programs made: load-time/warm.js)
            await Promise.all(made.map((bike) => warm(bike.group)));
            for (const bike of made) {
              bike.group.visible = false;
              group.add(bike.group);
              pool.push(bike);
            }
          })
          .catch((error) => {
            loading = false;
            nextLoad = clock + 15;
            console.warn('Marina cyclist asset unavailable', error);
          });
      }
      nearby.sort((a, b) => a.distance - b.distance);
      visible = Math.min(pool.length, nearby.length);
      const selected = nearby.slice(0, visible).map((n) => n.r);
      for (const [r, bike] of assigned)
        if (!selected.includes(r)) {
          bike.group.visible = false;
          assigned.delete(r);
        }
      for (const r of selected) {
        let bike = assigned.get(r);
        if (!bike) {
          bike = pool.find((b) => !b.group.visible);
          assigned.set(r, bike);
          bike.group.visible = true;
        }
        let y;
        if (r.lane) {
          const road = ground(r.x, r.z);
          y = road + ((r.up > 0.3 ? laneTop?.(r.x, r.z) ?? road : road) - road) * Math.min(1, Math.max(0, (r.up - 0.3) / 0.2));
        } else y = sections.height(r.station, r.offset);
        bike.group.position.set(r.x, y, r.z);
        bike.group.rotation.y = -r.heading;
        // The rider for promenade/tumble.mjs: thrown off when the car touches the bicycle.
        const w = (r.person ??= { id: 907000 + r.id, type: 'cyclist', knockable: true, rides: true, v: 0 });
        w.pointsNow = bike.points;
        if (w.fall) { bike.fallen(w, y, dt); continue; }
        w.x = r.x; w.y = y; w.z = r.z; w.heading = r.heading;
        bike.pose(r.phase, r.roll);
      }
    },
    /** The cyclists as drawn, for promenade/tumble.mjs. */
    cyclists: () => [...assigned.keys()].map((r) => r.person).filter(Boolean),
    setWeather(wet) {
      paving.roughness = 0.91 - 0.36 * wet;
    },
    info() {
      return {
        metres: Math.round(trail.length),
        cyclists: riders.length,
        laneCyclists: laneRiders.length,
        loaded: pool.length,
        visible,
        kiteFliers: fliers.length,
        riders: [...assigned.keys()].map((r) => ({
          id: r.id,
          x: r.x,
          z: r.z,
          heading: r.heading,
          speed: r.speed,
          phase: r.phase,
        })),
      };
    },
  };
}
