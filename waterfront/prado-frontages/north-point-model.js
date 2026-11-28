import { rgb } from '../marina-landmarks/geometry.js';
import { panel, solid, pitched } from '../marina-houses/model.js';

const trimGlass=rgb('#e1ded4'),glass=rgb('#26363e'),reflectedGlass=rgb('#34474e');
const iron=rgb('#282b29'),reveal=rgb('#464039'),doorPanel=rgb('#494740');

// The shared solid helper leaves undersides open. Balconies and eaves are visible from below.
function soffit(builder,f,a,b,y,back,front,color) {
  builder.quadFacing(f.point(a,y,back),f.point(b,y,back),f.point(b,y,front),f.point(a,y,front),color,[0,-1,0]);
}

function sash(kit,f,x,y,width,height,depth,divisions,lowerLight=0) {
  const left=x-width/2,right=x+width/2;
  solid(kit.matte,f,left-.047,right+.047,y-.06,y+height+.06,depth,depth+.055,trimGlass);
  const start=kit.glass.triangles, bottom=y+lowerLight*height;
  panel(kit.glass,f,left+.019,right-.019,y+.018,y+height-.018,glass,depth+.065);
  if(lowerLight)panel(kit.glass,f,left+.019,right-.019,y+.018,bottom,reflectedGlass,depth+.071);
  kit.glass.recordRoom?.(start,f.point(x,y+height*.5,depth));
  for(const fraction of divisions){
    const at=left+width*fraction;
    panel(kit.matte,f,at-.023,at+.023,lowerLight>.2?bottom:y,y+height,trimGlass,depth+.087);
  }
  if(lowerLight)panel(kit.matte,f,left,right,bottom-.028,bottom+.028,trimGlass,depth+.087);
}

function balcony(kit,f,left,right,y,back,depth,railHeight) {
  const front=back+depth, width=right-left;
  const rod=(x,y,z,u,v,d,r=.022)=>kit.metal.rod(f.point(x,y,z),f.point(u,v,d),r,iron,5);
  solid(kit.metal,f,left-.03,right+.03,y-.085,y,front-.055,front+.03,iron);
  for(const height of [.12,railHeight]){
    rod(left,y+height,front,right,y+height,front);
    for(const at of [left,right])rod(at,y+height,back,at,y+height,front);
  }
  for(const at of [left,right]){
    rod(at,y,front,at,y+railHeight,front,.026);
    rod(at,y-.28,back,at,y-.035,front-.07,.026);
    solid(kit.metal,f,at-.028,at+.028,y-.07,y,back,front,iron);
  }
  const bays=Math.max(2,Math.round(width/.73));
  for(let i=0;i<bays;i++){
    const u=left+width*i/bays,v=u+width/bays;
    if(i)rod(u,y,front,u,y+railHeight,front,.016);
    rod(u+.04,y+railHeight-.07,front,(u+v)*.5,y+.19,front,.011);
    rod((u+v)*.5,y+.19,front,v-.04,y+railHeight-.07,front,.011);
  }
  for(let x=left+.11;x<right;x+=.175)
    solid(kit.metal,f,x-.023,x+.023,y-.045,y,back,front,iron);
}

// The masonry in front of the inset door continues down both jambs and around the segmental head.
function archedReveal(kit,f,a,b,spring,rise,top,front,c) {
  const profile=[[a,spring],[a+(b-a)*.048,spring+.63*rise],[a+(b-a)*.16,spring+.91*rise],
    [a+(b-a)*.5,spring+rise],[b-(b-a)*.16,spring+.91*rise],[b-(b-a)*.048,spring+.63*rise],[b,spring]];
  for(let i=1;i<profile.length;i++){
    const [l,lh]=profile[i-1],[r,rh]=profile[i];
    kit.matte.quadFacing(f.point(l,lh,front),f.point(r,rh,front),f.point(r,top,front),f.point(l,top,front),c.wall,f.normal);
    kit.matte.quadFacing(f.point(l,lh,.025),f.point(r,rh,.025),f.point(r,rh,front),f.point(l,lh,front),reveal,[0,-1,0]);
  }
}

export function northPointGable(shell,kit,lot,f,c) {
  const w=lot.width,base=2.72,edge=lot.height-1.50;
  const bayLeft=.018*w,bayRight=.485*w,peak=(bayLeft+bayRight)/2;
  const wall=.24,bay=.82;
  const bayFace={...f,point:(u,y,d=0)=>f.point(u,y,d+bay)};
  solid(shell.matte,f,0,w,base,edge,-.03,wall,c.wall);
  solid(shell.matte,f,bayLeft,bayRight,base,edge+.04,wall,bay,c.wall);
  solid(shell.matte,f,0,w,base-.10,base+.045,0,wall+.055,c.trim);
  solid(shell.matte,f,bayLeft-.03,bayRight+.03,base-.10,base+.045,wall,bay+.07,c.trim);
  solid(shell.matte,f,bayRight,w,edge-.03,edge+.03,wall-.12,wall+.11,c.trim);
  pitched(shell,lot,f,{...c,tile:c.roof},edge,.65,w,0);
  shell.matte.extrude([[bayLeft,edge],[bayRight,edge],[peak,edge+1.39]],
    (u,y,t)=>f.point(u,y,-1.62+(1.62+bay)*t),c.roof,{capColor:c.wall});
  soffit(shell.matte,f,bayRight,w,edge-.03,wall-.12,wall+.11,c.trim);
  soffit(shell.matte,f,bayLeft-.03,bayRight+.03,base-.10,0,bay+.07,c.trim);
  for(const [a,b,h1,h2] of [[bayLeft,peak,edge,edge+1.39],[peak,bayRight,edge+1.39,edge]])
    kit.matte.rod(bayFace.point(a,h1,.032),bayFace.point(b,h2,.032),.054,c.trim,6);
  panel(kit.matte,bayFace,peak-.21,peak+.21,edge+.16,edge+.77,c.trim,.027);
  panel(kit.matte,bayFace,peak-.16,peak+.16,edge+.20,edge+.72,reveal,.045);
  for(let i=0;i<7;i++)panel(kit.matte,bayFace,peak-.16,peak+.16,edge+.23+i*.065,edge+.25+i*.065,c.trim,.057);

  const storey=(edge-base)/2, leftWindow=w*.746;
  for(let i=0;i<2;i++){
    const sill=base+.37+i*storey, height=storey*.77;
    sash(kit,f,leftWindow,sill,w*.235,height,wall,[.5],0);
    balcony(kit,f,leftWindow-w*.14,leftWindow+w*.14,sill-.07,wall+.08,.40,.67);
    sash(kit,f,peak,sill,w*.35,height,bay,i===0?[.23,.77]:[.5],i===0?.18:.22);
  }
  const middle=base+storey;
  panel(kit.matte,bayFace,peak-w*.165,peak+w*.165,middle-.28,middle+.12,c.trim,.035);

  const entry=[w*.095,w*.385],garage=[w*.46,w*.90],front=.68;
  for(const [a,b] of [[0,entry[0]],[entry[1],garage[0]],[garage[1],w]])
    solid(kit.matte,f,a,b,0,base,-.015,front,c.wall);
  const spring=2.14;
  for(const [a,b] of [entry,garage])archedReveal(kit,f,a,b,spring,.27,base,front,c);
  panel(kit.matte,f,...entry,.025,base,reveal,.032);
  panel(kit.matte,f,entry[0]+.11,entry[1]-.11,.035,2.25,rgb('#302d28'),.05);
  solid(kit.matte,f,entry[0],entry[1],.01,.06,.018,front+.07,c.base);
  panel(kit.matte,f,...garage,.025,base,rgb('#a29682'),.09);
  const [a,b]=garage;
  for(let row=0;row<5;row++)for(let col=0;col<3;col++){
    const x=a+.04+col*(b-a-.08)/3,y=.07+row*.463;
    panel(kit.matte,f,x+.035,x+(b-a-.08)/3-.035,y,y+.365,doorPanel,.112);
  }
  // Low clipped shrubs flank the two openings in the 2021 view.
  for(const position of [.045,.95]){
    const [x,y,z]=f.point(position*w,0,front+.33);
    solid(kit.matte,f,(position-.05)*w,(position+.05)*w,.02,.20,front-.1,front+.70,rgb('#48453b'));
    kit.matte.ball(x,y+.51,z,.49,rgb('#435139'),1.02,2);
  }
}

export function northPointBalconies(shell,kit,lot,f,c) {
  const w=lot.width,base=2.65,edge=lot.height-.23,front=.84;
  for(const [a,b] of [[0,.057*w],[w*.945,w]])
    solid(shell.matte,f,a,b,0,edge,-.05,front,c.wall);
  for(let i=0;i<2;i++){
    const y=base+i*(edge-base)/2,high=(edge-base)/2;
    solid(shell.matte,f,0,w,y-.17,y,-.05,front,iron);
    soffit(shell.matte,f,0,w,y-.17,-.05,front,reveal);
    for(const x of [.28,.76])sash(kit,f,w*x,y+.04,w*.20,high*.66,.04,[.5]);
    balcony(kit,f,w*.05,w*.95,y,front-.12,.12,.90);
    for(const x of [.33,.67])
      solid(kit.matte,f,w*x-.027,w*x+.027,y,y+high,.78,.84,c.trim);
  }
  solid(shell.matte,f,0,w,edge-.11,edge+.14,-.24,front+.16,c.trim,c.roof);
  soffit(shell.matte,f,0,w,edge-.11,-.24,front+.16,reveal);
  for(const [a,b] of [[w*.045,w*.35],[w*.405,w*.715]])
    solid(kit.matte,f,a,b,.02,2.29,.015,.085,rgb('#c6c4bd'));
  for(const a of [.012,.36,.73,.95])
    solid(kit.matte,f,w*a,w*a+.23,0,base,-.02,front,rgb('#916959'));
  panel(kit.matte,f,w*.77,w*.94,.02,2.42,reveal,.055);
}

export function northPointShutters(shell,kit,lot,f,c) {
  const w=lot.width,base=2.70,top=lot.height-.25,mid=base+(top-base)/2;
  const right=w*.32,bay=w*.46;
  solid(shell.matte,f,.04*w,.59*w,base,mid,0,.55,c.wall);
  solid(shell.matte,f,0,w,mid,top,0,.73,c.wall);
  for(let y=mid+.10;y<top;y+=.18)
    panel(kit.matte,f,.01,w-.01,y,y+.021,rgb('#c1beb4'),.736);
  solid(shell.matte,f,0,w,top-.055,top+.18,-.09,.89,c.trim,c.roof);
  soffit(shell.matte,f,0,w,top-.055,-.09,.89,c.trim);
  soffit(shell.matte,f,0,w,mid,0,.73,c.trim);
  for(const u of [w*.26,w*.72]){
    sash(kit,f,u,mid+.54,w*.22,(top-mid)*.65,.75,[.5]);
    for(const side of [-1,1]){
      const center=u+side*.148*w;
      panel(kit.matte,f,center-w*.036,center+w*.036,mid+.54,mid+.54+(top-mid)*.65,iron,.81);
    }
  }
  sash(kit,f,right,base+.32,bay,(mid-base)*.66,.55,[.20,.80],.04);
  const circle=f.point(.79*w,mid-.58,.06);
  for(let i=0;i<16;i++){
    const pt=n=>f.point(.79*w+.27*Math.cos(n*Math.PI/8),mid-.58+.27*Math.sin(n*Math.PI/8),.06);
    kit.glass.triFacing(circle,pt(i),pt(i+1),glass,f.normal);
  }
  panel(kit.matte,f,.115*w,.54*w,.03,2.23,iron,.08);
  panel(kit.matte,f,.70*w,.89*w,.03,2.40,reveal,.08);
}
