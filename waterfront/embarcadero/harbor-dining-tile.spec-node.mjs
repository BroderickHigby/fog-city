import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DoubleSide, Group, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { createTileLoader } from '../../src/render/gltf-loader.ts';
import { characterizeBuildings, addBuildingCharacter } from '../../src/render/building-character.ts';
import { MeshBuilder } from '../../src/render/tile-geometry.ts';
import { createNightMaterials } from '../../src/render/props.ts';
import { createSharedMaterials } from '../../src/render/materials.ts';
import { TileStreamer } from '../../src/render/tile-streamer.ts';
import { buildWorld, circleBlockedBand, meshGroundHeight } from '../../src/sim/world.ts';
import { makeFoot, stepFoot, FOOT } from '../../src/sim/foot.ts';
import { NEUTRAL_INPUT } from '../../src/sim/contract.ts';
import { harborDiningFootObstacles } from './harbor-dining-foot.mjs';
import { anglerRegistration, createAnglerTile, openAnglerGroundFloor } from './harbor-dining-tile.mjs';

const tileFile = name => new URL('../../public/tiles/sf/' + name, import.meta.url);
const json = name => JSON.parse(readFileSync(tileFile(name)));
const collider = json('t0_0.collider.json');
const building = collider.buildings.find(b => b.id === '201006.0006618');
const formerAnchor = collider.buildings.find(b => b.id === '201006.0005323');
const tile = json('manifest.json').tiles.find(t => t.id === 't0_0');
const bytes = readFileSync(tileFile('t0_0.glb'));

function wallRay(record, edge, t, y) {
  const a = record.footprint[edge], b = record.footprint[(edge+1) % record.footprint.length];
  const outward = new Vector3(a[1]-b[1], 0, b[0]-a[0]).normalize();
  const origin = new Vector3(a[0]+(b[0]-a[0])*t, y, a[1]+(b[1]-a[1])*t);
  return new Raycaster(origin.addScaledVector(outward, .4), outward.negate(), 0, .8);
}

for (const compressed of [true, false]) {
  test((compressed ? 'packed GLB' : 'collider fallback') + ' opens only the signed ground-floor frontage', async () => {
    const events = [], root = new Group(), visibility = [];
    const adapter = createAnglerTile(() => {
      const group = new Group();
      group.userData.setNight = n => events.push(n);
      group.userData.dispose = () => events.push('unload');
      return group;
    });
    adapter.setNight(.6);
    const menu = surveyedPoint(8.9733,.84);
    assert.equal(adapter.footObstacles(menu).length,0);
    let checked = 0;
    const streamer = new TileStreamer({
      parent:root, materials:createSharedMaterials(), night:createNightMaterials(),
      manifest:{world:'sf',tiles:[compressed ? tile : {...tile,glb:null}]}, base:'/', ground:()=>3,
      roads:null, colliders:new Map([[tile.id,collider]]), radius:100, glbRetryMs:0,
      loadGltf:()=>createTileLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset+bytes.byteLength),''),
      prepareBuildingGeometry(id, geo, matrix, group, records) {
        const original = geo.clone(), before = original.getIndex(), after = geo.getIndex();
        const [,first,count] = geo.userData.fcBuildings.find(([id])=>id===building.id);
        assert.equal(openAnglerGroundFloor('t0_1', geo, matrix), false);
        adapter.prepare(id, geo, matrix, group);
        const changed = [];
        for (let at = 0; at < after.count; at+=3) {
          if (![0,1,2].some(s => after.getX(at+s)!==before.getX(at+s))) continue;
          assert.ok(at>=first && at<first+count, 'changed another parcel');
          changed.push(at);
        }
        assert.equal(changed.length, 2, 'two native triangles');
        for (const [key, attr] of Object.entries(original.attributes)) {
          const updated = geo.getAttribute(key);
          for (let i=0; i<attr.count; i++) {
            for (let c=0; c<attr.itemSize; c++)
              assert.equal(updated.getComponent(i,c),attr.getComponent(i,c),'original vertex changed: '+key);
          }
        }
        const mesh = new Mesh(geo, new MeshBasicMaterial({side:DoubleSide}));
        mesh.matrixAutoUpdate = false;
        mesh.matrix.copy(matrix);
        mesh.updateMatrixWorld(true);
        const control = mesh.clone();
        control.geometry = original;
        const hit = (ray, m) => ray.intersectObject(m, false)[0];
        for (const t of [.07,.32,.71,.94]) {
          for (const y of [3.60,5.20,8.725,8.735,11,23]) {
            const ray = wallRay(building, 1, t, y);
            const was = hit(ray, control), now = hit(ray, mesh);
            assert.ok(was, 'baseline ray missed');
            if (y < 8.73) assert.equal(now, undefined, 'generic wall blocks the shop');
            else {
              assert.ok(now && now.point.distanceTo(was.point)<.0001);
              assert.ok(now.uv.distanceTo(was.uv)<.002, 'texture shifted above the lintel');
            }
          }
        }
        for (const record of [building, formerAnchor]) {
          for (let edge=0; edge<record.footprint.length; edge++) {
            if (record === building && edge === 1) continue;
            for (const y of [4.1,12]) {
              const ray=wallRay(record,edge,.42,y), was=hit(ray,control), now=hit(ray,mesh);
              assert.ok(was && now && was.point.equals(now.point) && was.uv.equals(now.uv));
            }
          }
          const center = record.footprint.reduce((p,[x,z]) => p.add(new Vector3(x,0,z)),new Vector3())
            .multiplyScalar(1/record.footprint.length);
          center.y = record.topY+1;
          const roof = new Raycaster(center,new Vector3(0,-1,0),0,2);
          assert.ok(Math.abs(hit(roof,control).point.y-record.topY)<.03);
          assert.ok(hit(roof,control).point.equals(hit(roof,mesh).point));
        }
        const character = characterizeBuildings(geo, matrix, records).find(b => b.id === building.id);
        const builder = new MeshBuilder();
        addBuildingCharacter(builder,character);
        const built = builder.build();
        const [a,b] = building.footprint.slice(1,3), len=Math.hypot(b[0]-a[0],b[1]-a[1]);
        const alongX=(b[0]-a[0])/len, alongZ=(b[1]-a[1])/len;
        for (let i=0; i<built.positions.length; i+=3) {
          const [x,y,z]=built.positions.slice(i,i+3), dx=x-a[0], dz=z-a[1];
          const u=dx*alongX+dz*alongZ, d=dz*alongX-dx*alongZ;
          assert.ok(!(u>.25 && u<len-.25 && Math.abs(d)<.65 && y<8.72),
            'generic facade relief protrudes below the shop lintel');
        }
        for(const off of [1,2]) before.setX(changed[0]+off,before.getX(changed[0]));
        const snapshot=before.array.slice(), failed=new Group();
        adapter.prepare(id,original,matrix,failed);
        adapter.mount(failed);
        assert.deepEqual(before.array,snapshot, 'partial face registration mutated the existing wall');
        assert.equal(failed.children.length, 0);
        original.dispose();
        mesh.material.dispose();
        checked++;
      },
      onReady:adapter.mount, onUnload:adapter.unload, onTileVisible:(id,visible)=>visibility.push([id,visible]),
    });
    try {
      for(let i=0; i<6000; i++) {
        streamer.update(136,266,40);
        if(streamer.settled()) break;
        await new Promise(resolve=>setTimeout(resolve,2));
      }
      assert.ok(adapter.footObstacles(menu).length>0);
      assert.equal(checked,1);
      assert.equal(streamer.stats().ready,1);
      adapter.setNight(0);
    } finally {streamer.dispose();}
    assert.equal(adapter.footObstacles(menu).length,0,'retired shop left ghost obstacles');
    adapter.setNight(.2);
    assert.deepEqual(events,[.6,0,'unload']);
    assert.deepEqual(visibility,[[tile.id,true],[tile.id,false]]);
  });
}

test('sidewalk and solid building footprint agree at the corrected and prior addresses',()=>{
  const world = buildWorld([collider]);
  for (const [record, edge] of [[building,1],[formerAnchor,2]]) {
    for(const t of [.10,.5,.90]) {
      const ray = wallRay(record,edge,t,0);
      for(const [fromWall, blocked] of [[-1,true],[.6,false],[2,false]]) {
        const pt=ray.ray.origin.clone().addScaledVector(ray.ray.direction,.4-fromWall);
        const y=meshGroundHeight(world,pt.x,pt.z);
        assert.ok(Number.isFinite(y));
        assert.equal(circleBlockedBand(world,pt.x,pt.z,.22,y+.55,y+1.7),blocked);
      }
    }
  }
});

test('rebuilding the registry puts the single restaurant at its photographed portal', async () => {
  const {buildStorefronts} = await import('../../pipeline/lib/storefronts.ts');
  const streets = json('roads.json').edges;
  // Only the one real DataSF business is regenerated. The source registry ID
  // is hashed by the normal pipeline and never appears in the shipped tile.
  const business = {uniqueid:'1191648-06-181-1088982',self_reported_naics_code:'72251',
    location:{coordinates:[-122.3924355,37.79325]}};
  const ground = {heightAt:()=>3};
  const base = buildStorefronts([business],[formerAnchor],streets,ground).storefronts;
  assert.equal(base.length,1);
  assert.equal(base[0].buildingId, formerAnchor.id, 'isolated tile must not point to a missing parcel');
  const built = buildStorefronts([business],collider.buildings,streets,ground).storefronts;
  const shipped = json('storefronts.json').storefronts.filter(s=>s.id===anglerRegistration);
  assert.deepEqual(built,shipped);
  assert.equal(shipped.length,1);
  assert.deepEqual(shipped[0],{id:anglerRegistration,x:136.56,z:266.3,y:3.27,heading:.7993,
    naics:'72251',category:'restaurant',buildingId:building.id});
  assert.ok(Math.hypot(shipped[0].x-116.07,shipped[0].z-242.09)>31);
});

// Independent check in the camera survey frame: station from the north, depth toward the street.
function surveyedPoint(s,d) {
  const [end,start]=building.footprint.slice(1,3);
  const len=Math.hypot(end[0]-start[0],end[1]-start[1]), ax=(end[0]-start[0])/len, az=(end[1]-start[1])/len;
  return {x:start[0]+s*ax+d*az, z:start[1]+s*az-d*ax};
}

test('the walker meets the menu and projecting drum and can walk past them on the promenade',()=>{
  const world=buildWorld([collider]);
  const walk=(s,d,stationStep,depthStep,ticks)=>{
    const p=surveyedPoint(s,d), q=surveyedPoint(s+stationStep,d+depthStep);
    let f=makeFoot(p.x,meshGroundHeight(world,p.x,p.z),p.z,Math.atan2(q.x-p.x,p.z-q.z));
    for(let i=0; i<ticks; i++) f=stepFoot(world,f,{...NEUTRAL_INPUT,throttle:1},[],harborDiningFootObstacles(f));
    return f;
  };
  const menu=walk(8.9733,2.30,0,-1,180), menuFace=surveyedPoint(8.9733,.832);
  assert.ok(Math.abs(Math.hypot(menu.x-menuFace.x,menu.z-menuFace.z)-FOOT.radius)<.016);
  const firstEnd=9.2203, repro=surveyedPoint(9.27727,.86023);
  assert.ok(harborDiningFootObstacles(repro).some(c=>Math.hypot(c.x-repro.x,c.z-repro.z)<c.r+.09),'C2 grazing repro is now solid');
  const beyond=surveyedPoint(firstEnd+.45,.90);
  assert.ok(harborDiningFootObstacles(beyond).every(c=>Math.hypot(c.x-beyond.x,c.z-beyond.z)>=c.r+FOOT.radius));
  const wing=walk(6.6333-.71-.21,2.2,0,-1,180), originalWall=surveyedPoint(6.6333-.71-.21,0);
  assert.ok(Math.hypot(wing.x-originalWall.x,wing.z-originalWall.z)>.70,'projecting door leaf missed');
  const clear=walk(1,1.7,1,0,180), start=surveyedPoint(1,1.7);
  assert.ok(Math.hypot(clear.x-start.x,clear.z-start.z)>4.2 && clear.grounded);
  assert.equal(harborDiningFootObstacles({...repro,y:8}).length,0,'above the fixtures');
  assert.equal(harborDiningFootObstacles({x:116.07,z:242.09}).length,0);
});
