// Portwalk elevation. The first pair of ticket windows, broad western pier,
// paired portal rhythm and steel fixtures follow the Fastily (2024) elevation
// and Sarah Stierch's August 2025 close view. Bay spacing and heights are estimated.
import { rgb, resample, offsetLine } from './geometry.mjs';
import { COVE_EDGE, PORTWALK_Y, OUTFIELD_WALL } from './plan.mjs';
import { graphicFace } from './graphics.js';

const IRON=rgb(0x243638), SASH=rgb(0x42585a), CREAM=rgb(0xc9c0ae);
const REVEAL=rgb(0xa99e8a), SOFFIT=rgb(0x68645a), JOINT=rgb(0x8b8579);
const WHITE=[1,1,1], PORTALS=28;
const quadUV=[[0,0],[1,0],[1,1],[0,1]];

function surface(builder,tile,corners,color=WHITE,uv=quadUV) {
  const x=tile%2*.5,y=tile<2?.5:0;
  builder.quad(...corners,color,uv.map(([u,v])=>[x+.004+u*.492,y+.004+v*.492]));
}

function lamp(detail,fixtures,P,s,y) {
  // Bent tube, pressed shade and frosted lens; their undersides show from the Portwalk.
  const arm=[[.035,-.52],[.14,-.52],[.22,.02],[.47,.155],[1.01,.155],[1.08,.049]];
  for(let k=1;k<arm.length;k++){
    const [a,h]=arm[k-1], [b,j]=arm[k];
    const strip=[P(s,a,y+h-.027),P(s,b,y+j-.027),P(s,b,y+j+.027),P(s,a,y+h+.027)];
    detail.steel.quad(...strip,IRON);detail.steel.quad(...strip.toReversed(),IRON);
  }
  const [x,,z]=P(s,1.08,y);
  fixtures.steel.cylinder(x,z,.38,.088,y-.18,y+.07,8,IRON,false);
  fixtures.lamp.cylinder(x,z,.255,.32,y-.215,y-.177,8,rgb(0xded9c3),false);

}

export function buildCoveArcade(out,detail,a,b,top) {
  const dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz),tx=dx/len,tz=dz/len;
  const P=(s,d,y)=>[a[0]+tx*s-tz*d,y,a[1]+tz*s+tx*d];
  const quad=(l,r,y0,y1,d)=>[P(l,d,y0),P(r,d,y0),P(r,d,y1),P(l,d,y1)];
  const face=(buf,l,r,y0,y1,d,color)=>buf.quad(...quad(l,r,y0,y1,d),color);
  const base=PORTWALK_Y, spring=base+4.94,rise=1.16;
  const end=.75, solidPier=3.6,pitch=(len-2*end-solidPier)/PORTALS;
  const pilaster=(s,width)=>{
    const l=s-width*.5, r=s+width*.5;
    surface(out.coveSurface,3,quad(l,r,base-.28,top,.049));
    face(out.solid,l,r,base-.1,base+.18,.065,REVEAL);
    for(const y of [base+1.35,spring+.40,top-.48])face(out.solid,l,r,y,y+.027,.064,JOINT);
  };
  pilaster(end*.5,end);pilaster(len-end*.5,end);
  for(let j=0;j<PORTALS;j++){
    const bayL=end+j*pitch+(j>=2?solidPier:0), bayR=bayL+pitch;
    if(j===2)pilaster(bayL-solidPier*.5,solidPier);
    // Two window bays share a narrow pier, then a broader joint between pairs.
    const leftMargin=j%2?.43:.95, rightMargin=j%2?.95:.43;
    const l=bayL+leftMargin,r=bayR-rightMargin,c=(l+r)/2,half=(r-l)/2;
    const recess=.52,station=c/len;
    const isViewingBay=station>.42&&station<.62;
    surface(out.coveSurface,3,quad(bayL,l,base-.3,top,0));
    surface(out.coveSurface,3,quad(r,bayR,base-.3,top,0));
    face(out.solid,bayL,bayL+.025,base+.17,top-.17,.015,JOINT);
    for(const y of [base+1.35,spring+.40]){
      face(out.solid,bayL,l,y,y+.026,.013,JOINT);
      face(out.solid,r,bayR,y,y+.026,.013,JOINT);
    }
    const arch=Array.from({length:11},(_,k)=>{
      const theta=Math.PI*k/10;
      return [c-half*Math.cos(theta),spring+rise*Math.sin(theta)];
    });
    for(let k=1;k<arch.length;k++){
      const [x0,y0]=arch[k-1],[x1,y1]=arch[k];
      surface(out.coveSurface,3,[P(x0,0,y0),P(x1,0,y1),P(x1,0,top),P(x0,0,top)],WHITE,
        [[(x0-l)/(r-l),(y0-spring)/(top-spring)],[(x1-l)/(r-l),(y1-spring)/(top-spring)],[(x1-l)/(r-l),1],[(x0-l)/(r-l),1]]);
      out.solid.quad(P(x1,0,y1),P(x0,0,y0),P(x0,-recess,y0),P(x1,-recess,y1),SOFFIT);
      out.steel.quad(P(x0,-recess,spring-.02),P(x1,-recess,spring-.02),P(x1,-recess,y1),P(x0,-recess,y0),IRON);
    }
    out.solid.quad(P(l,0,base),P(l,-recess,base),P(l,-recess,spring),P(l,0,spring),REVEAL);
    out.solid.quad(P(r,-recess,base),P(r,0,base),P(r,0,spring),P(r,-recess,spring),REVEAL);
    // Deep separate louvers sweep through the fanlight, shortening towards the crown.
    for(let k=1;k<=6;k++){
      const h=k*rise/7.4,span=half*Math.sqrt(1-(h/rise)**2);
      out.steel.quad(P(c-span,-recess+.11,spring+h-.049),P(c+span,-recess+.11,spring+h-.049),
        P(c+span,-recess+.04,spring+h+.017),P(c-span,-recess+.04,spring+h+.017),SASH);
    }
    face(out.steel,l,r,spring-.04,spring+.10,-recess+.17,IRON);
    if(isViewingBay){
      // A child-height screen looks through to the brick arches on the field side.
      for(let k=0;k<16;k++){
        const s=l+(r-l)*(k+.5)/16;
        face(out.steel,s-.025,s+.025,base+.15,spring,-.37,SASH);
      }
      for(const y of [base+.16,base+1.02,base+2.62,spring-.17])face(out.steel,l,r,y,y+.074,-.34,IRON);
    }else{
      surface(out.coveSurface,j%4===1?0:1,quad(l,r,base+.05,spring-.03,-recess));
      const y=base+1.35;
      out.steel.quad(P(l,-recess+.07,y),P(r,-recess+.07,y),P(r,-recess+.32,y),P(l,-recess+.32,y),SASH);
      face(out.steel,l,r,y-.11,y,-recess+.32,IRON);
      face(out.steel,c-.044,c+.044,base+.10,spring,-recess+.11,IRON);
    }
    // The brackets are attached to the wall, above the flags, not to freestanding lamp poles.
    const bracket=bayL+leftMargin*.47;
    lamp(detail,out,P,bracket,spring+1.33);
    if(j%2===0){
      const y=spring-.20,depth=1.02;
      const panel=[P(bracket,.08,y-1.58),P(bracket,depth,y-1.58),P(bracket,depth,y),P(bracket,.08,y)];
      graphicFace(out.graphics,'banner',panel);graphicFace(out.graphics,'banner',panel.toReversed());
      for(const h of [y+.04,y-1.58])detail.steel.beam(P(bracket,.035,h),P(bracket,depth+.13,h),.047,IRON);
    }
  }
  face(out.solid,0,len,top-.18,top+.055,.12,CREAM);
  out.solid.quad(P(0,.12,top+.055),P(len,.12,top+.055),P(len,-.4,top+.055),P(0,-.4,top+.055),CREAM);
  // From the waterside the viewer sees the BACK of the right-field wall,
  // through the recessed corridor. The field-facing masonry is one-sided.
  const fieldA=OUTFIELD_WALL.at(-1),fieldB=OUTFIELD_WALL.at(-2);
  const fx=fieldB[0]-fieldA[0],fz=fieldB[1]-fieldA[1],wallLength=Math.hypot(fx,fz);
  const inner=(s,d,y)=>[fieldA[0]+(s*fx-d*fz)/wallLength,y,fieldA[1]+(s*fz+d*fx)/wallLength];
  const innerStreet=top-8.6, rfTop=innerStreet+7.32;
  for(let j=0;j<5;j++){
    const pitch=wallLength/5,mid=(j+.5)*pitch,half=1.8;
    const face=(l,r,b,t)=>out.solid.quad(inner(l,.97,b),inner(r,.97,b),inner(r,.97,t),inner(l,.97,t),SOFFIT);
    face(j*pitch,mid-half,innerStreet-.4,rfTop);
    face(mid+half,(j+1)*pitch,innerStreet-.4,rfTop);
    face(mid-half,mid+half,innerStreet-.4,innerStreet+.5);
    for(let k=0;k<10;k++){
      const rim=i=>[mid-half*Math.cos(i*Math.PI/10),innerStreet+2.6+half*Math.sin(i*Math.PI/10)];
      const [l,yl]=rim(k),[r,yr]=rim(k+1);
      out.solid.quad(inner(l,.97,yl),inner(r,.97,yr),inner(r,.97,rfTop),inner(l,.97,rfTop),SOFFIT);
    }
    out.solid.quad(inner(j*pitch,.97,rfTop),inner((j+1)*pitch,.97,rfTop),inner((j+1)*pitch,10.6,rfTop),inner(j*pitch,10.6,rfTop),SOFFIT);
  }
  const edge=resample(COVE_EDGE,2.4), lip=offsetLine(edge,.6);
  for(let i=0;i+1<lip.length;i++){
    const [x,z]=lip[i],[xx,zz]=lip[i+1];
    const u=i%4/4;
    surface(out.coveSurface,2,[[x,base-1.3,z],[xx,base-1.3,zz],[xx,base+.1,zz],[x,base+.1,z]],WHITE,
      [[u,0],[u+.25,0],[u+.25,1],[u,1]]);
  }
  return {portals:PORTALS};
}
