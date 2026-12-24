import * as T from 'three';
import { buildingRecordMap } from '../city/building-records.mjs';
import { northPoint } from './north-point.mjs';
import { frontages } from './sites.mjs';
import { buildFrontage } from './model.js';
import { sites as mallorcaSites } from '../mallorca-frontages/sites.mjs';
import { buildMallorcaHouse } from '../mallorca-frontages/model.js';
import { addResidentialLighting, addScanStucco, residentialKit } from '../marina-houses/window-light.js';
import { runSteps } from '../air-perf/steps.mjs';

const blocks = [
  {name:'North Point Street',sites:northPoint,build:buildMallorcaHouse,x:-3730,z:-924},
  {name:'Scott street block from Prado', sites:frontages, build:buildFrontage, x:-4282, z:-1000},
  {name:'Mallorca Way and Alhambra Street', sites:mallorcaSites, build:buildMallorcaHouse, x:-3902, z:-783},
];

export function* pradoFrontagesSteps(scene,world,{quality='high'}={}) {
  const records=buildingRecordMap(world.tiles, blocks.flatMap(block => block.sites.map(s => s.id)));
  const materials={
    matte:new T.MeshStandardMaterial({vertexColors:true,roughness:.87,envMapIntensity:.42}),
    glass:new T.MeshStandardMaterial({vertexColors:true,roughness:.27,metalness:.12,envMapIntensity:.92,emissive:'#657785',emissiveIntensity:.12}),
    metal:new T.MeshStandardMaterial({vertexColors:true,roughness:.57,metalness:.40}),
  };
  const setWeather = addResidentialLighting(materials.glass);
  // Scott, North Point (1764 among them) and Mallorca share the scanned plaster grain of the boulevard houses.
  addScanStucco(materials.matte);
  const neighborhoods=[];
  const replacedIds=[];
  let triangles=0,draws=0;
  for(const block of blocks){
    const shellKit=residentialKit(materials),detailKit=residentialKit(materials);
    const ids=[];
    for(const site of block.sites){
      const building=records.get(site.id);
      if(building&&block.build(shellKit,detailKit,building,site))ids.push(site.id);
      yield;
    }
    if(!ids.length)continue;
    replacedIds.push(...ids);
    const shell=new T.Group(),detail=new T.Group();
    shell.name=block.name;detail.name=block.name+' elevations';
    triangles+=yield* shellKit.buildSteps(shell,shell.name,{shadows:quality!=='low'});
    triangles+=yield* detailKit.buildSteps(detail,detail.name,{shadows:false});
    draws+=shell.children.length+detail.children.length;
    neighborhoods.push({shell,detail,x:block.x,z:block.z,buildings:ids.length,name:block.name});
  }
  // (all at once, when every block is complete)
  for(const {shell,detail} of neighborhoods)scene.add(shell,detail);
  function update(viewer){
    for(const {x,z,shell,detail} of neighborhoods){
      const distance=Math.hypot(viewer.x-x,viewer.z-z);
      shell.visible=distance<3200;detail.visible=distance<(quality==='low'?310:440);
    }
  }
  function dispose(){
    for(const {shell,detail} of neighborhoods)for(const group of [shell,detail]){
      group.traverse(m=>m.geometry?.dispose());group.removeFromParent();
    }
    for(const m of Object.values(materials))m.dispose();
  }
  return {replacedIds,update,dispose,setWeather,info:()=>({
    buildings:replacedIds.length,triangles,draws,visible:neighborhoods.some(b=>b.detail.visible),
    neighborhoods:neighborhoods.map(b=>({name:b.name,buildings:b.buildings,visible:b.detail.visible})),
  })};
}
/** createPradoFrontages, all its steps at once. */
export function createPradoFrontages(...args) { return runSteps(pradoFrontagesSteps(...args)); }
