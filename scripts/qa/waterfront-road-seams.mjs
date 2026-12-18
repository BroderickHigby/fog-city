// Read-only triage. A layer in 2D can be a legitimate service entry or overpass; never edit from this report alone.
// node scripts/qa/waterfront-road-seams.mjs [radius in metres around the Ferry Building, 30..1500]
import fs from "node:fs";
import {fileURLToPath} from "node:url";
import {NodeIO} from "@gltf-transform/core";
import {EXTMeshoptCompression,KHRMeshQuantization} from "@gltf-transform/extensions";
import {MeshoptDecoder} from "meshoptimizer";
import {buildWorld,blocksBand,groundHeight,nearbyBuildings,pointInPolygon} from "../../src/sim/world.ts";
import {decodeColliderPack} from "../../src/sim/pack.ts";
import {replaceLandmarkWorld} from "../../src/io/landmark-world.ts";
const radius=Number(process.argv[2]??450);
if(!Number.isFinite(radius)||radius<30||radius>1500)throw Error("radius must be 30..1500 metres");
const dir=new URL("../../public/tiles/sf/",import.meta.url),read=file=>fs.readFileSync(new URL(file,dir)),json=file=>JSON.parse(read(file));
const manifest=json("manifest.json"),world=buildWorld(replaceLandmarkWorld(decodeColliderPack(read(manifest.worldColliders)).tiles,"sf").tiles,json("roads.json"));
const byPair=new Map();
for(const e of world.roads.edges){
  if(!e.drivable)continue;
  for(let i=1;i<e.center.xs.length;i++){
    const ax=e.center.xs[i-1],az=e.center.zs[i-1],dx=e.center.xs[i]-ax,dz=e.center.zs[i]-az;
    if(Math.min(ax,ax+dx)>radius||Math.max(ax,ax+dx)<-radius||Math.min(az,az+dz)>radius||Math.max(az,az+dz)<-radius)continue;
    const n=Math.max(1,Math.ceil(Math.hypot(dx,dz)));
    for(let j=0;j<=n;j++){const t=j/n,x=ax+dx*t,z=az+dz*t;if(Math.hypot(x,z)>radius)continue;
      const y=groundHeight(world,x,z);
      for(const b of nearbyBuildings(world,x,z,.1)){
        if(!pointInPolygon(x,z,b.footprint)||!blocksBand(b,y+.15,y+1.65))continue;
        const key=e.id+":"+b.id,rec=byPair.get(key)??{road:e.name,edge:e.id,building:b.id,samples:[]};rec.samples.push({x,z,y});byPair.set(key,rec);
      }
    }
  }
}
await MeshoptDecoder.ready;
const io=new NodeIO().registerExtensions([EXTMeshoptCompression,KHRMeshQuantization]).registerDependencies({"meshopt.decoder":MeshoptDecoder});
const decoded=new Map();
async function tileMeshes(t){if(!decoded.has(t.id))decoded.set(t.id,await io.read(fileURLToPath(new URL(t.glb,dir))));return decoded.get(t.id).getRoot().listNodes();}
function roadSurface(node,x,z){
  if(!node)return null;const prim=node.getMesh()?.listPrimitives()[0],pos=prim?.getAttribute("POSITION"),ind=prim?.getIndices();if(!pos||!ind)return null;
  const tr=node.getTranslation(),sc=node.getScale(),a=[],b=[],c=[];
  for(let i=0;i<ind.getCount();i+=3){
    const pts=[a,b,c];for(let k=0;k<3;k++){pos.getElement(ind.getScalar(i+k),pts[k]);for(let h=0;h<3;h++)pts[k][h]=pts[k][h]*sc[h]+tr[h];}
    const den=(b[2]-c[2])*(a[0]-c[0])+(c[0]-b[0])*(a[2]-c[2]);if(Math.abs(den)<1e-8)continue;
    const u=((b[2]-c[2])*(x-c[0])+(c[0]-b[0])*(z-c[2]))/den,v=((c[2]-a[2])*(x-c[0])+(a[0]-c[0])*(z-c[2]))/den;
    if(u>=-1e-6&&v>=-1e-6&&1-u-v>=-1e-6)return u*a[1]+v*b[1]+(1-u-v)*c[1];
  }return null;
}
const rows=[];const rounded=n=>Math.round(n*100)/100;
for(const {road,edge,building,samples} of byPair.values()){
  const {x,z,y}=samples[Math.floor(samples.length/2)];
  const meshTile=manifest.tiles.find(t=>x>=t.bbox[0]&&x<t.bbox[2]&&z>=t.bbox[1]&&z<t.bbox[3]);
  if(!meshTile)continue;
  const nodes=await tileMeshes(meshTile),roadY=roadSurface(nodes.find(n=>n.getName()==="roads"),x,z);
  const assigned=world.tiles?.find?.(t=>t.buildings.some(b=>b.id===building));
  const buildingTile=manifest.tiles.find(t=>t.id===assigned?.tileId)??meshTile;
  const bn=(await tileMeshes(buildingTile)).find(n=>n.getName()==="buildings");
  const meshTagged=!!bn?.getExtras()?.buildings?.some?.(([id,,count])=>id===building&&count>0);
  rows.push({road,edge,building,x:rounded(x),z:rounded(z),groundY:rounded(y),roadMeshY:roadY===null?null:rounded(roadY),buildingMeshTagged:meshTagged,meshTile:meshTile.id,geometryScope:"grounded drivable centerline sample inside blocking footprint; road triangles tested at sample",preview:`/?world=sf&debug=1&cam=free&camera=${rounded(x)},${rounded(y+22)},${rounded(z+22)},0,-45`});
}
console.log(JSON.stringify({radiusM:radius,sampleSpacingM:1,candidates:rows.sort((a,b)=>a.edge.localeCompare(b.edge)||a.building.localeCompare(b.building))},null,2));
