// National Register, Port of San Francisco Embarcadero Historic District, §7,
// pp. 95–97: https://sfport.com/files/2022-12/EmbarcaderoRegisterNominationSec7.pdf
// The three DataSF rings share a bay end; the inshore ends meet a separate
// diagonal bulkhead. Rows of two roof tones come from the project's USDA NAIP
// 0.6 m orthophoto, sampled every thirtieth of each aisle from water to land.
import * as T from 'three';
import {Builder,rgb} from '../marina-landmarks/geometry.js';
import {housesIn} from '../../src/sim/pack.ts';

const west='201006.0000249',middle='201006.0000447',east='201006.0000217';
const samples={
  [west]:'242424242424222222213525252525252555252525242424242424242424',
  [middle]:'222222223232323232225454545454545454545454545454545454545454',
  [east]:'111121212222323231212421212121212221222421222121212121222122'
};
const colors={
  wall:'#b6afa1',light:'#d5d0c4',shadow:'#625f57',shutter:'#97998b',joint:'#808277',
  frame:'#c5bbab',glass:'#59696b',fogGlass:'#a9aeaa',darkGlass:'#444e4e',plinth:'#8e887e',
  roof:'#858990',fascia:'#aaa79f',sign:'#485650',letter:'#e4e0d1'
};
const c=Object.fromEntries(Object.entries(colors).map(([key,value])=>[key,rgb(value)]));
const roofPalette=['#61656d','#74787e','#898d92','#9b9da2','#b1b3b7','#c3c5cb'].map(rgb);
const floor=1.56,eave=9.25;

function frame(ring){
  const north=ring.slice().sort((a,b)=>a[1]-b[1]).slice(0,2).sort((a,b)=>a[0]-b[0]);
  const south=ring.filter(p=>!north.includes(p)).sort((a,b)=>a[0]-b[0]);
  const [nw,ne]=north,[sw,se]=south;
  return (u,h,t)=>{
    const nx=nw[0]+u*(ne[0]-nw[0]),nz=nw[1]+u*(ne[1]-nw[1]);
    const sx=sw[0]+u*(se[0]-sw[0]),sz=sw[1]+u*(se[1]-sw[1]);
    return [nx+t*(sx-nx),h,nz+t*(sz-nz)];
  };
}

function roofShell(kit,b,position,detail){
  const center=b.id===middle;
  const profile=center?[[0,eave],[.27,11.31],[.27,14.64],[.5,b.topY],[.73,14.64],[.73,11.31],[1,eave]]:
    [[0,eave],[.5,12.13],[1,eave]];
  const divisions=detail?30:1;
  for(let k=0;k+1<profile.length;k++){
    const [u,h]=profile[k],[v,j]=profile[k+1],vertical=u===v;
    for(let i=0;i<divisions;i++){
      const t=i/divisions,end=(i+1)/divisions;
      const sample=samples[b.id][i*2+(u>=.5?1:0)];
      const tone=vertical?c.frame:detail?roofPalette[Number(sample)]:c.roof;
      kit.quadFacing(position(u,h,t),position(v,j,t),position(v,j,end),position(u,h,end),tone,vertical?[u<.5?-1:1,0,0]:[0,1,0]);
      if(detail&&vertical){
        const inset= u<.5?-.0015:.0015;
        const glass=(s,y)=>position(u+inset,y,(i+s)/divisions);
        kit.quadFacing(glass(.06,11.58),glass(.94,11.58),glass(.94,14.39),glass(.06,14.39),c.fogGlass,[u<.5?-1:1,0,0]);
        for(let n=1;n<=5;n++){
          const along=n/6;
          kit.quadFacing(glass(along-.005,11.60),glass(along+.005,11.60),glass(along+.005,14.37),glass(along-.005,14.37),c.frame,[u<.5?-1:1,0,0]);
        }
      }
    }
  }
  for(const t of [0,1]){
    // Split at each profile station so the stepped clerestory remains intact.
    for(let i=0;i+1<profile.length;i++){
      const [u,h]=profile[i],[v,j]=profile[i+1];
      if(u!==v)kit.quadFacing(position(u,floor,t),position(v,floor,t),position(v,j,t),position(u,h,t),c.wall,[0,0,t===0?-1:1]);
    }
  }
}

// The front side of a plane through two points in plan. Its local X spans its
// full length in metres; y remains an absolute game height.
function facade(a,b,outward){
  const dx=b[0]-a[0],dz=b[2]-a[2],length=Math.hypot(dx,dz);
  const nx=dz/length*outward,nz=-dx/length*outward;
  return {length,normal:[nx,0,nz],point:(s,y,d=0)=>[a[0]+s*dx/length+d*nx,y,a[2]+s*dz/length+d*nz]};
}
function panel(kit,f,l,r,b,t,d,colour){
  const p=f.point;
  kit.quadFacing(p(l,b,d),p(r,b,d),p(r,t,d),p(l,t,d),colour,f.normal);
}
function window(kit,f,x,y,w,h,detail){
  panel(kit,f,x-w/2,x+w/2,y,y+h,.073,c.frame);
  panel(kit,f,x-w/2+.065,x+w/2-.065,y+.075,y+h-.075,.09,c.glass);
  if(!detail)return;
  panel(kit,f,x-.028,x+.028,y+.06,y+h-.06,.104,c.frame);
  for(const fz of [.34,.67])panel(kit,f,x-w/2+.05,x+w/2-.05,y+h*fz-.025,y+h*fz+.025,.104,c.frame);
}
function shutter(kit,f,x,width,y,height,detail){
  panel(kit,f,x-width/2-.10,x+width/2+.10,y,y+height+.13,.038,c.shadow);
  panel(kit,f,x-width/2,x+width/2,y+.05,y+height-.16,.054,c.shutter);
  if(detail)for(let v=y+.25;v<y+height-.16;v+=.27)panel(kit,f,x-width/2,x+width/2,v,v+.022,.067,c.joint);
}
function waterside(kit,position,side,detail){
  const u=side==='west'?0:1;
  const f=facade(position(u,0,0),position(u,0,1),u===0?-1:1);
  panel(kit,f,0,f.length,floor,eave,0,c.wall);
  panel(kit,f,0,f.length,floor,floor+.31,.018,c.plinth);
  if(!detail){
    panel(kit,f,.7,f.length-.7,7.65,8.75,.035,c.fogGlass);
    return;
  }
  const bays=Math.round(f.length/7.6),pitch=f.length/bays;
  // The original tall doors and nearly continuous glazing survive on the
  // inshore two thirds of the west elevation. The 1933 work has paired lights.
  for(let k=0;k<bays;k++){
    const t=(k+.5)/bays,x=(k+.5)*pitch;
    const original=u===0&&t>1/3,w=pitch*(original?.67:.60),h=original?5.42:4.86;
    shutter(kit,f,x,w,floor,h,true);
    window(kit,f,x-w/2-.49,floor+(original?2.25:1.59),.74,2.16,true);
    window(kit,f,x+w/2+.49,floor+(original?2.25:1.59),.74,2.16,true);
    if(original){
      panel(kit,f,k*pitch+.11,(k+1)*pitch-.11,7.53,8.77,.081,c.fogGlass);
      for(let j=0;j<5;j++)panel(kit,f,(k+j/5)*pitch+.11,(k+j/5)*pitch+.16,7.52,8.77,.10,c.frame);
    }else for(const g of [-.19,.19])window(kit,f,x+g*pitch,7.28,pitch*.34,1.38,true);
    const corner=f.point(k*pitch+.07,floor,.11);
    kit.box(corner[0],floor,corner[2],.17,.19,eave-floor,0,c.fascia);
    if(k%5===2){
      panel(kit,f,x-.91,x+.91,floor+.04,floor+2.18,.088,c.light);
      for(const off of [-.47,.47])panel(kit,f,x+off-.27,x+off+.27,floor+.93,floor+1.92,.101,c.darkGlass);
    }
  }
  const stations=u===0?[.565]:[.365,.667];
  for(const t of stations){
    const x=Math.round(t*bays)*pitch+pitch/2;
    const l=x-pitch*.45,r=x+pitch*.45,top=13.48;
    panel(kit,f,l,r,eave,top,.11,c.wall);
    shutter(kit,f,x,pitch*.69,eave+.15,3.39,true);
    const back=u===0?.33:.67,near=(l/f.length),far=(r/f.length);
    kit.quadFacing(f.point(l,top,.16),f.point(r,top,.16),position(back,top-.22,far),position(back,top-.22,near),c.roof,[0,1,0]);
    for(const [s,t] of [[l,near],[r,far]]){
      kit.quadFacing(f.point(s,eave,.11),f.point(s,top,.11),position(back,top-.22,t),position(back,eave,t),c.wall,[0,0,s===l?-1:1]);
    }
  }
}

// Painted wooden nameboard above the middle door at the water end; its six
// outline letters share the shed mesh and need no browser font or extra texture.
const letters={
  P:[[[0,0],[0,1],[.65,1],[.80,.85],[.80,.63],[.65,.5],[0,.5]]],
  I:[[[.1,1],[.67,1]],[[.38,1],[.38,0]],[[.1,0],[.67,0]]],
  E:[[[.80,1],[0,1],[0,0],[.80,0]],[[0,.5],[.66,.5]]],
  R:[[[0,0],[0,1],[.62,1],[.80,.84],[.80,.63],[.62,.5],[0,.5]],[[.46,.5],[.83,0]]],
  3:[[[0,.91],[.17,1],[.65,1],[.79,.85],[.74,.61],[.50,.51],[.76,.38],[.82,.15],[.65,0],[.14,0],[0,.12]]],
  5:[[[.77,1],[.10,1],[.06,.54],[.62,.54],[.81,.37],[.79,.17],[.60,0],[.12,0],[0,.13]]]
};
function waterEnd(kit,id,position,detail){
  const f=facade(position(0,0,0),position(1,0,0),1);
  if(!detail)return;
  const x=f.length/2;
  if(id===middle){
    panel(kit,f,x-1.85,x+1.85,floor+.08,5.86,.045,c.shadow);
    panel(kit,f,x-1.70,x+1.70,floor+.12,5.67,.06,c.shutter);
    for(const o of [-.85,.85])window(kit,f,x+o,4.34,1.4,1.19,true);
    panel(kit,f,x-3.68,x+3.68,9.33,10.77,.08,c.sign);
    let at=x-3.15;
    // On the north elevation, east is screen-left to a viewer on the bay.
    for(const char of 'PIER 35'){
      if(char!==' ')for(const path of letters[char])for(let i=1;i<path.length;i++){
        const p=([a,b])=>f.point(2*x-at-a*.79,9.58+b*.93,.117);
        kit.rod(p(path[i-1]),p(path[i]),.055,c.letter,4);
      }
      at+=char===' '?.44:.98;
    }
  }else{
    shutter(kit,f,x,f.length*.59,floor,5.15,true);
    for(const t of [.16,.38,.62,.84])window(kit,f,t*f.length,7.43,2.38,1.40,true);
  }
}

export function addPier35Shed(scene,world){
  const records=new Map(),ids=new Set(Object.keys(samples));
  for(const tile of world.tiles)for(const b of housesIn(tile,ids))records.set(b.id,b);
  const group=new T.Group();group.name='Pier 35 timber transit shed';
  const material=new T.MeshStandardMaterial({vertexColors:true,roughness:.91});
  const levels=[true,false].map(detail=>{
    const kit=new Builder();
    for(const b of records.values()){
      const position=frame(b.footprint);
      roofShell(kit,b,position,detail);
      if(b.id!==middle)waterside(kit,position,b.id===west?'west':'east',detail);
      waterEnd(kit,b.id,position,detail);
    }
    const mesh=new T.Mesh(kit.geometry(),material);
    mesh.name=detail?'Freight doors, passenger galleries and monitored roof':'Distant transit-shed silhouette';
    mesh.receiveShadow=true;mesh.castShadow=detail;
    mesh.visible=detail;group.add(mesh);return mesh;
  });
  scene.add(group);
  function update(eye){
    // Measure from the length of the terminal, so approaching the far end from
    // the bay restores detail as readily as approaching the inland bulkhead.
    const z=Math.max(-1612,Math.min(-1310,eye.z));
    const x=-1126.4+.063*(z+1612);
    const d=(eye.x-x)**2+(eye.y-9)**2+(eye.z-z)**2;
    const near=d<(levels[0].visible?710:620)**2;
    levels[0].visible=near;levels[1].visible=!near;
  }
  return {replacedBuildings:[...records.values()],update,group};
}
