// S85, west front of the Central Embarcadero Piers. The National Register
// identifies this as the public passway leading to the Passenger Waiting Room.
import { PIER_HALF_PASSAGE, passageExitDepth, passageFloorY, passageDockStart, PIER_HALF_GUARD, PIER_HALF_GUARD_HEIGHT } from './pier-half-passage-profile.mjs';

const lime=[.95,.925,.852], limestone=[.97,.934,.843], shadowStone=[.67,.633,.537];
const timber=[.077,.090,.071], weatheredWood=[.167,.159,.117];
const halfArchSpring=5.20, archRise=.54;
export const passwayHead=5.14;

// Retain the original rear wall outside the passway, including upper offices.
// Intersect the two surveyed jamb stations with the original municipal edge.
export function addPierHalfRearOpening(builder, a, end, station, ground, color) {
  const {left,right}=PIER_HALF_PASSAGE;
  const sa=station(a),sb=station(end);
  if(Math.min(sa,sb)>left||Math.max(sa,sb)<right)return false;
  const at=(s,y)=>{const t=(s-sa)/(sb-sa);return [a[0]+(end[0]-a[0])*t,ground+y,a[1]+(end[1]-a[1])*t];};
  const strip=(from,to,b,t)=>builder.quad(at(from,b),at(to,b),at(to,t),at(from,t),color);
  const lo=sa<sb?left:right,hi=sa<sb?right:left;
  strip(sa,lo,0,10.15);strip(lo,hi,passwayHead,10.15);strip(hi,sb,0,10.15);
  return true;
}

export function addPierHalfPublicEntrance({p,builder:b,stucco=b,glass,floor=b,lighting,from,to,ground,groundAt}) {
  const {left:l,right:r,center,exitDepth}=PIER_HALF_PASSAGE;
  const radius=(r-l)/2, northSeam=79.63;
  const face=(target,l,r,lo,hi,d,color)=>
    target.quad(p(l,lo,d),p(r,lo,d),p(r,hi,d),p(l,hi,d),color);
  const wall=(l,r,lo,hi)=>{
    if(stucco!==b)face(b,l,r,lo,hi,-.105,shadowStone);
    face(stucco,l,r,lo,hi,0,lime);
  };
  function rim(l,r,lo,hi,back,front,col,target=b) {
    face(target,l,r,lo,hi,front,col);
    target.quad(p(l,hi,front),p(r,hi,front),p(r,hi,back),p(l,hi,back),col);
    target.quad(p(l,lo,back),p(r,lo,back),p(r,lo,front),p(l,lo,front),col);
    for(const x of [l,r])target.quad(p(x,lo,back),p(x,lo,front),p(x,hi,front),p(x,hi,back),col);
  }
  // Soot and spray fade up the lowest portion of the scored plaster. A small
  // change in the damp line across each stone avoids a painted grey stripe.
  function baseFoot(l,r,front,color) {
    const n=Math.ceil((r-l)/.44);
    for(let i=0;i<n;i++)for(const [y0,y1] of [[-.94,.14],[.14,.34],[.34,.72]]) {
      const x0=l+(r-l)*i/n,x1=l+(r-l)*(i+1)/n,base=stucco.c.length;
      face(stucco,x0,x1,y0,y1,front,color);
      for(const [i,[x,y]] of [[x0,y0],[x1,y0],[x1,y1],[x0,y0],[x1,y1],[x0,y1]].entries()){
        const k=Math.max(0,Math.min(1,(.49+.095*Math.sin(x*6.3)-y)/.58));
        for(let c=0;c<3;c++)stucco.c[base+3*i+c]*=1-k*[.52,.565,.59][c];
      }
    }
  }
  function litQuad(points,levels,cool=false) {
    if(!lighting)return;
    for(const i of [0,1,2,0,2,3]) {
      const k=levels[i];lighting.p.push(...points[i]);lighting.c.push(k,k*(cool?.81:.68),k*(cool?.59:.35));
    }
  }
  // Every side of the near reveal meets a true void. There is no display
  // plane or gate closing this historic opening to the public apron.
  const stoneWidth=.27,top=5.98;
  for(const [a,z] of [[from,l-stoneWidth],[r+stoneWidth,to]]) {
    wall(a,z,.72,top);
    baseFoot(a,z,0,lime);
    if(stucco!==b)face(b,a,z,-.94,.72,-.105,shadowStone);
  }
  const surface=(t,e,d)=>p(center+(radius+e)*Math.cos(t),halfArchSpring+(archRise+e)*Math.sin(t),d);
  const molding=[[stoneWidth,0],[stoneWidth,.075],[.17,.106],[.145,.149],[.07,.153],[.036,.115],[0,.115],[0,-.38]];
  for(let i=0;i<18;i++){
    const a=Math.PI*(1-i/18),c=Math.PI*(1-(i+1)/18),wallTop=p(0,top,0)[1];
    for(const [target,offset,d,col] of [[stucco,stoneWidth,0,lime],...(stucco===b?[]:[[b,.01,-.105,shadowStone]])]){
      const v=surface(a,offset,d),w=surface(c,offset,d);
      target.quad(v,w,[w[0],wallTop,w[2]],[v[0],wallTop,v[2]],col);
    }
    for(let j=1;j<molding.length;j++){
      const [wa,da]=molding[j-1],[wb,db]=molding[j];
      stucco.quad(surface(a,wa,da),surface(c,wa,da),surface(c,wb,db),surface(a,wb,db),j===7?shadowStone:limestone);
    }
    // Let the shallow segmental mouth step cleanly down into the hall soffit.
    const v=surface(a,0,-.38),w=surface(c,0,-.38);
    stucco.quad(v,w,[w[0],ground+passwayHead,w[2]],[v[0],ground+passwayHead,v[2]],shadowStone);
  }
  for(const [side,sign] of [[l,-1],[r,1]]){
    if(stucco!==b)face(b,Math.min(side+sign*.01,side+sign*stoneWidth),Math.max(side+sign*.01,side+sign*stoneWidth),-.94,top,-.105,shadowStone);
    for(let j=1;j<molding.length;j++){
      const [wa,da]=molding[j-1],[wb,db]=molding[j];
      const u=side+sign*wa,v=side+sign*wb,col=j===7?shadowStone:limestone;
      stucco.quad(p(u,-.94,da),p(v,-.94,db),p(v,halfArchSpring,db),p(u,halfArchSpring,da),col);
    }
  }

  // The municipal sidewalk reaches the threshold. The passage floor starts
  // precisely between the jambs and its interior end butts the existing quay.
  const cross=Array.from({length:5},(_,i)=>l+(r-l)*i/4);
  function floorPoint(s,d,h=0){return p(s,passageFloorY(s,d,groundAt)-ground+h,-d);}
  const depthRows=[[0,0],[1.20,0]];
  for(const d of [2.58,5.00,7.54,PIER_HALF_PASSAGE.innerWallDepth,10.38]) {
    if(d===PIER_HALF_PASSAGE.innerWallDepth){depthRows.push([d,0]);continue;}
    // A physically recessed contraction joint with exposed dark sealant
    // meets the bevels on both adjacent slabs. No coplanar overlays.
    depthRows.push([d-.019,0],[d,-.007],[d+.019,0]);
  }
  depthRows.push([null,0]);
  const floorStart=floor.p.length/3;
  const row=(stations,depth,offset)=>stations.map(s=>{
    const d=depth??passageDockStart(s);
    const centerLight=.51+.40*Math.max(0,1-d/4.8)+.27*Math.max(0,(d-8.5)/4.2);
    const edge=Math.min(1,Math.min(s-l,r-s)/.66);
    const tone=(.75+.25*edge)*centerLight*(.982+.018*Math.sin(s*3.6+d*.91));
    const col=offset<0?[.071,.067,.059]:[.361*tone,.352*tone,.321*tone];
    return {v:floorPoint(s,d,offset),col};
  });
  const tri=(a,c,e)=>{
    const i=floor.c.length;
    floor.tri(a.v,c.v,e.v,a.col);
    for(const [j,pt] of [a,c,e].entries())for(let k=0;k<3;k++)floor.c[i+j*3+k]=pt.col[k];
  };
  const seam=Array.from({length:13},(_,i)=>l+(r-l)*i/12);
  let previous=row(seam,...depthRows[0]),next=row(cross,...depthRows[1]);
  for(let i=0;i<4;i++){
    const a=3*i;
    tri(previous[a],previous[a+1],next[i]);tri(previous[a+1],next[i+1],next[i]);
    tri(previous[a+1],previous[a+2],next[i+1]);tri(previous[a+2],previous[a+3],next[i+1]);
  }
  for(const [d,h] of depthRows.slice(2)) {
    previous=next;next=row(cross,d,h);
    for(let i=0;i<4;i++){tri(previous[i],previous[i+1],next[i+1]);tri(previous[i],next[i+1],next[i]);}
  }
  if(floor!==b){
    const a=p(l,0,0),z=p(l,0,-1);
    (floor.runs??=[]).push({start:floorStart,end:floor.p.length/3,origin:[a[0],a[2]],axis:[z[0]-a[0],z[2]-a[2]]});
  }
  for(const side of [l,r]) {
    const ceiling=passwayHead,exit=passageExitDepth(side),endpoints=[.38,2.7,5.1,7.4,8.859,10.9,exit];
    for(let i=1;i<endpoints.length;i++) {
      const a=endpoints[i-1],end=endpoints[i];
      const tint=[.715,.673,.575],ii=stucco.c.length;
      stucco.quad(floorPoint(side,a),floorPoint(side,end),p(side,ceiling,-end),p(side,ceiling,-a),tint);
      for(const [n,[dd,isTop]] of [[a,0],[end,0],[end,1],[a,0],[end,1],[a,1]].entries()){
        const light=.62+.31*Math.max(0,1-dd/4)+.25*Math.max(0,(dd-8)/8);
        const tone=light*(isTop?.88:.99);
        for(let c=0;c<3;c++)stucco.c[ii+n*3+c]=tint[c]*tone;
      }
      if(stucco!==b){
        const other=side+(side===l?-.037:.037);
        b.quad(floorPoint(other,a),floorPoint(other,end),p(other,ceiling,-end),p(other,ceiling,-a),shadowStone);
      }
      const inner=side+(side===l?.021:-.021);
      stucco.quad(floorPoint(inner,a),floorPoint(inner,end),floorPoint(inner,end,.53),floorPoint(inner,a,.53),[.55,.53,.47]);
    }
  }
  for(let i=0;i<cross.length-1;i++) {
    const x=cross[i],z=cross[i+1];
    b.quad(p(x,passwayHead,-.38),p(z,passwayHead,-.38),p(z,passwayHead,-passageExitDepth(z)),p(x,passwayHead,-passageExitDepth(x)),[.67,.635,.55]);
  }
  // The Port's recovered iron gate is exhibited along a passage wall. Keep
  // both the historic ironwork and its interpretation plaque clear of the route.
  const iron=[.043,.055,.053], frame=[.114,.126,.112], ironEdge=[.175,.176,.141];
  function sideRibbon(s,d0,y0,d1,y1,w,col) {
    const len=Math.hypot(d1-d0,y1-y0),dy=w*(d0-d1)/(2*len),dd=w*(y1-y0)/(2*len);
    b.quad(p(s,y0+dy,-d0-dd),p(s,y1+dy,-d1-dd),p(s,y1-dy,-d1+dd),p(s,y0-dy,-d0+dd),col);
  }
  function sidePlate(s,d0,d1,y0,y1,color) {
    b.quad(p(s,y0,-d0),p(s,y0,-d1),p(s,y1,-d1),p(s,y1,-d0),color);
  }
  const gate=l+.095,feet=passageFloorY(l,2.7,groundAt)-ground;
  for(const d of [.78,2.28,3.78])sideRibbon(gate,d,feet+.10,d,feet+3.10,.073,frame);
  for(const y of [.18,.51,2.30,2.86])sideRibbon(gate, .78,feet+y,3.78,feet+y,.052,frame);
  for(let i=0;i<13;i++) {
    const d=.92+i*.23,top=feet+2.94+.11*Math.sin(i*Math.PI/12);
    sideRibbon(gate+.01,d,feet+.21,d,top,.038,iron);
    b.tri(p(gate+.013,top-.01,-d-.040),p(gate+.013,top-.01,-d+.040),p(gate+.013,top+.089,-d),ironEdge);
  }
  for(const d of [1.08,1.57,2.06,2.55,3.04,3.53]) {
    // The punched central diamonds and short rivet bands cast a legible
    // silhouette on the lime wall, even from the opposite curb.
    for(const sgn of [-1,1]){
      sideRibbon(gate+.014,d,feet+2.33,d+sgn*.122,feet+2.55,.025,ironEdge);
      sideRibbon(gate+.014,d+sgn*.122,feet+2.55,d,feet+2.81,.025,ironEdge);
    }
  }
  const plaque=r-.084;
  sidePlate(plaque,1.14,2.29,feet+1.08,feet+2.04,[.17,.20,.185]);
  sidePlate(plaque-.012,1.18,2.25,feet+1.12,feet+2.00,[.704,.66,.518]);
  sidePlate(plaque-.017,1.22,2.21,feet+1.63,feet+1.96,[.246,.297,.278]);
  for(let j=0;j<4;j++)
    sidePlate(plaque-.018,1.24,2.11-(j%2)*.22,feet+1.49-j*.073,feet+1.502-j*.073,[.286,.279,.22]);
  // Restored timber ribs, a low rubbing rail and small industrial fixtures
  // occupy both returns. They supply human-scale depth in an oblique view.
  for(const s of [l+.058,r-.058]){
    for(const d of [1.01,4.92,8.77,12.08]) {
      sidePlate(s,d-.059,d+.059,feet+.12,4.94,[.396,.327,.231]);
      sidePlate(s+(s<center?.015:-.015),d-.018,d+.048,feet+.32,4.83,[.478,.407,.293]);
    }
    sidePlate(s+(s<center?.014:-.014),.45,Math.min(12.85,passageExitDepth(s)),feet+.65,feet+.716,[.371,.345,.269]);
  }
  for(const x of [center-1.17,center+1.17]) {
    b.quad(p(x-.075,5.015,-.41),p(x+.075,5.015,-.41),p(x+.075,5.015,-12.91),p(x-.075,5.015,-12.91),[.312,.242,.149]);
    for(const dx of [-.075,.075])
      b.quad(p(x+dx,5.015,-.41),p(x+dx,5.015,-12.91),p(x+dx,5.136,-12.91),p(x+dx,5.136,-.41),[.409,.337,.235]);
  }
  for(const d of [1.18,4.93,8.75,12.17]){
    rim(l,r,4.935,passwayHead,-d-.114,-d+.114,[.404,.317,.207]);
    // A local low-glare industrial light occupies the upper end of each wall
    // bracket. Only its lens and the immediate pool of limewash emit at night.
    const s=d<2||d>7&&d<10?l+.085:r-.085,sgn=s<center?1:-1;
    const cy=feet+2.79;
    sidePlate(s,d-.21,d+.21,cy-.155,cy+.154,[.175,.171,.14]);
    sidePlate(s+sgn*.029,d-.165,d+.165,cy-.119,cy+.106,[.775,.728,.557]);
    litQuad([p(s+sgn*.031,cy-.116,-d+.162),p(s+sgn*.031,cy-.116,-d-.162),
      p(s+sgn*.031,cy+.103,-d-.162),p(s+sgn*.031,cy+.103,-d+.162)],[.72,.72,.97,.97],true);
    const wall=s<center?l+.030:r-.030;
    for(const [a,z,n0,n1] of [[Math.max(.4,d-.89),d,0,1],[d,d+.89,1,0]]){
      for(const [bot,top,k0,k1] of [[cy-.81,cy,0,.71],[cy,cy+.46,.71,0]]){
        litQuad([p(wall,bot,-a),p(wall,bot,-z),p(wall,top,-z),p(wall,top,-a)],
          [k0*n0,k0*n1,k1*n1,k1*n0],true);
      }
    }
  }
  // The visible harbor slab is the pre-existing Pier 1½ deck. Its top is
  // level with the far end of our entrance ramp; only the water-side guard
  // is new. Its dogleg follows the surveyed railing and leaves a lateral exit.
  const railBase=3.46,railColor=[.19,.214,.206],silver=[.425,.453,.431];
  for(const [i,first] of PIER_HALF_GUARD.slice(0,-1).entries()){
    const next=PIER_HALF_GUARD[i+1],count=Math.ceil(Math.hypot(next[0]-first[0],next[1]-first[1])/1.93);
    for(const h of [.48,PIER_HALF_GUARD_HEIGHT]){
      b.beam(p(first[0],railBase-ground+h-.032,-first[1]),p(next[0],railBase-ground+h-.032,-next[1]),
        h>.9?.066:.048,h>.9?.064:.044,h>.9?silver:railColor);
    }
    for(let k=0;k<count+(i===PIER_HALF_GUARD.length-2?1:0);k++){
      const t=k/count,s=first[0]+(next[0]-first[0])*t,d=first[1]+(next[1]-first[1])*t;
      const [x,,z]=p(s,0,-d);b.column(x,z,railBase,railBase+PIER_HALF_GUARD_HEIGHT-.026,.038,.038,4,railColor,false);
    }
  }
  // The Register specifies four evenly spaced, double-hung upper sashes here.
  const sill=6.23,head=8.59;wall(from,to,top,sill);
  let last=from;
  for(const [i,x] of [center-2.77,center-.93,center+.93,center+2.77].entries()){
    const a=x-.48,z=x+.48,d=-.34;
    wall(last,a,sill,head);
    for(const q of [a,z])stucco.quad(p(q,sill,0),p(q,sill,d),p(q,head,d),p(q,head,0),shadowStone);
    stucco.quad(p(a,head,0),p(z,head,0),p(z,head,d),p(a,head,d),shadowStone);
    rim(a-.07,z+.07,sill-.078,sill,-.35,.123,limestone,stucco);
    for(const xx of [a+.027,z-.027])rim(xx-.028,xx+.028,sill,head,d-.02,d+.067,timber);
    for(const yy of [sill+.071,sill+1.13,head-.06])
      rim(a+.041,z-.041,yy-.029,yy+.029,d-.025,d+.058,timber);
    if(glass){
      face(glass,a,z,sill,head,d-.050,[.33,.426,.482]);
      (glass.pierAlpha??=[]).push(.20,.20,.45,.20,.45,.45);
    }
    const rear=-1.55;
    for(const q of [a-.018,z+.018])
      b.quad(p(q,sill,d),p(q,sill,rear),p(q,head,rear),p(q,head,d),[.46,.424,.346]);
    for(const y of [sill,head])
      b.quad(p(a,y,d),p(z,y,d),p(z,y,rear),p(a,y,rear),[.555,.498,.403]);
    face(b,a-.018,z+.018,sill,head,rear,[.46,.397,.303]);
    const shadeHead=head-.035,shadeBottom=head-[.26,1.08,.52,.23][i];
    rim(a+.03,z-.03,shadeBottom,shadeHead,-.69,-.65,[.695,.644,.536]);
    rim(a+.024,z-.024,shadeBottom-.042,shadeBottom,-.694,-.641,weatheredWood);
    const v=[p(a+.033,shadeBottom,-.644),p(z-.033,shadeBottom,-.644),p(z-.033,shadeHead,-.644),p(a+.033,shadeHead,-.644)];
    const k=[.21,1.31,.98,.32][i];
    litQuad(v,[k*.74,k*.74,k,k]);
    litQuad([p(a,sill,-1.54),p(z,sill,-1.54),p(z,head,-1.54),p(a,head,-1.54)],[k*.60,k*.60,k*1.36,k*1.36]);
    last=z;
  }
  wall(last,to,sill,head);wall(from,to,head,10.15);
  for(const [y,h,front] of [[5.98,.105,.14],[9.18,.19,.20],[9.43,.30,.34],[9.94,.24,.38]])
    rim(from,to,y,y+h,.006,front,limestone,stucco);
  b.quad(p(from,10.042,-2.65),p(to,10.042,-2.65),p(to,10.061,0),p(from,10.061,0),shadowStone);
  for(const x of [northSeam,to]) {
    const a=x-.30,z=x+.30;
    rim(a,z,.716,9.18,.014,.137,limestone,stucco);
    baseFoot(a,z,.137,limestone);
    for(let y=.76;y<9.12;y+=.675) face(stucco,a,z,y,y+.016,.141,shadowStone);
  }
}
