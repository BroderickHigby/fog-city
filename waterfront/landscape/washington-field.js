import * as T from 'three';
import {Builder,rgb} from '../marina-landmarks/geometry.js';
import {pointInPolygon} from '../../src/sim/world.ts';

// Control points digitized on the north-up NAIP crop. One survey pixel is 25 cm.
import {surveyPoint as world,athleticsRoof,fieldRoofHeight} from './washington-buildings.mjs';
const track=new Path2D('M 220 213 L 679 185 Q 716 183 724 237 L 739 443 Q 747 528 676 560 Q 652 574 596 578 L 263 578 C 133 586 96 496 100 389 C 101 291 132 225 220 213 Z');
const inner=new Path2D('M 224 243 L 666 217 Q 693 218 697 254 L 710 442 Q 717 501 658 533 Q 640 546 590 548 L 264 548 C 151 553 126 484 130 390 C 132 312 153 255 224 243 Z');

export function fieldPaint(image,spec){
  const canvas=document.createElement('canvas'),[x0,z0,x1,z1]=spec.bounds;
  canvas.width=2048;canvas.height=Math.round(canvas.width*(z1-z0)/(x1-x0));
  const c=canvas.getContext('2d'),scale=canvas.width/(x1-x0);
  c.drawImage(image,0,0,canvas.width,canvas.height);
  c.setTransform(scale/4,0,0,scale/4,(-8670-x0)*scale,(1980-z0)*scale);
  // The planted banks in the aerial include pale highlights from the dry canopy.
  // Keep its larger shadows while giving each surveyed bed its own ground cover.
  let seed=55;
  const sample=()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296;
  for(const {ring} of spec.areas){
    const bed=new Path2D(),points=ring.map(([x,z])=>[(x+8670)*4,(z-1980)*4]);
    points.forEach(([u,v],i)=>i?bed.lineTo(u,v):bed.moveTo(u,v));bed.closePath();
    c.save();c.clip(bed);c.globalAlpha=.72;c.fillStyle='#738453';c.fill(bed);
    const us=points.map(p=>p[0]),vs=points.map(p=>p[1]);
    const u0=Math.min(...us),v0=Math.min(...vs),w=Math.max(...us)-u0,h=Math.max(...vs)-v0;
    for(let i=0;i<w*h/4;i++){
      c.globalAlpha=.16;c.fillStyle=i%3?'#526a41':'#c4b278';
      c.fillRect(u0+sample()*w,v0+sample()*h,2+sample()*4,1+sample()*2);
    }
    c.restore();
  }
  c.fillStyle='#a35e4d';c.fill(track);
  c.save();c.clip(track);c.strokeStyle='#d3b5a0';
  for(const width of [48,38,28,18,8]){
    c.lineWidth=width+.7;c.stroke(track);c.lineWidth=width-.7;c.strokeStyle='#a46050';c.stroke(track);c.strokeStyle='#d3b5a0';
  }
  c.restore();
  c.save();c.clip(inner);c.fillStyle='#548259';c.fill(inner);
  c.translate(390,382);c.rotate(-.056);
  for(let i=-8;i<9;i++){c.fillStyle=i%2?'#5c865d':'#55815a';c.fillRect(i*36,-190,36,380);}
  c.strokeStyle='#e2dfc8';c.lineWidth=1.1;c.strokeRect(-201,-113,402,226);
  c.beginPath();c.moveTo(0,-113);c.lineTo(0,113);c.stroke();
  c.beginPath();c.arc(0,0,36.6,0,Math.PI*2);c.stroke();
  for(const side of [-1,1]){
    c.strokeRect(side*201,-72,-side*60,144);
    c.strokeRect(side*201,-36,-side*22,72);
  }
  c.restore();
  return canvas;
}

export function fieldFurniture(ground,spec){
  const b=new Builder(), pipe=rgb(0xd4d8ce), fence=rgb(0x5e6964);
  // The nets stand at opposite ends of the striped pitch.
  for(const side of [-1,1]){
    const xy=(along,across)=>world(390+.9984*along+.05597*across,382-.05597*along+.9984*across);
    const v=(offset,height,back=0)=>{const [x,z]=xy(side*(201+back),offset*4);return [x,ground(x,z)+.09+height,z];};
    for(const post of [-3.66,3.66]){
      b.rod(v(post,0),v(post,2.44),.062,pipe,8);b.rod(v(post,2.44),v(post,.05,7),.035,pipe,5);
    }
    b.rod(v(-3.66,2.44),v(3.66,2.44),.062,pipe,8);
    for(let j=-3.6;j<=3.6;j+=.28)b.rod(v(j,2.42),v(j,.06,7),.012,pipe,3);
    for(let j=1;j<8;j++)b.rod(v(-3.66,2.44*(1-j/8),7*j/8),v(3.66,2.44*(1-j/8),7*j/8),.012,pipe,3);
  }
  // This shallow gable and its two rows of vents are visible in the campus aerial.
  const roofY=fieldRoofHeight(ground);
  const house=(u,v,h)=>{
    const [nw,ne,,sw]=athleticsRoof;
    return [nw[0]+(ne[0]-nw[0])*u+(sw[0]-nw[0])*v,roofY+h,nw[1]+(ne[1]-nw[1])*u+(sw[1]-nw[1])*v];
  };
  const panel=(v0,v1,h0,h1,color)=>b.quad(house(0,v0,h0),house(0,v1,h1),house(1,v1,h1),house(1,v0,h0),color);
  const siding=rgb(0xc7bea7),roof=rgb(0x5a746f),edge=rgb(0x6d8079);
  const corn=athleticsRoof.map(([x,z])=>[x,roofY,z]);
  for(let i=0;i<4;i++){
    const a=corn[i],d=corn[(i+1)%4];
    b.quad(a,d,[d[0],ground(d[0],d[2])-.18,d[2]],[a[0],ground(a[0],a[2])-.18,a[2]],siding);
  }
  panel(0,.5,0,.64,roof);panel(.5,1,.64,0,edge);
  for(const u of [0,1])b.triFacing(house(u,0,0),house(u,.5,.64),house(u,1,0),edge,[2*u-1,0,0]);
  for(let i=1;i<26;i++){
    b.rod(house(i/26,0,.012),house(i/26,.5,.652),.018,edge,4);
    b.rod(house(i/26,.5,.652),house(i/26,1,.012),.018,roof,4);
  }
  for(const v of [.20,.74])for(let i=1;i<=5;i++){
    const h=.64*(1-2*Math.abs(v-.5))+.12;
    b.rod(house(i/6,v-.064,h),house(i/6,v+.064,h),.18,rgb(0xb5c3b9),6);
  }
  // North-side stepped spectator seats face south. Keep aisles between banks.
  for(const start of [285,373,461]){
    for(let row=0;row<5;row++){
      const v=197-row*2.8;
      const [x,z]=world(start,v-(start-260)*.06);
      const [ex,ez]=world(start+77,v-(start+77-260)*.06);
      const level=ground(x,z)+.25+row*.24;
      b.beam(x,level,z,ex,level,ez,.47,.10,rgb(row%2?0xb9b6a7:0xc6c1b1));
      if(row===4)for(const t of [0,.5,1]){
        const px=x+t*(ex-x),pz=z+t*(ez-z);
        b.cylinder(px,ground(px,pz),pz,.064,level-ground(px,pz)+.69,fence,6);
      }
    }
  }
  // Perimeter rail along the Balboa bank, broken at the southeast access.
  const line=[world(197,575),world(273,580),world(462,582),world(601,581),world(637,577)];
  for(let j=1;j<line.length;j++){
    const [a,d]=[line[j-1],line[j]],n=Math.ceil(Math.hypot(a[0]-d[0],a[1]-d[1])/3);
    let prev;
    for(let i=0;i<=n;i++){
      const t=i/n,x=a[0]+t*(d[0]-a[0]),z=a[1]+t*(d[1]-a[1]),y=ground(x,z)+.08;
      b.cylinder(x,y,z,.045,1.75,fence,6);const top=[x,y+1.73,z];
      if(prev)b.rod(prev,top,.039,fence,5);prev=top;
    }
  }
  let state=3141;
  const random=()=>((state=Math.imul(state,1664525)+1013904223|0)>>>0)/4294967296;
  const foliage=[0x536838,0x677942,0x445e3b,0x798448,0x576f48].map(rgb);
  for(const {ring} of spec.areas){
    const xs=ring.map(p=>p[0]),zs=ring.map(p=>p[1]),xmin=Math.min(...xs),zmin=Math.min(...zs);
    for(let i=0;i<135;i++){
      const x=xmin+(Math.max(...xs)-xmin)*random(),z=zmin+(Math.max(...zs)-zmin)*random();
      if(!pointInPolygon(x,z,ring))continue;
      const r=.43+random()*.69,y=ground(x,z)+.30*r;
      for(let j=0;j<3;j++)b.ball(x+(random()-.5)*r,y+random()*.22,z+(random()-.5)*r,r*(.55+.34*random()),foliage[Math.floor(random()*foliage.length)],.7,1);
    }
  }
  const mesh=new T.Mesh(b.geometry(),new T.MeshStandardMaterial({vertexColors:true,roughness:.93}));
  mesh.name='Washington High field goals, fence and planting';mesh.receiveShadow=true;return mesh;
}
