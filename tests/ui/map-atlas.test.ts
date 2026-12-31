import { describe, expect, it } from "vitest";
import { drawMap, mapCacheInfo, mapScale, releaseMapCache } from "../../src/ui/minimap.ts";
import { atlasFor, MAP_COLORS, MapAtlas, paintAtlas, routeSegments, type MapFeature } from "../../src/ui/map-atlas.ts";
import { mapCoordinates } from "../../src/ui/navigation.ts";
import { uiProjection } from "../../src/ui/projection.ts";
import { createInitialState } from "../../src/sim/step.ts";
import { buildWorld } from "../../src/sim/world.ts";
import { decodeColliderPack, houseAt, housesMade, openColliderPack, tileWithMore } from "../../src/sim/pack.ts";
import type { TileCollider } from "../../src/sim/world.ts";
import { encodeWorldColliders } from "../../pipeline/lib/world-colliders.ts";
import type { RoadGraph } from "../../src/render/types.ts";
import type { MapGeography, UiView } from "../../src/ui/types.ts";

type Matrix=[number,number,number,number,number,number];
class RecordingContext {
  matrix:Matrix=[1,0,0,1,0,0];stack:Matrix[]=[];lines:number[][]=[];moves:number[][]=[];rects:number[][]=[];rotations:number[]=[];texts:string[]=[];strokeStyle:string|CanvasGradient|CanvasPattern="";fillStyle:string|CanvasGradient|CanvasPattern="";lineWidth=1;imageDraws=0;strokes:Array<{style:unknown;width:number}>=[];
  xy(x:number,y:number):number[]{const m=this.matrix;return[m[0]*x+m[2]*y+m[4],m[1]*x+m[3]*y+m[5]];}
  setTransform(a:number,b:number,c:number,d:number,e:number,f:number){this.matrix=[a,b,c,d,e,f];}
  save(){this.stack.push([...this.matrix]);}restore(){this.matrix=this.stack.pop()!;}
  translate(x:number,y:number){const p=this.xy(x,y);this.matrix[4]=p[0]!;this.matrix[5]=p[1]!;}
  scale(x:number,y:number){this.matrix[0]*=x;this.matrix[1]*=x;this.matrix[2]*=y;this.matrix[3]*=y;}
  rotate(angle:number){this.rotations.push(angle);const m=this.matrix,c=Math.cos(angle),s=Math.sin(angle);this.matrix=[m[0]*c+m[2]*s,m[1]*c+m[3]*s,m[2]*c-m[0]*s,m[3]*c-m[1]*s,m[4],m[5]];}
  clearRect(){}fillRect(x:number,y:number,w:number,h:number){this.rects.push([...this.xy(x,y),w,h]);}beginPath(){}closePath(){}moveTo(x:number,y:number){this.moves.push(this.xy(x,y));}lineTo(x:number,y:number){this.lines.push(this.xy(x,y));}stroke(){this.strokes.push({style:this.strokeStyle,width:this.lineWidth});}strokeRect(){}arc(){}fill(){}fillText(text:string){this.texts.push(text);}strokeText(){}measureText(text:string){return{width:text.length*5};}drawImage(){this.imageDraws++;}
}
function canvas(cached=false,ratio=1){
  const context=new RecordingContext();
  const value={width:200,height:200,getContext:()=>context,...(cached?{ownerDocument:{defaultView:{devicePixelRatio:ratio},createElement:()=>canvas(false).value}}:{})} as unknown as HTMLCanvasElement;
  return{value,context};
}
const points:[[number,number],[number,number],[number,number]]=[[0,0],[50,-50],[100,0]];
const roads:RoadGraph={version:1,nodes:[{id:"a",x:0,z:0},{id:"b",x:100,z:0}],edges:[{id:"sf-bend",a:"a",b:"b",points,kind:"arterial",lanes:2,widthM:14,oneway:false,name:"SF Bend"}]};
const view=():UiView=>({tick:0,playerId:"p",x:0,z:0,heading:0,speedMps:0,runwayMonths:1,cashCents:0,reputation:0,waterLitres:8,capacityLitres:8,salt:false,threat:0,map:{nodes:roads.nodes,edges:[{from:"a",to:"b",points,widthM:14,name:"SF Bend"}],blips:[],radius:100}});
const geography=():MapGeography=>({roads,tiles:[{tileId:"sf-tile",ground:null,buildings:[{id:"actual-building",footprint:[[20,20],[40,20],[40,40],[20,40]],baseY:0,topY:30}]}],boundary:{version:1,edges:[],shore:[{closed:false,points:[[80,-100],[80,100]]}]},districts:{districts:[{name:"Golden Gate Park",polygons:[[[[-40,-40],[-20,-40],[-20,-20],[-40,-20]]]]},{name:"Not a park",polygons:[[[[0,0],[1,0],[1,1]]]]}]}});

it("draws the actual curved SF road polyline rather than connecting only its graph endpoints",()=>{
  const target=canvas();drawMap(target.value,view(),200,0,100);
  expect(target.context.lines).toContainEqual([150,50]);
  expect(target.context.strokes).toContainEqual({style:MAP_COLORS.street,width:14});
});
it("keeps world north fixed while the player arrow turns",()=>{
  expect(mapCoordinates({x:0,z:-50},{x:0,z:0},0,100,200)).toEqual({x:100,z:50});
  const target=canvas();drawMap(target.value,{...view(),heading:Math.PI/2},200);
  expect(target.context.lines).toContainEqual([150,50]);expect(target.context.rotations.at(-1)).toBe(Math.PI/2);
  expect(target.context.texts).toContain("N");expect(target.context.texts.some(text=>text.endsWith(" m"))).toBe(true);
});
it("paints building footprints, parks and shoreline in the same metre frame without copying source vertices",()=>{
  const source=geography(),atlas=new MapAtlas(source),features=atlas.query([-100,-100,100,100]);
  const building=features.find(f=>f.kind==="building")!;expect(building.kind).toBe("building");if(building.kind==="building")expect(building.rings[0]).toBe(source.tiles[0]!.buildings[0]!.footprint);
  const road=features.find(f=>f.kind==="road")!;expect(road.kind).toBe("road");if(road.kind==="road")expect(road.points).toBe(points);
  expect(features.filter(f=>f.kind==="park")).toHaveLength(1);expect(features.filter(f=>f.kind==="shore")).toHaveLength(1);
  const target=canvas(),v=view();drawMap(target.value,{...v,map:{...v.map!,geography:source}},200);
  expect(target.context.moves).toContainEqual([120,120]);expect(target.context.lines).toContainEqual([140,140]);
  expect(source.tiles[0]!.buildings[0]!.footprint).toEqual([[20,20],[40,20],[40,40],[20,40]]);
});
it("indexes the whole city in steps, with the same answers as in one go",()=>{
  const one=geography(),edge=one.roads!.edges[0]!;
  const source:MapGeography={...one,
    tiles:Array.from({length:40},(_,i)=>({...one.tiles[0]!,tileId:`t${i}`,buildings:one.tiles[0]!.buildings.map(b=>({...b,id:`${b.id}-${i}`,footprint:b.footprint.map(([x,z])=>[x!+i*90,z!-i*70] as [number,number])}))})),
    roads:{...one.roads!,edges:Array.from({length:4500},(_,i)=>({...edge,id:`road-${i}`,points:points.map(([x,z])=>[x+i*3,z-i*2] as [number,number])}))}};
  const steps=MapAtlas.inSteps(source);let pauses=0,step=steps.next();
  while(!step.done){pauses++;step=steps.next();}
  const atlas=step.value,whole=new MapAtlas(source);
  expect(pauses).toBeGreaterThan(8);expect(atlas.features).toBe(whole.features);expect(atlas.features).toBe(40+4500+2);expect(atlas.hasGround).toBe(false);
  for(const box of [[-100,-100,100,100],[900,-900,1500,-500],[-1e5,-1e5,1e5,1e5]] as const)expect(atlas.query(box)).toEqual(whole.query(box));
});
it("draws a city whose houses are packed the same, and makes none of its houses for that",()=>{
  const flat=Array.from({length:51*51},()=>0);
  const bytes=encodeWorldColliders({origin:{lat:37.7955,lon:-122.3937},tileSizeM:500,tiles:Array.from({length:12},(_,i)=>{const ix=i%4,iz=Math.floor(i/4);return{tileId:`t${ix}_${iz}`,ix,iz,
    ground:{x0:ix*500,z0:iz*500,cellSizeM:10,nx:51,nz:51,heights:flat,water:flat},
    buildings:Array.from({length:90},(_,n)=>{const x=ix*500+(n*37)%520,z=iz*500+(n*71)%510,w=8+n%30;return{id:`201006.${String(n+1).padStart(7,"0")}-${i+1}`,footprint:[[x,z],[x+w,z],[x+w,z+12],[x,z+12]] as [number,number][],baseY:0,topY:5+n};})};})});
  // (an opened pack holds the water mask as bytes)
  const whole=decodeColliderPack(bytes).tiles.map(t=>({...t,ground:{...t.ground,water:Uint8Array.from(t.ground.water)}}));
  const {roads}=geography(),plain=new MapAtlas({roads,boundary:null,tiles:whole}),tiles=openColliderPack(bytes).tiles,packed=new MapAtlas({roads,boundary:null,tiles});
  const made=()=>tiles.reduce((n,t)=>n+housesMade(t),0);
  expect([packed.features,packed.hasGround]).toEqual([plain.features,plain.hasGround]);expect(packed.features).toBe(12*90+12+1);
  // (a packed house's corners are read when they are drawn)
  const drawn=(list:readonly MapFeature[])=>list.map(f=>f.kind==="building"?{kind:f.kind,bounds:f.bounds,shade:f.shade,rings:f.rings}:f);
  const box=[620,540,980,890] as const,all=[-50,-50,2100,1600] as const,wide=[-20000,-20000,20000,20000] as const;
  // The streets alone: no house.
  expect(packed.query(box,false)).toEqual(plain.query(box).filter(f=>f.kind!=="building"));
  // A part of the town, the whole town, and more than the town: every house once, in the same order.
  expect(packed.query(box).filter(f=>f.kind==="building").length).toBeGreaterThan(30);
  for(const at of [box,all,wide,box])expect(drawn(packed.query(at))).toEqual(drawn(plain.query(at)));
  const sheets=[plain,packed].map(atlas=>{const target=canvas();paintAtlas(target.context as unknown as CanvasRenderingContext2D,atlas,{x:800,z:700},300,200);return target.context;});
  expect(sheets[1]!.lines.length).toBeGreaterThan(100);
  for(const list of ["moves","lines","rects","strokes"] as const)expect(sheets[1]![list]).toEqual(sheets[0]![list]);
  // Houses built since the survey stand behind the packed ones of their tile, with corners finer than a centimeter: one of them touches a part of the town by less than that.
  const more=[[979.9994,700.25,12],[640.1234,600.5678,9.5]].map(([x,z,w],i)=>({id:`new-${i}`,footprint:[[x!,z!],[x!+w!,z!],[x!+w!,z!+w!],[x!,z!+w!]] as [number,number][],baseY:3,topY:30+i})),grown=(list:readonly TileCollider[])=>new MapAtlas({roads,boundary:null,tiles:list.map((t,i)=>i===5?tileWithMore(t,more):t)});
  const [plainGrown,packedGrown]=[grown(whole),grown(tiles)],edge=[620,540,979.9996,890] as const;
  for(const at of [edge,box,all,wide])expect(drawn(packedGrown!.query(at))).toEqual(drawn(plainGrown!.query(at)));
  expect(packedGrown!.query(edge).length).toBe(packed.query(edge).length+2);
  expect(made()).toBe(0);
  // A house that somebody else has asked for is drawn as it is now.
  const asked=houseAt(tiles[5]!,3),corner=asked.footprint[0]!;expect(made()).toBe(1);
  const spot=[corner[0],corner[1],corner[0]+1,corner[1]+1] as const;
  expect(packed.query(spot).filter(f=>f.kind==="building").map(f=>f.kind==="building"&&f.rings[0])).toContain(asked.footprint);
  // The big map draws one place again and again: its shapes stay as long as the map.
  const kept=new MapAtlas({roads,boundary:null,tiles},[],[],true),first=kept.query(box),corners=first.map(f=>f.kind==="building"?f.rings:null);
  expect(drawn(first)).toEqual(drawn(plain.query(box)));
  kept.query(box).forEach((f,i)=>{expect(f).toBe(first[i]);if(f.kind==="building")expect(f.rings).toBe(corners[i]);});
  expect(made()).toBe(1);
});
it("uses actual directed curved route edges for the phone and mini map",()=>{
  const state=createInitialState(buildWorld([]),1,["p"],{x:0,z:0,heading:0}),source=geography();
  const projection=uiProjection(state,"p",roads,{x:100,z:0},2,undefined,source),map=projection.map!;
  expect(map.geography).toBe(source);expect(map.edges[0]!.points).toBe(points);expect(map.edges[0]!.length).toBeCloseTo(2*Math.hypot(50,50));
  expect(map.edges[1]!.reversed).toBe(true);
  const outward=routeSegments(map,roads.nodes[0]!,roads.nodes[1]!),back=routeSegments(map,roads.nodes[1]!,roads.nodes[0]!);
  expect(outward[0]!.points).toBe(points);expect(outward[0]!.reversed).toBe(false);expect(back[0]!.reversed).toBe(true);
  const target=canvas();drawMap(target.value,projection,200,0,100);
  expect(target.context.strokes).toContainEqual({style:MAP_COLORS.route,width:3.5});
  expect(routeSegments({...map,edges:[map.edges[0]!]},roads.nodes[1]!,roads.nodes[0]!)).toHaveLength(0);
});
it("draws the same shortest parallel SF edge chosen by the directed route solver",()=>{
  const shortest:readonly (readonly [number,number])[]=[[0,0],[100,0]],detour:readonly (readonly [number,number])[]=[[0,0],[50,200],[100,0]];
  const map={nodes:roads.nodes,edges:[{from:"a",to:"b",length:100,points:shortest},{from:"a",to:"b",length:420,points:detour},{from:"a",to:"b",length:NaN,points:detour}],blips:[]};
  expect(routeSegments(map,roads.nodes[0]!,roads.nodes[1]!)[0]!.points).toBe(shortest);
});
it("reuses bounded offscreen geography across blips, heading and small movement, and invalidates for travel/zoom/source",()=>{
  const target=canvas(true,2),v=view(),source=geography(),current={...v,map:{...v.map!,geography:source}};
  drawMap(target.value,current,200);expect(mapCacheInfo(target.value)).toMatchObject({paints:1,width:800,height:800});
  drawMap(target.value,{...current,tick:60,heading:1,x:20,z:5,map:{...current.map,blips:[{id:"target",kind:"bounty",label:"Robot",x:30,z:20}]}},200);
  expect(mapCacheInfo(target.value)?.paints).toBe(1);expect(target.context.imageDraws).toBe(2);
  drawMap(target.value,{...current,x:250},200);expect(mapCacheInfo(target.value)?.paints).toBe(2);
  drawMap(target.value,current,200,0,50);expect(mapCacheInfo(target.value)?.paints).toBe(3);
  const other=geography();drawMap(target.value,{...current,map:{...current.map,geography:other}},200);expect(mapCacheInfo(target.value)?.paints).toBe(4);
  expect(atlasFor(current.map)).toBe(atlasFor(current.map));expect(atlasFor(current.map)).not.toBe(atlasFor({...current.map,geography:other}));
  drawMap(target.value,current,600);expect(mapCacheInfo(target.value)!.width).toBeLessThanOrEqual(1024);
  releaseMapCache(target.value);expect(mapCacheInfo(target.value)).toBeNull();
});
it("has finite fallback rendering and useful metric scales without world metadata",()=>{
  const target=canvas();expect(()=>drawMap(target.value,{...view(),map:undefined},200,0,NaN)).not.toThrow();
  expect(mapScale(100,200)).toEqual({metres:20,pixels:20,label:"20 m"});expect(mapScale(5000,400).label).toBe("2 km");
  const empty=atlasFor(undefined);expect(empty.features).toBe(0);expect(empty.query([0,0,100,100])).toEqual([]);
  const state=createInitialState(buildWorld([]),1,["p"],{x:0,z:0,heading:0}),first=uiProjection(state,"p",null),second=uiProjection(state,"p",null);
  expect(first.map!.edges).toBe(second.map!.edges);expect(atlasFor(first.map)).toBe(atlasFor(second.map));
});
it("uses the loaded ground water mask rather than invented coast geography",()=>{
  const source:MapGeography={roads:null,boundary:null,tiles:[{tileId:"water",buildings:[],ground:{x0:0,z0:0,nx:3,nz:2,cellSizeM:10,heights:[0,0,0,0,0,0],water:[0,1,1,0,1,1]}}]};
  const target=canvas(),v={...view(),x:0,z:0,map:{nodes:[],edges:[],blips:[],geography:source}};drawMap(target.value,v,200,0,100);
  expect(atlasFor(v.map).hasGround).toBe(true);expect(target.context.rects).toContainEqual([100,100,10,10]);
});
