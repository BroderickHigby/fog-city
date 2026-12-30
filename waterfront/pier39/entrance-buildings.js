// Pier 39 entrance. Survey outlines are from the DataSF retained shop solid and
// Aquarium of the Bay. Roof positions/colour come from the local USDA NAIP
// 0.6 m grid. Wall heights, window counts and sign artwork are visual fits to
// the operator's exterior photographs. Links are in the accompanying evidence.
import * as T from 'three';
import { Builder, rgb, ringArea, triangulate } from '../marina-landmarks/geometry.js';
import shapes from './entrance-footprints.json' with {type:'json'};

import { AQUARIUM, ENTRANCE_SOURCES, SHOP, giftColumns, portalPoint } from './entrance-colliders.mjs';
import { housesIn } from '../../src/sim/pack.ts';
import {addGiftShopRoom} from './shop-view.js';
import {runSteps} from '../air-perf/steps.mjs';
const C = Object.fromEntries(Object.entries({
  timber:'#725444', shadow:'#372f33', redwood:'#765144', siding:'#957e68', trim:'#e4ddd0',
  sill:'#ad9982', glass:'#394d52', greenGlass:'#426c70', steel:'#637982', navy:'#245470',
  roof:'#8c999e', seam:'#859296', lantern:'#eceddc', blue:'#459ab0', teal:'#126c86',
  sea:'#3a91ad', pale:'#ebece5', fascia:'#604a45', charcoal:'#363941', neon:'#e05846',
}).map(([key,colour])=>[key,rgb(colour)]));
const roofURL = new URL('./entrance-roofs.webp',import.meta.url).href;
const finishURL = new URL('./entrance-finishes.webp',import.meta.url).href;
const signURL = new URL('./entrance-signs.webp',import.meta.url).href;

function eachFace(ring, callback) {
  const sign=ringArea(ring)>0?1:-1;
  ring.forEach(([ax,az],i)=>{
    const [bx,bz]=ring[(i+1)%ring.length],len=Math.hypot(bx-ax,bz-az);
    if (len<.02) return;
    const dx=(bx-ax)/len, dz=(bz-az)/len, nx=dz*sign, nz=-dx*sign;
    const point=(s,y,offset=0)=>[ax+s*dx+offset*nx,y,az+s*dz+offset*nz];
    callback({point,len,normal:[nx,0,nz],i});
  });
}

function panel(kit,face,x0,x1,y0,y1,off,colour) {
  const p=face.point;
  kit.quadFacing(p(x0,y0,off),p(x1,y0,off),p(x1,y1,off),p(x0,y1,off),colour,face.normal);
}
function mould(kit,f,a,b,y,depth,height,colour) {
  const p=f.point(a,y,depth*.40),q=f.point(b,y,depth*.40);
  kit.beam(...p,...q,depth,height,colour);
}
function woodFront(kit,ring,floor,eave,style,finishes) {
  eachFace(ring,f=>{
    panel(kit,f,0,f.len,floor-.08,eave,.0,style==='hall'?C.charcoal:C.timber);
    mould(kit,f,0,f.len,eave-.16,.27,.16,C.sill);
    if(f.len<1.5)return;
    // Thin cladding joints give the timber sheds their horizontal lap siding.
    for(let y=floor+.31;y<eave-.22;y+=.32)panel(kit,f,0,f.len,y,y+.016,.014,C.shadow);
    const bays=Math.max(1,Math.floor(f.len/3.5)), cell=f.len/bays;
    for(let j=0;j<bays;j++){
      const start=j*cell+.21,end=(j+1)*cell-.21;
      if(end-start<.8)continue;
      const low=floor+.55, high=Math.min(floor+2.95,eave-.50);
      panel(kit,f,start,end,low,high,.035,C.trim);
      panel(kit,f,start+.10,end-.10,low+.12,high-.12,.045,C.glass);
      if(style==='hall') {
        const slot=(f.i+j)%4;
        mappedPanel(finishes,f,(start+end)/2,low+.12,end-start-.20,high-low-.24,[slot/4,0,(slot+1)/4,.5],.05);
      }
      panel(kit,f,start+.09,end-.09,high-.56,high-.50,.06,C.sill);
      panel(kit,f,(start+end)/2-.035,(start+end)/2+.035,low+.12,high-.10,.06,C.sill);
      if(style==='shed'&&eave-floor>6) {
        panel(kit,f,start+.09,end-.09,eave-2.82,eave-.63,.045,C.sill);
        panel(kit,f,start+.18,end-.18,eave-2.72,eave-.73,.055,C.glass);
        for(let k=1;k<=2;k++) {
          const x=start+(end-start)*k/3;
          panel(kit,f,x-.045,x+.045,eave-2.74,eave-.72,.066,C.sill);
        }
      }
      mould(kit,f,start-.12,end+.12,high+.06,.21,.12,C.fascia);
    }
    if(style==='shed')mould(kit,f,0,f.len,floor+3.28,.34,.27,C.fascia);
  });
}

function texturedGeometry() {return {positions:[],uvs:[]};}
function roof(data,ring,height) {
  const y=typeof height==='function'?height:()=>height;
  for(const tri of triangulate(ring)) for(const [x,z] of tri) {
    data.positions.push(x,y(x,z),z); data.uvs.push((x+1500)/156,1-(z+1596)/162);
  }
}
// Each label occupies one quarter of the local text atlas. Facade textures share
// one material, and transparent margins show the actual cladding behind them.
function label(data,face,center,y,width,height,slot,off=.12) {
  mappedPanel(data,face,center,y,width,height,[0,1-(slot+1)/4,1,1-slot/4],off);
}

function mappedPanel(data,face,center,y,width,height,bounds,off) {
  const p=face.point, a=p(center-width/2,y,off), b=p(center+width/2,y,off);
  const c=p(center+width/2,y+height,off), d=p(center-width/2,y+height,off);
  // Left-to-right on the wall as seen from outside.
  const dx=b[0]-a[0],dz=b[2]-a[2];
  const leftToRight = dz*face.normal[0]-dx*face.normal[2]<0;
  const q=leftToRight?[a,b,c,d]:[b,a,d,c];
  const [x0,y0,x1,y1]=bounds;
  const uv=[[x0,y0],[x1,y0],[x1,y1],[x0,y1]];
  for(const i of [0,1,2,0,2,3]) {data.positions.push(...q[i]);data.uvs.push(...uv[i]);}
}

function pavilion(kit,signs,finishes) {
  const ring=shapes.pavilion, cx=-1417.47,cz=-1470.57, eave=12.35, neck=15.82;
  const scaled=(p,s)=>[cx+(p[0]-cx)*s,cz+(p[1]-cz)*s];
  const drum=ring.map(p=>scaled(p,.19));
  eachFace(ring,f=>{
    panel(kit,f,0,f.len,7.6,eave,0,C.charcoal);
    mould(kit,f,0,f.len,8.72,.28,.17,C.sill);
    mould(kit,f,0,f.len,eave-.17,.32,.18,C.trim);
    if([4,5,6].includes(f.i))label(signs,f,f.len*.5,9.75,f.len*.87,1.78,0);
    if(f.i===7){
      panel(kit,f,1.18,f.len-1.18,8.9,12.02,.05,C.trim);
      mappedPanel(finishes,f,f.len/2,9.03,f.len-2.60,2.83,[.15,.5,.78,1],.07);
    }
    const a=ring[f.i],b=ring[(f.i+1)%ring.length],an=scaled(a,.19),bn=scaled(b,.19);
    kit.quadFacing([a[0],eave,a[1]],[b[0],eave,b[1]],[bn[0],neck,bn[1]],[an[0],neck,an[1]],C.roof,[0,1,0]);
    // The shallow conical roof uses radial standing seams.
    for(let k=0;k<9;k++){
      const t=k/9, at=(u,v)=>u+(v-u)*t;
      kit.rod([at(a[0],b[0]),eave+.014,at(a[1],b[1])],
        [at(an[0],bn[0]),neck+.014,at(an[1],bn[1])],.025,C.seam,4);
    }
  });
  eachFace(drum,f=>{
    panel(kit,f,0,f.len,neck,17.20,0,C.lantern);
    panel(kit,f,.13,f.len-.13,neck+.16,17.03,.015,C.glass);
    panel(kit,f,f.len/2-.055,f.len/2+.055,neck+.1,17.05,.025,C.trim);
    const a=drum[f.i],b=drum[(f.i+1)%drum.length];
    kit.triFacing([a[0],17.20,a[1]],[b[0],17.20,b[1]],[cx,18.32,cz],C.roof,[0,1,0]);
  });
  kit.cylinder(cx,18.31,cz,.066,3.48,C.trim,8);
}

function guitarEntry(kit,signs,finishes,floor) {
  // The chamfered south-west corner looks toward the streetcar stop.
  const dx=.713,dz=.701,nx=-dz,nz=dx,P=portalPoint;
  const face={point:P,normal:[nx,0,nz],len:7};
  panel(kit,face,-3.26,3.26,floor,9.1,.02,C.glass);
  for(let i=0;i<3;i++){
    mappedPanel(finishes,face,-2.15+i*2.15,floor+.19,2.10,5.36,[i/4,0,(i+1)/4,.5],.034);
  }
  // The storefront rakes back on both sides of a shallow pitched glass vestibule.
  for(const u of [-3.35,3.35]){
    kit.quadFacing(P(u,floor,-3.18),P(u,floor,.07),P(u,9.31,.07),P(u,9.31,-3.18),C.timber,[Math.sign(u)*dx,0,Math.sign(u)*dz]);
    kit.quadFacing(P(u*1.09,9.36,.58),P(u*1.09,9.36,-3.6),P(0,9.93,-3.6),P(0,9.93,.58),C.roof,[0,1,0]);
    kit.triFacing(P(u*1.09,9.36,.54),P(0,9.93,.54),P(0,9.36,.54),C.fascia,face.normal);
    kit.beam(...P(u*1.09,9.36,.56),...P(0,9.93,.56),.19,.12,C.sill);
  }
  for(const u of [-3.32,3.32]){
    const p=P(u,floor);kit.box(p[0],floor,p[2],.56,.46,6.1,.79,C.fascia);
  }
  for(const s of [-1.6,0,1.6])panel(kit,face,s-.035,s+.035,floor+.14,9.08,.05,C.steel);
  mould(kit,face,-3.4,3.4,floor+3.7,.31,.18,C.sill);
  // Asymmetric cutaway electric-guitar outline around the glazed front door.
  const line=[[-2.10,.32],[-2.32,1.13],[-2.16,1.92],[-1.65,2.49],[-1.43,3.00],[-1.43,3.70],[-1.62,4.51],[-1.55,5.07],[-1.19,5.24],[-.66,5.02],[-.42,5.34],[-.42,9.80],[-.75,10.47],[-.72,10.99],[-.42,11.24],[.36,11.24],[.70,10.98],[.70,10.48],[.43,9.91],[.43,5.28],[.65,5.10],[1.25,5.48],[1.55,5.31],[1.58,4.90],[1.35,4.20],[1.36,3.53],[1.68,3.02],[2.19,2.38],[2.49,1.59],[2.49,1.00],[2.15,.32]];
  for(let i=1;i<line.length;i++){
    const a=P(line[i-1][0],floor+line[i-1][1]*.87,.70);
    const b=P(line[i][0],floor+line[i][1]*.87,.70);
    kit.rod(a,b,.105,C.neon,6);
  }
  label(signs,face,0,floor+3.02,3.18,.85,1,.76);
}

// West side of the entrance plaza: shop A-01 and the open-air upper terrace.
// Reference: the storefront photograph accompanying its city Legacy Business application.
function giftFront(kit,roofs,signs,finishes,fascia) {
  const floor=3.45,deck=7.39;
  eachFace(shapes.giftShop,f=>{
    if(f.i===0)return; // Glazed swinging doors and their sales floor occupy the south face.
    panel(kit,f,0,f.len,floor-.08,deck,0,C.timber);
    const bays=Math.max(2,Math.round(f.len/2.2));
    for(let i=0;i<bays;i++){
      const a=i*f.len/bays+.08,b=(i+1)*f.len/bays-.08;
      panel(kit,f,a,b,floor+.08,deck-.46,.02,C.trim);
      const slot=i%4;
      mappedPanel(finishes,f,(a+b)/2,floor+.38,b-a-.22,2.63,[slot/4,0,(slot+1)/4,.5],.035);
      panel(kit,f,(a+b)/2-.049,(a+b)/2+.049,floor+.33,deck-.84,.055,C.trim);
      panel(kit,f,a+.06,b-.06,deck-1.35,deck-1.25,.055,C.trim);
    }
  });
  eachFace(shapes.giftTerrace,f=>{
    if(f.i===2)return; // shared edge with north retail wing
    panel(kit,f,0,f.len,deck-.43,deck,.0,C.timber);
    mould(kit,f,0,f.len,deck-.46,.21,.10,C.sill);
    mould(kit,f,0,f.len,deck+1.01,.15,.14,C.sill);
    const posts=Math.ceil(f.len/.31);
    for(let i=0;i<=posts;i++)kit.rod(f.point(f.len*i/posts,deck),f.point(f.len*i/posts,deck+1.02),.045,i%8===0?C.timber:C.trim,4);
    if(f.i===0) {
      panel(kit,f,0,f.len,deck-.70,deck+.14,.10,C.timber);
      for(let s=.15;s<f.len;s+=.16) panel(kit,f,s-.014,s+.014,deck-.69,deck+.13,.112,C.siding);
      label(signs,f,f.len*.53,deck-.68,4.22,.74,3,.23);
      for(const s of [f.len*.319,f.len*.74]) {
        panel(kit,f,s-.89,s+.89,deck-.66,deck,.13,C.shadow);
        for(let y=0;y<4;y++) for(let col=0;col<10;col++) {
          const u=s-.80+col*.168+(y%2)*.065,v=deck-.563+y*.135,p=f.point;
          kit.quadFacing(p(u-.056,v,.145),p(u,v-.051,.145),p(u+.056,v,.145),p(u,v+.051,.145),C.siding,f.normal);
        }
      }
      mappedPanel(fascia,f,f.len*.125,deck-.56,3.62,.54,[0,.5,1,1],.16);
      mappedPanel(fascia,f,f.len*.905,deck-.56,2.70,.54,[0,0,1,.5],.16);
    }
  });
  for(const [x,z] of giftColumns){
    kit.box(x,floor,z,.59,.59,deck-floor-.4,.17,C.timber);
    kit.box(x,floor,z,.63,.63,1.43,.17,C.shadow);
    kit.box(x,deck-.90,z,.68,.68,.22,.17,C.fascia);
  }
  roof(roofs,shapes.giftTerrace,deck);
}

function aquarium(kit,roofs,signs,finishes) {
  const floor=2.75, gallery=7.15;
  eachFace(shapes.aquarium,f=>{
    panel(kit,f,0,f.len,floor-.25,gallery,0,C.blue);
    for(let y=floor+.17;y<gallery;y+=.39)panel(kit,f,0,f.len,y,y+.02,.015,C.teal);
    mould(kit,f,0,f.len,gallery-.32,.36,.30,C.sill);
    if(f.len<4) return;
    if(f.len>6){
      const phase=(f.i%3)*.10;
      mappedPanel(finishes,f,f.len/2,floor+.12,f.len-.18,gallery-floor-.61,[phase,.5,Math.min(1,phase+f.len/28),1],.026);
    }
    mould(kit,f,0,f.len,gallery+1.02,.075,.075,C.trim);
    const posts=Math.ceil(f.len/1.8);
    for(let i=0;i<=posts;i++)kit.rod(f.point(f.len*i/posts,gallery),f.point(f.len*i/posts,gallery+1.03),.034,C.trim,4);
  });
  roof(roofs,shapes.aquarium,gallery);
  // The white upper hall slopes south toward the bay-front patio.
  const eave=(x,z)=>14.75-.065*(z+1497);
  eachFace(shapes.aquariumUpper,f=>{
    const p=f.point,a=p(0,0),b=p(f.len,0),h0=eave(a[0],a[2]),h1=eave(b[0],b[2]);
    kit.quadFacing(p(0,gallery),p(f.len,gallery),p(f.len,h1),p(0,h0),C.pale,f.normal);
    kit.beam(...p(0,h0,.03),...p(f.len,h1,.03),.24,.23,C.navy);
    const n=Math.floor(f.len/4.1);
    for(let j=0;j<n;j++){
      const c=(j+.5)*f.len/n;
      panel(kit,f,c-.58,c+.58,gallery+.33,gallery+2.05,.04,C.greenGlass);
      panel(kit,f,c-.60,c+.60,gallery+1.71,gallery+1.77,.05,C.trim);
    }
    if(f.len>10&&f.normal[0]<-.45)label(signs,f,f.len*.48,gallery+2.42,7.3,2.15,2);
  });
  roof(roofs,shapes.aquariumUpper,eave);
}

function mappedMesh(data,url,base,alpha=false) {
  if(!data.positions.length)return null;
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(data.positions,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(data.uvs,2));g.computeVertexNormals();g.computeBoundingSphere();
  const mat=new T.MeshStandardMaterial({color:base,roughness:.88,side:alpha?T.DoubleSide:T.FrontSide,alphaTest:alpha?.16:0});
  const mesh=new T.Mesh(g,mat);mesh.visible=!alpha;mesh.receiveShadow=true;
  if(typeof document!=='undefined'&&document.createElementNS){
    const texture=new T.TextureLoader().load(url,t=>{
      t.colorSpace=T.SRGBColorSpace;t.anisotropy=4;
      mat.map=t;mat.color.set(0xffffff);mat.needsUpdate=true;mesh.visible=true;
    });
    mat.addEventListener('dispose',()=>texture.dispose());
  }
  return mesh;
}

function distantBuildings(records) {
  const kit=new Builder();
  function block(ring,floor,eave,wall,top){
    const y=typeof eave==='function'?eave:()=>eave;
    eachFace(ring,f=>{
      const p=f.point,a=p(0,0),b=p(f.len,0);
      kit.quadFacing(p(0,floor),p(f.len,floor),p(f.len,y(b[2])),p(0,y(a[2])),wall,f.normal);
    });
    for(const tri of triangulate(ring))kit.tri(...tri.map(([x,z])=>[x,y(z),z]),top);
  }
  const levels=shapes.distant;
  if(records.has(SHOP)){
    for(const r of levels.sheds)block(r,3.45,10.38,C.timber,C.roof);
    block(levels.foyer[0],3.45,8.07,C.fascia,C.charcoal);
    block(shapes.giftTerrace,3.45,7.39,C.timber,C.sill);
    block(levels.connector[0],7.31,9.08,C.siding,C.roof);
    const cx=-1417.47,cz=-1470.57,upper=shapes.pavilion.map(([x,z])=>[cx+(x-cx)*.19,cz+(z-cz)*.19]);
    eachFace(shapes.pavilion,f=>{
      panel(kit,f,0,f.len,7.6,12.35,0,C.charcoal);
      const i=f.i,j=(i+1)%upper.length;
      kit.quadFacing(f.point(0,12.35),f.point(f.len,12.35),[upper[j][0],15.82,upper[j][1]],[upper[i][0],15.82,upper[i][1]],C.roof,[0,1,0]);
      if([4,5,6].includes(i)) panel(kit,f,.8,f.len-.8,9.8,11.5,.04,C.navy);
      kit.triFacing([upper[i][0],17.2,upper[i][1]],[upper[j][0],17.2,upper[j][1]],[cx,18.32,cz],C.roof,[0,1,0]);
    });
    eachFace(upper,f=>panel(kit,f,0,f.len,15.82,17.2,0,C.sill));
  }
  if(records.has(AQUARIUM)){
    block(levels.aquarium[0],2.50,7.15,C.blue,C.teal);
    block(levels.aquariumUpper[0],7.15,z=>14.75-.065*(z+1497),C.pale,C.roof);
  }
  return kit.geometry();
}

export const addEntranceBuildings=(...given)=>runSteps(entranceBuildingsSteps(...given));
/** The same in steps (air-perf/steps.mjs): the wharf is built after the loading photo (wharf/index.js). */
export function* entranceBuildingsSteps(scene,world) {
  const records=new Map();
  for(const tile of world.tiles) for(const b of tile.pier39EntranceSources ?? housesIn(tile,ENTRANCE_SOURCES))records.set(b.id,b);
  const group=new T.Group();group.name='Pier 39 entrance buildings';
  const detailed=new T.Group();detailed.name='Entrance architecture at street level';
  const kit=new Builder(),roofs=texturedGeometry(),signs=texturedGeometry(),finishes=texturedGeometry();
  const fascia=texturedGeometry();
  const made={silhouette:null,shop:null}; // (fields: the steps set them, and update() reads them: phone-race/late-values.spec-node.mjs)
  if(records.has(SHOP)) {
    const floor=3.45;
    for(const ring of shapes.sheds){woodFront(kit,ring,floor,10.38,'shed',finishes);roof(roofs,ring,10.38);}
    yield;
    const foyer=shapes.foyer;
    woodFront(kit,foyer,floor,8.07,'hall',finishes);roof(roofs,foyer,8.07);
    eachFace(foyer,f=>{
      if(f.len>12 && f.normal[2]>.55)label(signs,f,f.len*.51,6.85,8.3,1.27,1);
    });
    // The break in the two wing buildings is bridged on level 2.
    eachFace(shapes.connector,f=>panel(kit,f,0,f.len,7.31,9.08,0,C.siding));
    roof(roofs,shapes.connector,9.08);
    yield;
    giftFront(kit,roofs,signs,finishes,fascia);
    yield;
    made.shop=addGiftShopRoom(detailed);
    yield;
    pavilion(kit,signs,finishes);guitarEntry(kit,signs,finishes,floor);
    yield;
  }
  if(records.has(AQUARIUM))aquarium(kit,roofs,signs,finishes);
  yield;
  if(records.size) {
    const mesh=new T.Mesh(kit.geometry(),new T.MeshStandardMaterial({vertexColors:true,roughness:.83}));
    mesh.name='Entrance shops, octagon and aquarium';mesh.receiveShadow=true;mesh.castShadow=true;detailed.add(mesh);
    yield;
    const roofMesh=mappedMesh(roofs,roofURL,0x999d9c);
    if(roofMesh){roofMesh.name='Mapped Pier 39 roofs';detailed.add(roofMesh);}
    const nameboards=mappedMesh(signs,signURL,0xffffff,true);
    if(nameboards){nameboards.name='Pier 39 entrance nameboards';detailed.add(nameboards);}
    const sideboards=mappedMesh(fascia,new URL('./shop-fascia.webp',import.meta.url).href,0xcdba9a,true); // (as the other boards: one program for all three)
    if(sideboards){sideboards.name='Sportswear and souvenirs fascia';detailed.add(sideboards);}
    const windows=mappedMesh(finishes,finishURL,0x798788,true);
    if(windows){windows.name='Interior displays and aquarium mural';detailed.add(windows);}
    const silhouette=made.silhouette=new T.Mesh(distantBuildings(records),mesh.material);
    silhouette.name='Distant entrance roofs and landmark silhouette';
    silhouette.visible=false;group.add(detailed,silhouette);
  }
  function update(cameraPosition){
    const {silhouette,shop}=made;
    if(!silhouette)return;
    const distance=(cameraPosition.x+1427)**2+(cameraPosition.y-10)**2+(cameraPosition.z+1507)**2;
    if(detailed.visible && distance>480**2){detailed.visible=false;silhouette.visible=true;}
    else if(silhouette.visible && distance<420**2){detailed.visible=true;silhouette.visible=false;}
    shop?.update(cameraPosition);
  }
  scene.add(group);
  return {group,update,setShopDoor:made.shop?.setDoor ?? (()=>{}),replacedBuildings:[...records.values()]};
}
