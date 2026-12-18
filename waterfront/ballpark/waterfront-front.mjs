// Brick piers, deep entry portals and upper club glazing at the Third Street end.
import { rgb } from './geometry.mjs';
import { ODOUL_GATE } from './plan.mjs';
import { facade } from './facade.mjs';
import { graphicFace } from './graphics.js';

const IRON=rgb(0x293b38), EDGE=rgb(0x52665d), LIMESTONE=rgb(0xac9f88);
const GLAZING=[0x324b52,0x496164,0x405952,0x576e71].map(rgb);

function wallFrame(a,b) {
  const dx=b[0]-a[0], dz=b[1]-a[1], length=Math.hypot(dx,dz), tx=dx/length,tz=dz/length;
  return {length,point:(s,d,y)=>[a[0]+tx*s-tz*d,y,a[1]+tz*s+tx*d]};
}

export function gateFront(out,a,b,street,base,y0,gate) {
  const {length,point:P}=wallFrame(a,b);
  const face=(builder,l,r,bottom,top,d,color)=>builder.quad(P(l,d,bottom),P(r,d,bottom),P(r,d,top),P(l,d,top),color);
  if(length<3.9){
    facade(out,a,b,{base,top:street+10.2,street,tiers:[],bay:8,plinth:1,cornice:.35});
    return;
  }
  const platform=street+10.2, pitch=length/Math.max(1,Math.round(length/6.5));
  facade(out,a,b,{base,top:platform,street,bay:pitch,pier:1.17,plinth:.21,cornice:.39,depth:1.5,
    tiers:[{kind:'rect',sill:0,spring:0,rise:6.1,width:pitch-.9,mullions:[4,3],recess:rgb(0x354640)}]});
  const squares=Math.max(1,Math.round(length/3));
  for(let i=0;i<squares;i++){
    const l=i*length/squares,r=(i+1)*length/squares;
    out.steel.beam(P(l,-.58,platform),P(l,-.58,y0+20.75),.19,IRON);
    for(let tier=0;tier<2;tier++){
      if(gate && i < squares*.68)continue;
      const y=platform+1.22+tier*3.70;
      for(let row=0;row<2;row++)for(let col=0;col<2;col++){
        const start=l+(r-l)*col*.5;
        face(out.glass,start+.062,start+(r-l)*.5-.045,y+1.69*row,y+1.69*(row+1)-.07,-.8,GLAZING[(i+row+tier+col)%4]);
      }
      out.steel.beam(P(l,-.59,y+1.63),P(r,-.59,y+1.63),.091,IRON);
      out.steel.beam(P((l+r)/2,-.64,y),P((l+r)/2,-.64,y+3.37),.098,IRON);
      face(out.steel,l,r,y-.27,y+.07,-.57,IRON);
    }
  }
  face(out.steel,0,length,platform+.10,platform+1.02,.47,IRON);
  face(out.steel,0,length,y0+20.13,y0+20.81,.02,IRON);
  if(gate) {
    const middle=length*.5;
    const extent=Math.min(length*.44,6.5);
    const lower=street+6.04,upper=lower+1.42;
    face(out.steel,middle-extent-.15,middle+extent+.15,lower-.14,upper+.14,.72,IRON);
    graphicFace(out.graphics,'gate',[P(middle-extent,.79,lower),P(middle+extent,.79,lower),P(middle+extent,.79,upper),P(middle-extent,.79,upper)]);
    for(const s of [middle-extent,middle+extent])out.steel.beam(P(s,.0,upper+.29),P(s,.68,upper),.13,EDGE);
    // The ticket portal sits behind an industrial steel awning.
    out.steel.quad(P(middle-extent-1,-.09,lower-.40),P(middle-extent-1,2.7,lower-.63),P(middle+extent+1,2.7,lower-.63),P(middle+extent+1,-.09,lower-.40),EDGE);
    out.steel.beam(P(middle-extent-1,2.64,lower-.66),P(middle+extent+1,2.64,lower-.66),.17,IRON);
    for(let s=middle-extent;s<=middle+extent;s+=2.6)out.steel.beam(P(s,.02,upper+.37),P(s,2.65,lower-.68),.12,IRON);
  }
}

export function coveFurnishings(out,a,b,y0,top) {
  const {length,point:P}=wallFrame(a,b);
  // A parapet walkway with posts and flag sockets is visible against the near seating.
  for(let p=0;p<length;p+=3.2)out.steel.beam(P(p,-.42,top),P(p,-.42,top+1.12),.065,IRON);
  for(const h of [.46,1.10])out.steel.beam(P(0,-.42,top+h),P(length,-.42,top+h),.085,IRON);
  const positions=[.43,.56,.69,.76,.83,.91];
  for(const [i,frac] of positions.entries()){
    const s=length*frac, t=top+7.6+(i%2)*.85;
    out.steel.beam(P(s,-1.7,top),P(s,-1.7,t),.11,LIMESTONE);
    const flagColor=rgb([0xf3d5b0,0xc36139,0x48534c,0xe2be7e,0xb54f38,0xe1ceaa][i]);
    const cloth=(c,v)=>P(s+c,-1.7+.24*Math.sin(c*2),t-.14+v-.22*c);
    for(let j=0;j<3;j++){
      const l=j*.82,r=(j+1)*.82,quad=[cloth(l,-1.03),cloth(r,-1.03),cloth(r,0),cloth(l,0)];
      out.steel.quad(...quad,flagColor);out.steel.quad(...quad.toReversed(),flagColor);
    }
  }
}

// An original game-day poster hangs from the glass-and-steel grandstand end above the Portwalk.
export function endPavilion(out,frontA,frontB,y0){
  const {length,point:P}=wallFrame(frontA,frontB);
  const s=length*.46,left=s-3.2,right=s+3.2;
  out.steel.beam(P(left,-.07,y0+10),P(left,-.07,y0+24.9),.20,IRON);
  out.steel.beam(P(right,-.07,y0+10),P(right,-.07,y0+24.9),.20,IRON);
  const panel=[P(left,.20,y0+13.3),P(right,.20,y0+13.3),P(right,.20,y0+24.7),P(left,.20,y0+24.7)];
  graphicFace(out.graphics,'poster',panel);
  for(let i=0;i<4;i++)out.steel.beam(panel[i],panel[(i+1)%4],.115,EDGE);
}

// Lefty O'Doul Plaza faces the bridge. Its gate is a freestanding iron arch, with
// an awards wall on the left and a glazed hospitality pavilion behind the right end.
export function odoulEntrance(out,a,b,street){
  const {length,point:P}=wallFrame(a,b);
  const gateCenter=length*ODOUL_GATE.centerFraction,gateHalf=ODOUL_GATE.halfWidth;
  const offset=ODOUL_GATE.setback, color=rgb(0x243631), height=street+6.1;
  const plateau = s=>height+1.42*(1-((s-gateCenter)/gateHalf)**2);
  for(const side of [-1,1]){
    const s=gateCenter+gateHalf*side;
    out.steel.beam(P(s,offset,street),P(s,offset,plateau(s)+.22),.34,color);
    out.steel.beam(P(s,offset+.12,street+.3),P(s,offset+.12,street+2.1),.4,EDGE);
  }
  out.steel.beam(P(gateCenter-gateHalf,offset,height-2.1),P(gateCenter+gateHalf,offset,height-2.1),.29,color);
  out.steel.beam(P(gateCenter-gateHalf,offset,height-.03),P(gateCenter+gateHalf,offset,height-.03),.21,color);
  for(let i=0;i<20;i++){
    const l=gateCenter-gateHalf+2*gateHalf*i/20,r=l+2*gateHalf/20;
    const lowL=plateau(l),lowR=plateau(r);
    out.steel.beam(P(l,offset,lowL),P(r,offset,lowR),.24,color);
    // Existing transparent marquee texture, cropped only to its ink bounds.
    const u0=.03+.94*i/20,u1=.03+.94*(i+1)/20;
    out.sign.quad(P(l,offset+.04,lowL+.05),P(r,offset+.04,lowR+.05),P(r,offset+.04,lowR+2.24),P(l,offset+.04,lowL+2.24),[1,1,1],[[u0,0],[u1,0],[u1,1],[u0,1]]);
    if(i%4===0)out.steel.beam(P(l,offset,height-2.1),P(l,offset,lowL),.13,color);
  }
  const posterWidth=3.1, wallStart=.02*length, wallEnd=gateCenter-gateHalf-.7;
  out.solid.quad(P(wallStart,.28,street+3.0),P(wallEnd,.28,street+3.0),P(wallEnd,.28,street+9.64),P(wallStart,.28,street+9.64),rgb(0xb6aa93));
  for(let s=wallStart+.6;s+posterWidth<wallEnd;s+=posterWidth+.48){
    graphicFace(out.graphics,'awards',[P(s,.36,street+3.97),P(s+posterWidth,.36,street+3.97),P(s+posterWidth,.36,street+9.1),P(s,.36,street+9.1)]);
  }
  for(let s=gateCenter-gateHalf-.4;s<=gateCenter+gateHalf+1.6;s+=.32){
    out.steel.beam(P(s,offset-.2,street+.24),P(s,offset-.2,street+2.47),.065,color);
  }
  for(const h of [.31,2.28])out.steel.beam(P(gateCenter-gateHalf-.48,offset-.2,street+h),P(gateCenter+gateHalf+1.65,offset-.2,street+h),.095,color);
}
