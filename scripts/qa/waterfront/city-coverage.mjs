import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {prepareWorld} from '../../../waterfront/world.mjs';
import {neighborhoodStart,isDispatchStreet} from '../../../waterfront/city-dispatch.mjs';
import {spawnCab} from '../../../waterfront/journey.mjs';
import {groundWater,pointInPolygon} from '../../../src/sim/world.ts';
import {boxBlocked} from '../../../src/sim/collide.ts';
import starts from '../../../waterfront/businesses/district-starts.json' with {type:'json'};
import sites from '../../../waterfront/businesses/sites.json' with {type:'json'};

const root=new URL('../../../public/tiles/sf/',import.meta.url);
const read=f=>fs.readFile(new URL(f,root));
const json=async f=>JSON.parse(await read(f));
const [manifest,districts,pack,roads,boundary,fronts,names]=await Promise.all([
  json('manifest.json'),json('districts.json'),read('world.colliders.bin'),json('roads.json'),json('boundary.json'),json('storefronts.json'),json('storefront-names.json')
]);
const {world}=prepareWorld(pack,roads,boundary);
const tiles=new Map(manifest.tiles.map(t=>[t.id,t]));
const buildings=new Map(), failures=[];
for(const tile of manifest.tiles){
  try {
    const record=await json(tile.collider);
    assert(record.ground && record.tileId===tile.id);
    for(const b of record.buildings)buildings.set(b.id,b);
    if(tile.glb) {
      const glb=await read(tile.glb);
      assert(glb.toString('ascii',0,4)==='glTF' && glb.readUInt32LE(8)===glb.length);
    }
  }catch(error){failures.push([tile.id,error.message]);}
}
const startsById=new Map(starts.map(s=>[s.id,s]));
const districtResults=[];
for(const d of districts.districts){
  const start=startsById.get(d.id);assert(start,'No start for '+d.name);
  const route=neighborhoodStart(roads,'district-'+d.id);
  const edge=roads.edges.find(e=>e.id===start.edge);
  assert(edge && isDispatchStreet(edge) && route);
  const car=spawnCab(world,route.route,route.s);
  assert(d.polygons.some(([outer,...holes])=>pointInPolygon(car.x,car.z,outer)&&!holes.some(h=>pointInPolygon(car.x,car.z,h))),d.name+' outside district');
  assert(!groundWater(world,car.x,car.z) && !boxBlocked(world,{...car,hw:1.05,hl:2.3},car.y+.18,[],car.y+1.8),d.name+' obstructed');
  const id='t'+Math.floor(car.x/500)+'_'+Math.floor(car.z/500);assert(tiles.get(id)?.glb,d.name+' missing scene');
  districtResults.push({name:d.name,id:d.id,street:edge.name,x:car.x,z:car.z,tile:id});
}
for(const site of sites){
  assert(buildings.has(site.building) && roads.edges.some(e=>e.id===site.streetEdge),site.name);
  if(site.shop)assert(fronts.storefronts.some(s=>s.id===site.shop && s.buildingId===site.building),site.name+' wrong storefront');
}
const result={tiles:tiles.size,buildings:buildings.size,storefronts:fronts.storefronts.length,named:Object.keys(names.names).length,
  businesses:sites.map(s=>s.name),districts:districtResults,failures};
if(process.argv[2])await fs.writeFile(process.argv[2],JSON.stringify(result,null,2));
console.log(districtResults.length+' districts, '+tiles.size+' tiles, '+result.storefronts+' storefronts, '+failures.length+' invalid files');
assert.equal(failures.length,0,JSON.stringify(failures));
