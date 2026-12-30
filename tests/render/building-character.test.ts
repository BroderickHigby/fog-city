import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { describe,expect,it } from "vitest";
import { BuildingDetailLayer,BUILDING_DETAIL_COUNT,BUILDING_DETAIL_TRIANGLES,RELIEF_WALLS,addBuildingCharacter,characterizeBuildings,characterizeSteps,type BuildingCharacter } from "../../src/render/building-character.ts";
import { parcelFinish, type FacadeFamily } from "../../src/render/facade-finish.ts";
import { createTileLoader } from "../../src/render/gltf-loader.ts";
import { geometryFromMeshData } from "../../src/render/props.ts";
import { MeshBuilder,addBuilding } from "../../src/render/tile-geometry.ts";
import type { BuildingCollider,TileCollider } from "../../src/sim/world.ts";
import { ROOT } from "../helpers.ts";

function sample(id="building-1",x=0,z=0):{building:BuildingCollider;geo:THREE.BufferGeometry;character:BuildingCharacter}{
  const building={id,footprint:[[x,z],[x+18,z],[x+18,z+12],[x,z+12]] as Array<[number,number]>,baseY:8,topY:36};
  const mb=new MeshBuilder({uv:true,facade:true});addBuilding(mb,building,{detail:false});
  const geo=geometryFromMeshData(mb.build()),character=characterizeBuildings(geo,new THREE.Matrix4(),new Map([[id,building]]))[0]!;
  return{building,geo,character};
}
function finish(layer:BuildingDetailLayer,x=10,z=10):void{for(let i=0;i<100&&!layer.settled();i++)layer.update(x,z,100);expect(layer.settled()).toBe(true);}

describe("building character and relief",()=>{
  it("records how far a hill rises above the base at each wall vertex, and only when asked",()=>{
    const {building,geo}=sample();expect(geo.getAttribute("_ground")).toBeUndefined();
    // Climbs 0.2 m a meter to the east from the building's base at 8 m.
    characterizeBuildings(geo,new THREE.Matrix4(),new Map([[building.id,building]]),x=>8+x*.2);
    const rise=geo.getAttribute("_ground"),pos=geo.getAttribute("position"),facade=geo.getAttribute("_facade");
    expect(rise.count).toBe(pos.count);let walls=0;
    for(let i=0;i<pos.count;i++){
      if(facade.getW(i)>=.5){expect(rise.getX(i)).toBe(0);continue;}
      walls++;expect(rise.getX(i)*25.5).toBeCloseTo(pos.getX(i)*.2,1);
    }
    expect(walls).toBeGreaterThan(0);
    // Ground below the base never lowers a window.
    characterizeBuildings(geo,new THREE.Matrix4(),new Map([[building.id,building]]),()=>0);
    expect(Math.max(...(geo.getAttribute("_ground").array as Uint8Array))).toBe(0);
    geo.dispose();
  });
  it("keeps the walls that get relief, the longest first, and no others",()=>{
    // A sawtooth front: 14 walls, all of different lengths but two.
    const footprint:Array<[number,number]>=[[0,0],[40,0],[40,9],[36,9],[36,14],[30,14],[30,21],[22,21],[22,30],[12,30],[12,33],[5,33],[5,31],[0,31]];
    const building={id:"saw",footprint,baseY:3,topY:21},mb=new MeshBuilder({uv:true,facade:true});addBuilding(mb,building,{detail:false});
    const geo=geometryFromMeshData(mb.build()),character=characterizeBuildings(geo,new THREE.Matrix4(),new Map([["saw",building]]))[0]!;
    const length=(a:readonly number[],b:readonly number[]):number=>Math.hypot(b[0]!-a[0]!,b[1]!-a[1]!);
    const all=footprint.map((p,i)=>length(p,footprint[(i+1)%footprint.length]!)).sort((a,b)=>b-a);
    expect(character.walls.map(w=>length([w.ax,w.az],[w.bx,w.bz]))).toEqual(all.slice(0,RELIEF_WALLS).map(n=>expect.closeTo(n,3)));
    const relief=(b:BuildingCharacter):Float32Array=>{const out=new MeshBuilder();addBuildingCharacter(out,b);return out.build().positions as Float32Array;};
    const shown=relief(character);expect(shown.length).toBeGreaterThan(0);
    expect(relief({...character,walls:[...character.walls,{...character.walls[5]!,bx:character.walls[5]!.ax+1,bz:character.walls[5]!.az}]})).toEqual(shown);
    geo.dispose();
  });
  it("gives the same result a few buildings at a time as in one go",()=>{
    const mb=new MeshBuilder({uv:true,facade:true}),colliders=new Map<string,BuildingCollider>();
    for(let i=0;i<60;i++){
      const b={id:`b${i}`,footprint:[[i*20,0],[i*20+18,0],[i*20+18,12],[i*20,12]] as Array<[number,number]>,baseY:8,topY:20+i};
      colliders.set(b.id,b);addBuilding(mb,b,{detail:false});
    }
    const data=mb.build(),once=geometryFromMeshData(data),stepped=geometryFromMeshData(data),ground=(x:number):number=>8+x*.01;
    const all=characterizeBuildings(once,new THREE.Matrix4(),colliders,ground),steps=characterizeSteps(stepped,new THREE.Matrix4(),colliders,ground);
    let n=0,step=steps.next();
    while(!step.done){n++;expect(stepped.getAttribute("_building")).toBeUndefined();step=steps.next();}
    expect(n).toBeGreaterThan(1);expect(step.value).toEqual(all);
    for(const name of ["_building","_frontage","_ground"])expect(stepped.getAttribute(name).array).toEqual(once.getAttribute(name).array);
    once.dispose();stepped.dispose();
  });
  it("assigns stable identity and base/height per building without altering source geometry or collider",()=>{
    const {building,geo,character}=sample(),before=JSON.stringify(building),pos=geo.getAttribute("position").array.slice(),index=geo.getIndex()!.array.slice();
    const again=characterizeBuildings(geo,new THREE.Matrix4(),new Map([[building.id,building]]))[0]!;
    expect(again).toEqual(character);expect(geo.getAttribute("_building").getY(0)).toBeCloseTo(8,5);expect(geo.getAttribute("_building").getZ(0)).toBeCloseTo(28,5);
    expect(geo.getAttribute("position").array).toEqual(pos);expect(geo.getIndex()!.array).toEqual(index);expect(JSON.stringify(building)).toBe(before);
    expect(character.walls).toHaveLength(4);expect(character.walls.every(w=>Math.abs(w.baseY-building.baseY)<.01)).toBe(true);
    expect(sample("building-2").character.seed).not.toBe(character.seed);
    geo.dispose();
  });

  it("carries stable property paint and sash through tile reloads without overwriting the surveyed colors",()=>{
    const {building,geo}=sample();
    const original=geo.getAttribute("color").array.slice();
    const first=geo.getAttribute("_frontage");
    expect(first.array).toBeInstanceOf(Uint8Array);
    expect(first.normalized).toBe(true);
    const encoded=first.array.slice();
    characterizeBuildings(geo,new THREE.Matrix4(),new Map([[building.id,building]]));
    expect(geo.getAttribute("_frontage").array).toEqual(encoded);
    expect(geo.getAttribute("color").array).toEqual(original);
    for(const family of [0,1,2,3,4] as FacadeFamily[]){
      const colors=new Set<string>(), styles=new Set<number>();
      for(let i=0;i<100;i++){
        const finish=parcelFinish("parcel-"+i,family,[.4,.36,.32]);
        colors.add(finish.wall.join(","));styles.add(finish.sash);
        expect(finish.sash).toBeGreaterThanOrEqual(0);expect(finish.sash).toBeLessThan(256);
      }
      expect(colors.size).toBeGreaterThanOrEqual(5);
      expect(styles.size).toBeGreaterThanOrEqual(4);
    }
    geo.dispose();
  });

  it("paints a lavender or blue-gray house in a warm color or a clear pastel, never lavender",()=>{
    let warm=0;
    for(let i=0;i<400;i++){
      const [r,g,b]=parcelFinish("house-"+i,3,[.34,.36,.5]).wall as [number,number,number];
      expect(b<=g||b<=r,`house-${i}`).toBe(true);
      if(b<r)warm++;
    }
    expect(warm).toBeGreaterThan(360);
  });

  it("reads world metres and authored baseY through the actual quantized committed SF GLB transform",async()=>{
    const tile=JSON.parse(readFileSync(join(ROOT,"public/tiles/sf/t0_0.collider.json"),"utf8")) as TileCollider;
    const bytes=readFileSync(join(ROOT,"public/tiles/sf/t0_0.glb"));
    const gltf=await createTileLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),"");gltf.scene.updateMatrixWorld(true);
    const mesh=gltf.scene.getObjectByName("buildings") as THREE.Mesh;
    mesh.geometry.userData.fcBuildings=mesh.userData.buildings;
    const characters=characterizeBuildings(mesh.geometry,mesh.matrixWorld,new Map(tile.buildings.map(b=>[b.id,b])));
    expect(characters.length).toBeGreaterThan(15);
    for(const b of characters){
      const collider=tile.buildings.find(c=>c.id===b.id)!;
      expect(Math.abs(b.baseY-collider.baseY),b.id).toBeLessThan(.2);
      expect(b.height,b.id).toBeGreaterThan(.5);expect(b.height,b.id).toBeLessThan(200);
      expect(b.walls.every(w=>w.ax>-60&&w.ax<560&&w.az>-60&&w.az<560)).toBe(true);
    }
    const attr=mesh.geometry.getAttribute("_building");expect(Array.from(attr.array).every(Number.isFinite)).toBe(true);
    gltf.scene.traverse(o=>{if((o as THREE.Mesh).isMesh)(o as THREE.Mesh).geometry.dispose();});
  });

  it("keeps different architectural families physical, stable and safely above navigation",()=>{
    const {character}=sample();const signatures=new Set<string>();
    for(const family of[0,1,2,3,4] as const){
      const mb=new MeshBuilder();addBuildingCharacter(mb,{...character,family});const geometry=mb.build();
      expect(geometry.indices.length).toBeGreaterThan(100);expect(geometry.indices.length/3).toBeLessThanOrEqual(4800);
      expect(Array.from(geometry.positions).every(Number.isFinite)).toBe(true);
      for(let i=1;i<geometry.positions.length;i+=3)expect(geometry.positions[i]).toBeGreaterThanOrEqual(character.baseY+3-.001);
      const second=new MeshBuilder();addBuildingCharacter(second,{...character,family});expect(second.build()).toEqual(geometry);
      signatures.add(`${geometry.indices.length}:${Array.from(geometry.positions.slice(0,24)).join(",")}`);
    }
    expect(signatures.size).toBeGreaterThanOrEqual(4);
  });

  it("adds deep street-facing fixtures without changing the source footprint or filling the central roof",()=>{
    const {character}=sample("walk-up"),mb=new MeshBuilder();
    addBuildingCharacter(mb,{...character,family:3,seed:.71});
    const mesh=mb.build();
    expect(mesh.indices.length/3).toBeLessThanOrEqual(4800);
    let projecting=false,roofVertices=0;
    const cx=(character.minX+character.maxX)/2,cz=(character.minZ+character.maxZ)/2;
    for(let i=0;i<mesh.positions.length;i+=3){
      const x=mesh.positions[i]!,y=mesh.positions[i+1]!,z=mesh.positions[i+2]!;
      if(x<character.minX-.65||x>character.maxX+.65||z<character.minZ-.65||z>character.maxZ+.65)projecting=true;
      if(y>character.baseY+character.height+.1){
        roofVertices++;
        expect(x).toBeGreaterThan(character.minX);expect(x).toBeLessThan(character.maxX);
        expect(z).toBeGreaterThan(character.minZ);expect(z).toBeLessThan(character.maxZ);
        expect(Math.abs(x-cx)>1||Math.abs(z-cz)>1).toBe(true);
      }
    }
    expect(projecting).toBe(true);expect(roofVertices).toBeGreaterThan(0);
  });

  it("bounds detail count/triangles/draw calls and drops hidden or unloaded buildings immediately",()=>{
    const parent=new THREE.Group(),layer=new BuildingDetailLayer(parent);
    const buildings=Array.from({length:70},(_,i)=>sample(`b${i}`,i%10*22,Math.floor(i/10)*18).character);
    layer.register("tile",buildings);finish(layer,45,45);
    expect(layer.stats().buildings).toBeGreaterThan(0);expect(layer.stats().buildings).toBeLessThanOrEqual(BUILDING_DETAIL_COUNT);
    expect(layer.stats().triangles).toBeLessThanOrEqual(BUILDING_DETAIL_TRIANGLES);expect(layer.stats().drawCalls).toBe(1);
    const mesh=parent.getObjectByName("building-character-details") as THREE.Mesh;let disposed=0;mesh.geometry.addEventListener("dispose",()=>disposed++);
    layer.hide(buildings.map(b=>b.id));expect(parent.children).toHaveLength(0);expect(disposed).toBe(1);finish(layer,45,45);expect(layer.stats().triangles).toBe(0);
    layer.unregister("tile");finish(layer);expect(layer.stats().registered).toBe(0);layer.dispose();expect(parent.children).toHaveLength(0);
  });

  it("keeps the details of the other buildings while one is replaced or a tile leaves",()=>{
    const parent=new THREE.Group(),layer=new BuildingDetailLayer(parent);
    const row=(name:string,z:number)=>Array.from({length:4},(_,i)=>sample(name+i,i*22,z).character);
    layer.register("here",row("a",0));layer.register("there",row("b",40));finish(layer,45,20);
    const mesh=parent.getObjectByName("building-character-details") as THREE.Mesh,before=mesh.geometry;
    const drawn=()=>{const index=mesh.geometry.getIndex()!;let n=0;for(let i=0;i<index.count;i+=3)if(index.getX(i)!==index.getX(i+1))n++;return n;};
    const all=drawn();expect(layer.stats().buildings).toBe(8);
    layer.hide(["a1"]);
    expect(parent.children).toEqual([mesh]);expect(mesh.geometry).toBe(before);expect(layer.settled()).toBe(false);
    const seven=drawn();expect(seven).toBeLessThan(all);expect(seven).toBeGreaterThan(all*.7);
    finish(layer,45,20);expect(layer.stats().buildings).toBe(7);expect(drawn()).toBe(seven);expect(mesh.geometry).not.toBe(before);
    layer.unregister("there");expect(drawn()).toBeGreaterThan(0);expect(drawn()).toBeLessThan(seven*.6);
    finish(layer,45,20);expect(layer.stats().buildings).toBe(3);
    const three=mesh.geometry;layer.hide(["far away"]);finish(layer,45,20);expect(mesh.geometry).toBe(three);
    layer.dispose();expect(parent.children).toHaveLength(0);
  });

  it("leaves distant buildings and overhead spans free of added physical detail",()=>{
    const parent=new THREE.Group(),layer=new BuildingDetailLayer(parent),b=sample("bridge",1000,1000).character;
    layer.register("far",[b]);finish(layer);expect(layer.stats().triangles).toBe(0);
    layer.register("span",[{...sample("span").character,underY:7}]);finish(layer);expect(layer.stats().triangles).toBe(0);layer.dispose();
  });

  it("keeps raised details over three metres clear of a steep uphill street",()=>{
    const {character}=sample(),mb=new MeshBuilder();
    const ground=(x:number,_z:number)=>8+x*.35;
    addBuildingCharacter(mb,character,BUILDING_DETAIL_TRIANGLES,ground);
    const mesh=mb.build();expect(mesh.indices.length).toBeGreaterThan(0);
    for(let i=0;i<mesh.positions.length;i+=3){
      const x=mesh.positions[i]!,y=mesh.positions[i+1]!,z=mesh.positions[i+2]!;
      expect(y-ground(x,z)).toBeGreaterThan(3);
    }
  });
});
