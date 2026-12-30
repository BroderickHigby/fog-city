import {ferryTransform} from './south-waterfront/plan.mjs';
import {ferryLamps,crossingStones,graniteBollards} from './embarcadero/ferry-lamps.js';
import {createFallingLamps} from './falling-lamps.js';
import * as T from 'three';
import { createGltfLoader } from '../src/render/gltf-loader.ts';
import { marinaLanternGeometry, roadLampGeometry } from '../src/render/lamp-fixtures.ts';
import { marinaLamps, surveyedMarinaBlock } from './marina-landmarks/residential-lamps.mjs';
import { meshGroundHeight, circleBlockedBand, nearbyBuildings, pointInPolygon } from '../src/sim/world.ts';
import { createBreakableProps } from './breakable-props.mjs';
import { propsNear, PROP_SPECS } from '../src/sim/props.ts';
import { knockedMatrix } from './knockables/pose.js';
import { tiltOf } from './knockables/body.mjs';
import { weightOf } from './knockables/weights.mjs';
import { createConcreteMaterial } from './harbor-grade/concrete.js';
import { CITY_ASSET_ROOT } from './asset-root.mjs';
import { usedAt } from './load-time/used-at.mjs';
import { MARINA_WALK_WIDTH, curbGeometry, gutterGeometry, withEndRamps } from './curbs.mjs';
import { bankCurb, finishFerryCurb, footCurb } from './street-fixes/forecourt.mjs';
import { createHydrantSpot } from './street-fixes/hydrant-spots.mjs';
import { createSidewalkBacks, openGround } from './street-fixes/sidewalk-back.mjs';
import { createNeighborhoodCurbs } from './neighborhood-curbs.mjs';

import { sidewalkFinish } from './city-surfaces/neighborhoods.mjs';
import { isHowardMedianPaving } from './embarcadero/median-paving.mjs';
import { passCullFor } from '../src/render/pass-cull.ts';
import { createLampModels } from './street-lamp-models.js';
import { dropShapes } from '../src/render/drop-geometry.ts';
import { installSidewalkAge } from './city/street-age.mjs';
import { createCurbPaint } from './curb-paint.mjs';
import { dressParkWalks, inGoldenGatePark, inPanhandle } from './ggp-ground/kerbs.js';

export function createCurbView(scene, route, routeCurbs, world, roads, markings, forecourtStrips = [], { aged = false, path } = {}) {
  const ferry = new Set(forecourtStrips);
  // It gives its work in steps (air-perf/steps.mjs): runSteps(createCurbView(...)) has the curbs at once. (The lines inside are not
  // set in: that keeps the change small.)
  return (function* () {
  const names=new Map(roads.edges.filter(e=>e.name==='Market St'||e.name==='Van Ness Ave').map(e=>[e.id,e.name]));
  const brick=new T.TextureLoader().load(new URL('./pier39/plaza-pavers.webp',import.meta.url).href);
  brick.wrapS=brick.wrapT=T.RepeatWrapping;brick.colorSpace=T.SRGBColorSpace;brick.anisotropy=8;
  const concrete = new T.TextureLoader().load(CITY_ASSET_ROOT+'textures/surfaces/concrete_albedo.webp');
  concrete.colorSpace=T.SRGBColorSpace;
  concrete.wrapS=concrete.wrapT=T.RepeatWrapping;
  concrete.anisotropy=8;
  const stone = createConcreteMaterial({ name:'street-sidewalk-finishes',brick,concrete });
  stone.side = T.DoubleSide;
  const curbZone = aged ? createCurbPaint(roads, markings) : null;
  if (aged) installSidewalkAge(stone);
  const backs = createSidewalkBacks(world, openGround(roads, (x, z) => inGoldenGatePark(x, z) || inPanhandle(x, z)), path);
  function add(geometry, segments) {
    const back = backs.add(segments);
    let index = 0;
    const { indices } = geometry;
    // Curbs along a street have a concrete gutter; medians, the ferry plaza and the ramps at the ends have none.
    const gutter = gutterGeometry(aged ? segments.filter((s) => !s.drop && !ferry.has(s) && !isHowardMedianPaving(s)) : [], segments.length * 12);
    const vertices = segments.length * 12 + gutter.count;
    const positions = new Float32Array(vertices * 3);
    positions.set(geometry.positions); positions.set(gutter.positions, segments.length * 36);
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(positions, 3));
    // Each sidewalk has its own along-street and across-street metre axes.
    const slab = new Float32Array(vertices * 2), part = new Float32Array(vertices);
    slab.set(gutter.slab, segments.length * 24);
    const zones = curbZone && new Float32Array(vertices * 2).fill(99, segments.length * 24);
    let vertex = 0;
    for (const segment of segments) {
      const behind = back.backs[index++];
      const finish=isHowardMedianPaving(segment) ? -4 :
        segment.width===MARINA_WALK_WIDTH ? -3 : sidewalkFinish(names.get(segment.edge),segment.a.x,segment.a.z);
      for (const point of [segment.a, segment.b]) {
        const zone = zones && curbZone(segment.edge, point.x, point.z, segment.side);
        for (let face = 0; face < 6; face++, vertex++) {
          slab[vertex*2] = point.s ?? point.x*segment.dx/segment.len + point.z*segment.dz/segment.len;
          slab[vertex*2+1] = face >= 3 ? segment.width : 0;
          if (zones) zones.set(zone, vertex*2);
          part[vertex] = face === 2 || face === 3 ? finish : 3;
        }
        if (ferry.has(segment)) finishFerryCurb(positions, slab, part, vertex - 6);
        else { footCurb(positions, slab, vertex - 6); bankCurb(positions, slab, part, vertex - 6, point === segment.a ? behind.a : behind.b); }
      }
    }
    g.setAttribute('slab', new T.BufferAttribute(slab, 2));
    if (zones) g.setAttribute('curbZone', new T.BufferAttribute(zones, 2));
    g.setAttribute('part', new T.BufferAttribute(part, 1));
    const all = vertices > 65535 ? new Uint32Array(indices.length + gutter.indices.length) : new Uint16Array(indices.length + gutter.indices.length);
    all.set(indices); all.set(gutter.indices, indices.length);
    g.setIndex(new T.BufferAttribute(all, 1));
    g.computeVertexNormals();
    const mesh = new T.Mesh(g, stone);
    mesh.receiveShadow = true;
    scene.add(mesh);
    mesh.userData.sidewalkBack = back.handle;
    dressParkWalks(mesh, segments); // Golden Gate Park: walks, kerbs and verges over the strips (ggp-ground/kerbs.js)
    return mesh;
  }
  yield;
  const drawn=(segments)=>{const all=withEndRamps(segments,seg=>ferry.has(seg));return add(curbGeometry(all),all);};
  drawn(routeCurbs.segments);
  yield;
  const stream = createNeighborhoodCurbs(roads, world, {
    route,
    markings,
    onAdd(chunk) {
      return chunk.segments.length ? drawn(chunk.segments) : null;
    },
    onRemove(chunk, mesh) {
      if (mesh) {
        scene.remove(mesh);
        backs.remove(mesh.userData.sidewalkBack);
        dropShapes(mesh);
      }
    },
  });
  return { ...routeCurbs, contact: stream.contactWith(routeCurbs.contact), stream, backTop: backs.height,
    /** The drawn paving for a tree's square of soil: not on the Ferry forecourt or in a park, which have their own ground. */
    pavingAt(x, z) { const at = inGoldenGatePark(x, z) || inPanhandle(x, z) ? null : backs.paving(x, z); return at && !ferry.has(at.seg) ? at : null; },
    get strips() { return backs.count; },
    setWet:stone.userData.setWet, updateWet:stone.userData.step };
  })();
}
function radial() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d'),
    g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,210,137,.55)');
  g.addColorStop(0.43, 'rgba(255,198,125,.25)');
  g.addColorStop(1, 'rgba(255,192,101,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new T.CanvasTexture(canvas);
}
// The physical lens stays on a fallen pole. A separate instanced optical
// surface carries its light, so cutting one fixture also cuts its emitter.
function fixtureEmission(style) {
  const size=32, data=new Uint8Array(size*size*4);
  for (let y=0; y<size; y++) for (let x=0; x<size; x++) {
    const u=(x+.5)/size, v=(y+.5)/size;
    const hot=style==='lantern'
      ? Math.exp(-9*(u-.5)**2-8*(v-.42)**2)
      : Math.exp(-2.2*v*v)*(.92+.08*Math.cos(u*Math.PI*24));
    const intensity=.07+.93*hot;
    const n=4*(y*size+x);
    data[n]=Math.round(255*intensity);data[n+1]=Math.round(228*intensity);
    data[n+2]=Math.round((style==='lantern'?163:192)*intensity);data[n+3]=255;
  }
  const map=new T.DataTexture(data,size,size);
  map.minFilter=T.LinearFilter;map.magFilter=T.LinearFilter;map.needsUpdate=true;
  return new T.MeshBasicMaterial({map,transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    polygonOffset:true,polygonOffsetFactor:-1,opacity:0});
}

export function createRoadside(scene, route, world, curbs, roads, streetJson, knocks = null, standing = (x, z) => meshGroundHeight(world, x, z), crossing = undefined) {
  const fixtures = [], lamps = { mast: [], lantern: [], ferry: [], embarcadero: [] };
  const bySegment = new Map();
  const obstruction = (x, z, r) => {
    const y = meshGroundHeight(world, x, z);
    return circleBlockedBand(world, x, z, r, y + 0.3, y + 3);
  };
  function addLamp(point, style, id, y) {
    const index = lamps[style].length;
    lamps[style].push({...point,y});
    fixtures.push({id,index,style,kind:'lamp',x:point.x,z:point.z,...PROP_SPECS.lamp,r:.16});
  }
  for (let s = 16; s < route.length - 6; s += 29) {
    const street = route.street(s);
    if (roads && street.id === surveyedMarinaBlock) continue;
    const point = route.at(s, street.width / 2 + 1.3);
    if (curbs.contact(point.x, point.z) < .13 || obstruction(point.x, point.z, .5)) continue;
    // (the old twin lamps stand along the whole Embarcadero, one-armed masts on the other streets)
    addLamp(point,Math.hypot(point.x,point.z)<250?'ferry':street.name==='The Embarcadero'?'embarcadero':'mast','route-lamp:'+s,meshGroundHeight(world,point.x,point.z)+.38);
  }
  if (roads) for (const point of marinaLamps(roads,route)) {
    if (obstruction(point.x,point.z,.22) || propsNear(world,point.x,point.z,1).some(p=>Math.hypot(p.x-point.x,p.z-point.z)<p.r+.25)) continue;
    addLamp(point,point.style,point.id,meshGroundHeight(world,point.x,point.z)+.32);
  }
  const dark = new T.MeshStandardMaterial({ color: '#dbdfda', vertexColors:true, metalness: 0.51, roughness: 0.40 });
  const mat = (color) => new T.MeshStandardMaterial({ color, roughness: 0.78 });
  const bulb = new T.MeshStandardMaterial({
    color: '#fff4dd', vertexColors:true, roughness:.24, metalness:.12,

  });
  const arm = new T.Object3D();
  function batch(points, geo, material, place) {
    const mesh = new T.InstancedMesh(geo, material, points.length);
    points.forEach((p, i) => {
      arm.rotation.set(0, 0, 0);
      arm.scale.set(1, 1, 1);
      place(arm, p, i);
      arm.updateMatrix();
      mesh.setMatrixAt(i, arm.matrix);
    });
    mesh.computeBoundingSphere();
    scene.add(mesh);
    return mesh;
  }
  const lightWash = new T.MeshBasicMaterial({
    map: radial(),
    transparent: true,
    depthWrite: false,
    opacity: 0.4,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const concrete = new T.MeshStandardMaterial({ vertexColors:true, roughness:.74, metalness:.18 });
  const lanternGlass = new T.MeshStandardMaterial({ color:'#e6ded1',vertexColors:true,
    roughness:.23,metalness:.14 });
  const emitters = {mast:fixtureEmission('mast'),lantern:fixtureEmission('lantern')};
  const fallViews = {}, lampBatches = {};
  for (const [style,geometry,material] of [['mast',roadLampGeometry(),dark],['lantern',marinaLanternGeometry(),concrete]]) {
    const points = lamps[style];
    const origin = (o,p) => { o.position.set(p.x,p.y,p.z); o.rotation.y=Math.PI/2-p.heading; };
    const scale = style==='mast' ? .89 : 1; // same six-metre roadside mast as the original route fixture
    const place = (o,p) => { origin(o,p); o.scale.setScalar(scale); };
    const pole=batch(points,geometry.foot,material,place);
    const head=batch(points,geometry.lens,style==='lantern'?lanternGlass:bulb,place);
    const emitter=batch(points,geometry.lens,emitters[style],place);
    emitter.name='waterfront-'+style+'-emitters';
    pole.name='waterfront-'+style+'-frames';
    head.name='waterfront-'+style+'-lenses';
    const pool=batch(points,new T.PlaneGeometry(1,1),lightWash,(o,p)=>{
      const reach = style==='mast'?3:0;
      o.position.set(p.x-Math.cos(p.heading)*reach,p.y-.096,p.z-Math.sin(p.heading)*reach);
      o.rotation.x=-Math.PI/2;
      o.rotation.z=-p.heading;
      o.scale.set(style==='mast'?5.1:4.5,style==='mast'?8.8:4.5,1);
    });
    fallViews[style]=createFallingLamps(points,[pole,head],[pool,emitter]);
    lampBatches[style]={pole,head,emitter,points};
  }
  if(lamps.ferry.length){
    fallViews.ferry=ferryLamps(lamps.ferry,batch,lightWash);
    const stones=crossingStones(ferryTransform(),(x,z)=>meshGroundHeight(world,x,z));
    graniteBollards(stones,batch);
    fixtures.push(...stones);
  }
  if(lamps.embarcadero.length)fallViews.embarcadero=ferryLamps(lamps.embarcadero,batch,lightWash,{ banner:false, name:'Embarcadero', passCull:scene.isScene?passCullFor(scene):null });
  // Textured cobra-head and Marina lantern models replace the procedural fixtures once they load.
  const lampModels = createLampModels(scene, CITY_ASSET_ROOT, lampBatches);
  for (const item of fixtures) {
    const key = Math.floor(item.x / 24) + ',' + Math.floor(item.z / 24);
    if (!bySegment.has(key)) bySegment.set(key, []);
    bySegment.get(key).push(item);
  }
  // A small curbside work zone: three loose cones, knockables like the rest (knockables/knocks.mjs).
  const cones = [61, 65, 69].map((s, i) => {
    const p = route.at(s, route.street(s).width / 2 - 0.65),
      root = new T.Group();
    const foot = new T.Mesh(new T.BoxGeometry(0.43, 0.065, 0.43), mat('#2c3030'));
    foot.position.y = 0.04;
    root.add(foot);
    const cone = new T.Mesh(new T.ConeGeometry(0.17, 0.54, 14), mat('#d46020'));
    cone.position.y = 0.32;
    root.add(cone);
    const band = new T.Mesh(new T.CylinderGeometry(0.08, 0.11, 0.09, 14), mat('#e1dfd2'));
    band.position.y = 0.32;
    root.add(band);
    root.matrixAutoUpdate = false;
    scene.add(root);
    return {
      key: 'cone-' + i,
      kind: 'cone',
      x: p.x,
      y: 0,
      z: p.z,
      yaw: 0,
      root,
    };
  });
  // Asset pass: the textured cone model replaces the three primitive cones once it has loaded.
  // The primitives stay as the fallback when the file is missing.
  const propLoader = createGltfLoader(); // (the web copies of these models are packed)
  usedAt(['models/traffic-cone.glb'], cones.map((c) => [c.x, c.z]));
  propLoader.loadAsync(CITY_ASSET_ROOT + 'models/traffic-cone.glb').then(({ scene: model }) => {
    model.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    cones.forEach((c, i) => {
      const m = model.clone();
      m.position.y = 0.0075; // the primitive foot started 7.5 mm above the root
      m.rotation.y = i * 2.4;
      c.root.clear();
      c.root.add(m);
    });
  }).catch((error) => { console.warn('[roadside] traffic cone model failed to load', error); });
  // Asset pass: fire hydrants at the points in public/tiles/sf/hydrants.json (4,223 points; at first those of the start area).
  // Two tiers, one InstancedMesh per part (material) each, so at most 6 draw calls (+3 in the shadow pass):
  // - the 11,578-triangle hero mesh (street/hydrant.lod0.glb) for the HYDRANT_HERO.n nearest within HYDRANT_HERO.m,
  // - the 1,176-triangle mesh (hydrant.glb) for the next HYDRANT_FAR.n nearest within HYDRANT_FAR.m,
  // - nothing beyond (a 0.8 m hydrant is about 4 px tall at 140 m).
  // update(cameraPosition) re-picks the instances when the camera has moved 2 m (a grid lookup).
  const HYDRANT_HERO = { m: 24, n: 4 }, HYDRANT_FAR = { m: 140, n: 40 }, HYDRANT_CELL = 64;
  const hydrants = new T.Group();
  hydrants.name = 'street-hydrants';
  scene.add(hydrants);
  const hydrantLayer = { update() {}, info: () => ({ loaded: false }), keepOut() { return 0; }, refresh() {} };
  // The light mesh comes first and also stands in close by; the hero mesh follows.
  const HYDRANT_FILES = { hero: 'models/street/hydrant.lod0.glb', far: 'models/hydrant.glb' };
  const allHydrants = async () => (await streetJson('hydrants.json')).hydrants;
  allHydrants().then(async (list) => {
    const at = list.map((h) => [h.x, h.z]);
    usedAt([HYDRANT_FILES.far], at, { reach: HYDRANT_FAR.m });
    usedAt([HYDRANT_FILES.hero], at, { reach: HYDRANT_HERO.m, light: true });
    const light = propLoader.loadAsync(CITY_ASSET_ROOT + HYDRANT_FILES.far), hero = propLoader.loadAsync(CITY_ASSET_ROOT + HYDRANT_FILES.hero);
    hero.catch(() => {}); // (told below)
    const low = await light;
    const grid = new Map();
    const wall = (x, z) => nearbyBuildings(world, x, z, .3).some((b) => pointInPolygon(x, z, b.footprint));
    const spot = roads ? createHydrantSpot(roads, wall, crossing) : (h) => h;
    const place = (list) => {
      grid.clear();
      for (const h of list) {
        let hash = 0;
        for (const ch of h.id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
        const key = Math.floor(h.x / HYDRANT_CELL) + ',' + Math.floor(h.z / HYDRANT_CELL);
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push({ x: h.x, y: h.y, z: h.z, yaw: (hash % 360) * Math.PI / 180, placed: false });
      }
    };
    place(list);
    const tier = (gltf, label, cap, shadow) => {
      const parts = [];
      gltf.scene.updateMatrixWorld(true);
      gltf.scene.traverse((o) => {
        if (!o.isMesh) return;
        const inst = new T.InstancedMesh(o.geometry, o.material, cap);
        inst.name = 'street-hydrants:' + label + ':' + o.material.name;
        inst.count = 0;
        inst.visible = false;
        inst.castShadow = shadow;
        inst.receiveShadow = true;
        inst.userData.local = o.matrixWorld.clone();
        hydrants.add(inst);
        parts.push(inst);
      });
      return parts;
    };
    let heroParts = tier(low, 'hero', HYDRANT_HERO.n, true);
    const farParts = tier(low, 'far', HYDRANT_FAR.n, false);
    const m4 = new T.Matrix4(), q = new T.Quaternion(), up = new T.Vector3(0, 1, 0), pos = new T.Vector3(), one = new T.Vector3(1, 1, 1);
    const fill = (parts, list) => {
      for (const inst of parts) {
        list.forEach((p, i) => inst.setMatrixAt(i, m4.compose(pos.set(p.x, p.top ??= standing(p.x, p.z), p.z), q.setFromAxisAngle(up, p.yaw), one).multiply(inst.userData.local)));
        inst.count = list.length;
        inst.visible = list.length > 0;
        inst.instanceMatrix.needsUpdate = true;
        if (list.length) inst.computeBoundingSphere();
      }
    };
    let lastX = Infinity, lastZ = Infinity, shown = { hero: 0, far: 0, inRange: 0 }, keptOut = [];
    // (keepOut: [{ x, z, r }]: no hydrant drawn inside them; a trailer shot's road, where a few data points stand in the carriageway)
    hydrantLayer.keepOut = (zones = []) => { keptOut = zones.map(({ x, z, r }) => ({ x, z, r })); lastX = Infinity; return keptOut.length; };
    hydrantLayer.update = (camera) => {
      if (!camera || Math.hypot(camera.x - lastX, camera.z - lastZ) < 2) return;
      lastX = camera.x;
      lastZ = camera.z;
      const reach = Math.ceil(HYDRANT_FAR.m / HYDRANT_CELL), cx = Math.floor(camera.x / HYDRANT_CELL), cz = Math.floor(camera.z / HYDRANT_CELL);
      const near = [];
      for (let i = -reach; i <= reach; i++) {
        for (let j = -reach; j <= reach; j++) {
          for (const p of grid.get((cx + i) + ',' + (cz + j)) ?? []) {
            let d = Math.hypot(p.x - camera.x, p.z - camera.z);
            // (off the road when it first comes into view: all 4,223 at once would hold the start for 0.3 s)
            if (d < HYDRANT_FAR.m && !p.placed) { const s = spot(p); p.placed = true; p.none = !s; if (s) { p.x = s.x; p.z = s.z; d = Math.hypot(p.x - camera.x, p.z - camera.z); } }
            if (d < HYDRANT_FAR.m && !p.none && !(keptOut.length && keptOut.some((k) => Math.hypot(p.x - k.x, p.z - k.z) < k.r))) near.push([d, p]);
          }
        }
      }
      near.sort((a, b) => a[0] - b[0]);
      const heroList = near.filter(([d]) => d < HYDRANT_HERO.m).slice(0, HYDRANT_HERO.n).map(([, p]) => p);
      const farList = near.slice(heroList.length, heroList.length + HYDRANT_FAR.n).map(([, p]) => p);
      fill(heroParts, heroList);
      fill(farParts, farList);
      shown = { hero: heroList.length, far: farList.length, inRange: near.length };
    };
    hydrantLayer.info = () => ({ loaded: true, ...shown });
    // (the hydrants of the whole city are in: load-time/start-area.mjs)
    hydrantLayer.refresh = () => allHydrants().then((list) => { place(list); lastX = Infinity; });
    hero.then((full) => {
      const standIn = heroParts;
      heroParts = tier(full, 'hero', HYDRANT_HERO.n, true);
      for (const inst of standIn) { inst.removeFromParent(); inst.dispose(); }
      lastX = Infinity; // (placed at the next update)
    }).catch((error) => { console.warn('[roadside] the light hydrant stays close by', error); });
  }).catch((error) => { console.warn('[roadside] hydrant layer failed to load', error); });
  let cityLamps = null;
  const lampFalls = {
    // (a lamp with no style is one of the city's posts: city-lamps/)
    topple: (prop,dx,dz) => (prop.style ? fallViews[prop.style] : cityLamps)?.topple(prop,dx,dz) ?? false,
    reset() { for (const view of Object.values(fallViews)) view.reset(); cityLamps?.reset(); },
    update(dt) { for (const view of Object.values(fallViews)) view.update(dt); cityLamps?.step(dt); },
  };
  const breakables=createBreakableProps(lampFalls);
  function nearby(car) {
    breakables.begin();
    const cx = Math.floor(car.x / 24),
      cz = Math.floor(car.z / 24),
      out = [];
    for (let dx = -1; dx <= 1; dx++)
      for (let dz = -1; dz <= 1; dz++) {
        for(const prop of bySegment.get(cx+dx+','+(cz+dz))??[]) {
          const obstacle=breakables.obstacle(prop,car);
          if(obstacle)out.push(obstacle);
        }
      }
    for (const prop of propsNear(world, car.x, car.z, 9)) {
      const obstacle = breakables.obstacle(prop, car);
      if (obstacle) out.push(obstacle);
    }
    for (const prop of cityLamps?.obstacles(car, 9) ?? []) {
      const obstacle = breakables.obstacle(prop, car);
      if (obstacle) out.push(obstacle);
    }
    for (const c of cones) if (!knocks?.knocked(c.key) && Math.hypot(car.x - c.x, car.z - c.z) < 12) out.push({ x: c.x, z: c.z, r: 0.2, person: false, knock: c.key });
    return out;
  }
  function update(dt, contacts) {
    breakables.update(contacts);
    lampFalls.update(dt);
    for (const c of cones) {
      const pose = knocks?.pose(c.key) ?? null;
      if (pose === c.drawn && (!pose || c.settled)) continue;
      drawCone(c, pose);
    }
  }
  function drawCone(c, pose) {
    c.drawn = pose; c.settled = !pose || pose.rest;
    if (pose) knockedMatrix(pose, c.root.matrix);
    else c.root.matrix.makeTranslation(c.x, c.y, c.z);
    c.root.matrixWorldNeedsUpdate = true;
  }
  function reset() {
    breakables.reset();
    for (const c of cones) {
      c.y = meshGroundHeight(world, c.x, c.z) + 0.22 + curbs.contact(c.x, c.z);
      drawCone(c, null);
    }
    update(0, []);
  }
  reset();
  knocks?.add({ near: (point, reach) => cones.filter((c) => Math.abs(c.x - point.x) < reach + 1 && Math.abs(c.z - point.z) < reach + 1) });
  return {
    nearby,
    breakables,
    update,
    reset,
    hydrants: hydrantLayer,
    /** The lamps drawn here, and the mast's model for the city's other streets (city-lamps/), which hands itself back. */
    lampFixtures: fixtures.filter((f) => f.kind === 'lamp'),
    mastParts: () => lampModels.parts('mast'),
    setCityLamps(layer) { cityLamps = layer; },
    cones: () => cones.map((c) => {
      const pose = knocks?.pose(c.key);
      return { id: c.key, x: pose?.x ?? c.x, z: pose?.z ?? c.z, vx: pose?.vx ?? 0, vz: pose?.vz ?? 0, tilt: pose ? tiltOf(pose) : 0, mass: weightOf('cone').kg };
    }),
    setWeather(id) {
      lightWash.opacity = id === 'clear' ? 0 : id === 'fog' ? .23 : .4;
      emitters.mast.opacity = id === 'clear' ? 0 : id==='fog' ? .55 : .94;
      emitters.lantern.opacity = id === 'clear' ? 0 : id==='fog' ? .42 : .86;
      for(const material of Object.values(emitters))material.visible=material.opacity>0;
      fallViews.ferry?.setWeather(id);fallViews.embarcadero?.setWeather(id);
      lampModels.setWeather(id);
    },
  };
}
