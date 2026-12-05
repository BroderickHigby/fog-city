import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DoubleSide,Group,Mesh,MeshBasicMaterial,Raycaster,Vector3} from 'three';
import {TileStreamer} from '../../src/render/tile-streamer.ts';
import {createTileLoader} from '../../src/render/gltf-loader.ts';
import {createNightMaterials} from '../../src/render/props.ts';
import {createSharedMaterials} from '../../src/render/materials.ts';
import {buildWorld, circleBlockedBand, surfaceHeight} from '../../src/sim/world.ts';
import {decodeColliderPack} from '../../src/sim/pack.ts';
import {HARBOR_OFFICE as office, fitHarborOfficeCollider, officePlant, officeRoofBands, officeSkinHeight} from './harbor-office-site.mjs';
import {createHarborOfficeTile, fitHarborOffice} from './harbor-office-tile.mjs';
import {createAnglerTile} from './harbor-dining-tile.mjs';

const read=name=>readFileSync(new URL('../../public/tiles/sf/'+name,import.meta.url));
const tile=JSON.parse(read('manifest.json')).tiles.find(t=>t.id===office.tile);
const collider=JSON.parse(read('t0_0.collider.json')), bytes=read('t0_0.glb');
const dx=office.north[0]-office.south[0],dz=office.north[1]-office.south[1],len=Math.hypot(dx,dz);
const along=new Vector3(dx/len,0,dz/len), inward=new Vector3(dz/len,0,-dx/len);
function position(station,depth,y) {
  return new Vector3(office.south[0],y,office.south[1]).addScaledVector(along,station).addScaledVector(inward,depth);
}
const cast=(mesh,origin,dir,far)=>new Raycaster(origin,dir,0,far).intersectObject(mesh)[0];
const part= (tracker) => {
  const group=new Group();
  group.userData.setNight=n=>tracker.push(n);
  group.userData.dispose=()=>tracker.push('unload');
  return group;
};
for(const native of [true,false]) {
  test((native?'packed municipality GLB':'procedural fallback')+' keeps the approved restaurant, trims the single office, and remounts on demand', async()=>{
    const root=new Group(), shopEvents=[], officeEvents=[];
    const shop=createAnglerTile(()=>part(shopEvents)), upper=createHarborOfficeTile(()=>part(officeEvents));
    upper.setNight(.7);
    let rounds=0;
    const streamer=new TileStreamer({
      parent:root, materials:createSharedMaterials(), night:createNightMaterials(),
      manifest:{world:'sf',tiles:[native ? tile : {...tile,glb:null}]}, base:'/', ground:()=>3,
      roads:null,colliders:new Map([[tile.id,collider]]),radius:100,glbRetryMs:0,
      loadGltf:()=>createTileLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),''),
      prepareBuildingGeometry(id,geo,matrix,group,records) {
        assert.equal(fitHarborOffice(id,geo,matrix),false,'unguarded hit on the complete uncut street wall');
        shop.prepare(id,geo,matrix,group);
        const before=geo.clone(), recordsBefore=new Map(records);
        before.userData=structuredClone(geo.userData);
        assert.equal(fitHarborOffice('t0_1',geo,matrix),false);
        upper.prepare(id,geo,matrix,group,records);
        assert.equal(records.get(office.id).footprint.length,0,'unsurveyed generated equipment survives');
        const mat=new MeshBasicMaterial({side:DoubleSide});
        const mesh=new Mesh(geo,mat); mesh.matrixAutoUpdate=false;mesh.matrix.copy(matrix);mesh.updateMatrixWorld(true);
        const control=mesh.clone();control.geometry=before;
        for(const [key,start,count] of before.userData.fcBuildings) {
          if(key===office.id)continue;
          assert.equal(records.get(key),recordsBefore.get(key));
          const [,next,size]=geo.userData.fcBuildings.find(r=>r[0]===key);
          assert.equal(count,size);
          assert.deepEqual(geo.index.array.slice(next,next+count),before.index.array.slice(start,start+count));
        }
        for(const station of [.22,3.1,6.4,9.43,12.08]) {
          for(const y of [4.3,7.82,8.72,8.74,11,18,20.3,24]) {
            const origin=position(station,-.4,y), prior=cast(control,origin,inward,.48);
            assert.equal(Boolean(prior),y>office.lintel);
            assert.equal(cast(mesh,origin,inward,.48),undefined,'native wall behind the authored double-height frontage');
          }
          for(const depth of [5.5,11.5,20,32,36.5,38.3]) {
            const roof=cast(mesh,position(station,depth,30),new Vector3(0,-1,0),13);
            assert.ok(roof && Math.abs(roof.point.y-office.membrane)<.005,'incorrect office roof at '+station+'/'+depth);
          }
          for(const depth of [.04,.8,2.24,3.78]) assert.equal(cast(mesh,position(station,depth,26),new Vector3(0,-1,0),7),undefined,'native podium intersects the curved street roof');
        }
        for(const id of ['201006.0005385','201006.0005323']) {
          const neighbor=collider.buildings.find(b=>b.id===id);
          const center=neighbor.footprint.reduce((p,[x,z])=>p.add(new Vector3(x,0,z)),new Vector3()).divideScalar(neighbor.footprint.length);
          center.y=neighbor.topY+12;
          assert.deepEqual(cast(mesh,center,new Vector3(0,-1,0),20)?.point,cast(control,center,new Vector3(0,-1,0),20)?.point);
        }
        before.dispose();mat.dispose();rounds++;
      },
      onReady(group){shop.mount(group);upper.mount(group);},
      onUnload(group){shop.unload(group);upper.unload(group);},
    });
    try {
      for(let i=0;i<6000;i++){
        streamer.update(136,266,40);if(streamer.settled())break;
        await new Promise(resolve=>setTimeout(resolve,2));
      }
      assert.equal(rounds,1);
      assert.equal(streamer.stats().ready,1);
      upper.setNight(.12);
      const menu=position(len-8.9733,-.84,3.27);
      assert.ok(shop.footObstacles(menu).length>0);
    } finally {streamer.dispose();}
    upper.setNight(.8);
    assert.deepEqual(officeEvents,[.7,.12,'unload']);
    assert.deepEqual(shopEvents,[0,'unload']);
  });
}

test('the released physics pack retains the restaurant footprint and has no invisible roof above the short office',()=>{
  const packed=decodeColliderPack(read('world.colliders.bin')).tiles.find(t=>t.tileId===tile.id);
  const changed=fitHarborOfficeCollider(packed),world=buildWorld([changed]);
  assert.notEqual(changed,packed);
  assert.equal(changed.buildings.find(b=>b.id===office.id).footprint,packed.buildings.find(b=>b.id===office.id).footprint);
  for(const b of packed.buildings) if(b.id!==office.id) assert.equal(changed.buildings.find(c=>c.id===b.id),b);
  for(const d of [.09,1.29,1.58,1.94,2.42,2.69,3.2,3.7,5.8,17,33.5,37.8]){
    const p=position(2.40,d,26);
    const band=officeRoofBands.find(([lo,hi])=>d>=lo&&d<hi);
    const skin=officeSkinHeight(d,band),height=surfaceHeight(world,p.x,p.z,32);
    assert.ok(height <= skin+.01 && height >=skin-.19,`physics roof at ${d} was ${height}, expected ${skin}`);
    assert.equal(circleBlockedBand(world,p.x,p.z,.001,skin+.03,26),false);
    assert.equal(circleBlockedBand(world,p.x,p.z,.1,4,5),true);
  }
  for (const [n0,n1,d0,d1,top] of officePlant) {
    const p=position(len-(n0+n1)/2,(d0+d1)/2,0);
    assert.equal(surfaceHeight(world,p.x,p.z,32),top);
    assert.ok(circleBlockedBand(world,p.x,p.z,.10,office.membrane+.1,top-.1));
    assert.equal(circleBlockedBand(world,p.x,p.z,.10,top+.01,35),false);
  }
  const clear=position(6.44,-1.6,0);
  assert.equal(circleBlockedBand(world,clear.x,clear.z,.35,3.9,5),false);
});
