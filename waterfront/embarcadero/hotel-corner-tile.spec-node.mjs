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
import { createHotelCornerTile, cutHotelCorner } from './hotel-corner-tile.mjs';

const parcel = '201006.0001079';
const tileFile = name => new URL('../../public/tiles/sf/' + name, import.meta.url);
const collider = JSON.parse(readFileSync(tileFile('t0_0.collider.json')));
const hotel = collider.buildings.find(b => b.id === parcel);
const tile = JSON.parse(readFileSync(tileFile('manifest.json'))).tiles.find(t => t.id === 't0_0');
const bytes = readFileSync(tileFile('t0_0.glb'));

function characterVertices(geometry, matrix, records) {
  const character = characterizeBuildings(geometry, matrix, records).find(x => x.id === parcel);
  const builder = new MeshBuilder();
  addBuildingCharacter(builder, character);
  return builder.build();
}

for (const format of ['compressed GLB', 'collider fallback']) {
  test(format+' opens six turret faces and clips only their corner of the roof', async () => {
    const root = new Group(), light = [], visibility = [];
    let changes = 0, retires = 0;
    const adapter = createHotelCornerTile(() => {
      const group = new Group();
      group.userData.setNight = n => light.push(n);
      group.userData.dispose = () => retires++;
      return group;
    });
    adapter.setNight(.7);
    const streamer = new TileStreamer({
      parent:root, materials:createSharedMaterials(), night:createNightMaterials(),
      manifest:{world:'sf',tiles:[format === 'compressed GLB' ? tile : {...tile,glb:null}]},
      base:'/',ground:()=>3,roads:null,colliders:new Map([[tile.id,collider]]),radius:100,glbRetryMs:0,
      loadGltf:()=>createTileLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),''),
      prepareBuildingGeometry(id, geo, matrix, group, records) {
        const index=geo.getIndex(), original=geo.clone(), before=index.array.slice();
        const ranges=geo.userData.fcBuildings;
        const [,first,count]=ranges.find(([id])=>id===parcel);
        assert.equal(cutHotelCorner('t0_1',geo,matrix),false);
        assert.deepEqual(index.array,before);
        adapter.prepare(id,geo,matrix,group);
        const after=index.array, changed=[];
        for (let i=0;i<after.length;i+=3) {
          if (before[i]===after[i] && before[i+1]===after[i+1] && before[i+2]===after[i+2]) continue;
          assert.ok(i>=first && i<first+count,'neighbor or older tower changed');
          changed.push(i);
        }
        assert.equal(changed.length,18,'12 wall triangles and six roof triangles only');
        const mesh = new Mesh(geo,new MeshBasicMaterial({side:DoubleSide}));
        mesh.matrixAutoUpdate=false;mesh.matrix.copy(matrix);mesh.updateMatrixWorld(true);
        const control=mesh.clone();control.geometry=original;
        const roof = (m,x,z)=>new Raycaster(new Vector3(x,38,z),new Vector3(0,-1,0),0,20)
          .intersectObject(m,false)[0]?.point.y;
        for (const [x,z] of [[68.8,203],[70.4,203],[72.1,202.5],[70.0,200],[69.8,205.9]]) {
          assert.ok(Math.abs(roof(control,x,z)-hotel.topY)<.05);
          assert.equal(roof(mesh,x,z),undefined,'roof pokes through the glazed turret at '+[x,z]);
        }
        for (const [x,z] of [[64.8,203],[64,195],[63,206],[39.34,199.44]]) {
          assert.ok(roof(control,x,z)>23);
          assert.equal(roof(mesh,x,z),roof(control,x,z));
        }
        for (const side of [8,9,10,11,12,13,14,15,16,17]) {
          const a=hotel.footprint[side], b=hotel.footprint[(side+1)%hotel.footprint.length];
          const normal=new Vector3(a[1]-b[1],0,b[0]-a[0]).normalize();
          const midpoint=new Vector3((a[0]+b[0])/2,8,(a[1]+b[1])/2);
          const ray=new Raycaster(midpoint.addScaledVector(normal,.40),normal.negate(),.03,.8);
          assert.ok(ray.intersectObject(control,false).length,'baseline face '+side);
          const expected=side<10 || side>15;
          assert.equal(ray.intersectObject(mesh,false).length>0,expected,'survey face '+side);
        }
        // Existing generic decor including rooftop HVAC must remain identically placed.
        const detailBefore = characterVertices(original,matrix,records);
        const detailAfter = characterVertices(geo,matrix,records);
        assert.deepEqual(detailAfter.positions,detailBefore.positions);
        assert.deepEqual(detailAfter.indices,detailBefore.indices);
        const faces=changed.filter(at=>original.getAttribute('_facade').getW(before[at])<.5);
        assert.equal(faces.length,12);
        const broken=original.getIndex();
        broken.setX(faces[0]+1,broken.getX(faces[0])); broken.setX(faces[0]+2,broken.getX(faces[0]));
        const snapshot=broken.array.slice(), absent = new Group();
        adapter.prepare(id,original,matrix,absent); adapter.mount(absent);
        assert.deepEqual(broken.array,snapshot,'partial registration retains the native shell');
        assert.equal(absent.children.length,0);
        mesh.material.dispose();original.dispose();changes++;
      },
      onReady:adapter.mount,onUnload:adapter.unload,onTileVisible:(id,visible)=>visibility.push([id,visible]),
    });
    try {
      for(let i=0;i<6000;i++){
        streamer.update(72,202,40); if(streamer.settled())break;
        await new Promise(resolve=>setTimeout(resolve,2));
      }
      assert.equal(changes,1);assert.equal(streamer.stats().ready,1);
      adapter.setNight(0);
    } finally {streamer.dispose();}
    assert.equal(retires,1);adapter.setNight(1);
    assert.deepEqual(light,[.7,0]);assert.deepEqual(visibility,[[tile.id,true],[tile.id,false]]);
  });
}

test('municipal collision supports public passage around all six corner facets',()=>{
  const world=buildWorld([collider]);
  for(let i=10;i<=15;i++){
    const a=hotel.footprint[i],b=hotel.footprint[i+1],cx=(a[0]+b[0])/2,cz=(a[1]+b[1])/2;
    const vx=a[1]-b[1],vz=b[0]-a[0],r=Math.hypot(vx,vz);
    for(const [offset,blocked] of [[-1,true],[.5,false],[1.2,false],[4,false]]){
      const x=cx+offset*vx/r,z=cz+offset*vz/r,y=meshGroundHeight(world,x,z);
      assert.ok(Number.isFinite(y));assert.equal(circleBlockedBand(world,x,z,.22,y+.55,y+1.70),blocked,'edge '+i);
    }
  }
});
