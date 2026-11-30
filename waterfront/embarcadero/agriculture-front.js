// Agriculture Building, formerly the Ferry Station Post Office, 101 The Embarcadero.
// The principal elevation is registered to the Port footprint and the 2008 west photograph.
import * as THREE from 'three';
import { AGRICULTURE, agriculturePoint } from './agriculture-site.mjs';
import { agricultureKit, finishAgriculture } from './agriculture-materials.js';
import { addAgricultureOpening } from './agriculture-openings.js';

const width=AGRICULTURE.length;
const stations=[4.4,11.6,16.4,21.1,25.9,30.6,35.5,40.5,48.0];
const clay=0xf4e3d4, darkClay=0xcdb4a7, granite=0xe4eeff;
const ochre=0xffdfad, shade=0xd0aa7c, ridgeTone=0x695345;
const copper=0x4f5249, bronze=0x66543b;
const belt=9.18, soffit=11.53, baseTop=3.47;
// The waterfront paving drops over half a metre along this single facade.
function grade(u) {
  const ys=[2.85,2.82,2.68,2.68,2.67,2.57,2.31,2.46,2.23];
  const xs=[0,9,15,21,27,33,39,45,width];
  const i=xs.findIndex(x=>x>=u);
  if(i<1)return i<0?ys.at(-1):ys[0];
  return THREE.MathUtils.lerp(ys[i-1],ys[i],(u-xs[i-1])/(xs[i]-xs[i-1]));
}

function makeOpenings() {
  const doors=new Set([0,4,8]);
  const lower=stations.map((u,index)=>{
    const door=doors.has(index), main=index===4;
    const half=main?1.13:door?.99:.94;
    return {index,left:u-half,right:u+half,bottom:door?grade(u)+.045:3.56,
      top:main?7.54:door?6.64:7.30,kind:main?'centerEntrance':door?'entrance':'window'};
  });
  lower.push({index:9,left:49.92,right:50.72,bottom:baseTop+.11,top:5.75,kind:'service'});
  const upper=stations.map((u,index)=>({index,left:u-.85,right:u+.85,
    bottom:9.44,top:11.30,kind:'upper'}));
  return [...lower,...upper];
}

// Slice masonry horizontally at the edges of the actual apertures. There is no
// closed wall behind the sashes and no overlap between the plinth and the brick.
function piercedWall(kit,openings,low,high,mat,color) {
  const boundaries=[...new Set([low,high,...openings.flatMap(o=>[o.bottom,o.top])
    .filter(y=>y>low && y<high)])].sort((a,b)=>a-b);
  function masonrySpan(start,end,bottom,top) {
    if(mat!=='stone') {
      kit.panel(mat,color,start,end,bottom,top,0);
      return;
    }
    // Light granite blocks form a continuous sill along the sloping sidewalk.
    // Darker recessed bed joints remain between the blocks at pedestrian distance.
    kit.panel(mat,0xbfc9d5,start,end,bottom,top,.018);
    const module=1.47, colors=[granite,0xdde9fa,0xebf1ff,0xe6edfc];
    for(let k=Math.floor(start/module);k*module<end;k++){
      const a=Math.max(start,k*module+.006),b=Math.min(end,(k+1)*module-.006);
      kit.panel(mat,colors[k%colors.length],a,b,bottom,top,0);
    }
  }
  for(let i=1;i<boundaries.length;i++) {
    const bottom=boundaries[i-1],top=boundaries[i],mid=(bottom+top)/2;
    const active=openings.filter(o=>o.bottom<mid && o.top>mid).sort((a,b)=>a.left-b.left);
    let start=0;
    for(const o of active){masonrySpan(start,o.left,bottom,top);start=o.right;}
    masonrySpan(start,width,bottom,top);
  }
}

function windowReveal(kit,o) {
  const {left:l,right:r,bottom:b,top:t}=o;
  const door=o.kind==='entrance'||o.kind==='centerEntrance';
  const mat=door?'stone':'brick', tint=door?shade:darkClay, d=.43;
  kit.face(mat,tint,[[l,b,0],[l,b,d],[l,t,d],[l,t,0]]);
  kit.face(mat,tint,[[r,b,d],[r,b,0],[r,t,0],[r,t,d]]);
  kit.face(mat,tint,[[l,t,0],[l,t,d],[r,t,d],[r,t,0]]);
  kit.box('stone',door?granite:0xdfc4a8,l-.038,r+.038,b-.086,b,-.065,d);
  if(o.kind==='window') {
    for(const u of [l-.16,r])kit.box('brick',darkClay,u,u+.16,b,t+.16,-.07,.005);
    // Soldier course with separate radial headers across the flat lintel.
    for(let n=0;n<11;n++){
      const u=l-.16+n*(r-l+.32)/11;
      kit.box('brick',n%3===0?0xe6c7ab:0xf8dcc6,u,u+(r-l+.32)/11-.013,t+.015,t+.31,-.081,.005);
    }
  }
}

function quoins(kit,center,half,low,high) {
  const count=Math.max(1,Math.round((high-low)/.50));
  const step=(high-low)/count;
  for(let i=0;i<count;i++){
    const y=low+i*step, wide=half*(i%2?.89:1);
    const d=-.116-(i%2)*.023, color=i%3===0?0xf2d2a0:ochre;
    if (half>.48) {
      const joint=center+(i%2?-.27:.27)*wide;
      kit.box('stone',color,center-wide,joint-.011,y+.015,y+step-.015,d,.015);
      kit.box('stone',i%4===1?0xf1d2ac:color,joint+.011,center+wide,y+.015,y+step-.015,d,.015);
    } else {
      kit.box('stone',color,center-wide,center+wide,y+.015,y+step-.015,d,.015);
    }
  }
}

function endPavilion(kit) {
  // Four full-height piers define the two smaller post-office entrance pavilions.
  for(const [a,b] of [[.02,1.62],[6.80,8.10],[43.39,44.88],[width-1.61,width-.02]]) {
    const c=(a+b)/2;
    kit.box('stone',shade,a,b,baseTop,soffit,-.046,.01);
    quoins(kit,c,(b-a)/2,baseTop,soffit);
    kit.box('stone',0xf4cf98,a-.035,b+.035,belt-.18,belt+.13,-.18,.025);
  }
  // Return the corner blocks down the first metre of each adjacent elevation.
  for(const u of [0,width]){
    const outer=u===0?-.025:width,inner=u===0?0:width+.025;
    for(let i=0;i<15;i++){
      const y=baseTop+(soffit-baseTop)*i/15;
      kit.box('stone',ochre,outer,inner,y+.015,y+(soffit-baseTop)/15-.01,0,i%2?.65:1.04);
    }
  }
}

function entrance(kit,o) {
  const c=(o.left+o.right)/2, main=o.kind==='centerEntrance', half=(o.right-o.left)/2;
  const column=main?.47:.29,h=o.top;
  for(const side of [-1,1]) {
    const x=c+side*(half+column/2);
    kit.box('stone',shade,x-column/2-.012,x+column/2+.012,o.bottom,h+.30,-.072,.03);
    quoins(kit,x,column/2,o.bottom,h+.28);
    kit.box('stone',ochre,x-column*.59,x+column*.59,baseTop-.16,baseTop+.09,-.24,.035);
    kit.box('stone',ochre,x-column*.57,x+column*.57,h-.09,h+.12,-.21,.03);
  }
  const l=o.left-column,r=o.right+column;
  kit.box('stone',0xeaba80,l-.055,r+.055,h+.08,h+.34,-.27,.04);
  if(main){
    // Rusticated radial voussoirs around the broad rectangular main portal.
    for(let i=0;i<9;i++){
      const f=i/9,g=(i+1)/9;
      const a=THREE.MathUtils.lerp(l,r,f),b=THREE.MathUtils.lerp(l,r,g);
      const A=THREE.MathUtils.lerp(l-.21,r+.21,f),B=THREE.MathUtils.lerp(l-.21,r+.21,g);
      kit.face('stone',i%2?ochre:0xf1bb77,[[a+.014,h+.35,-.265],[A+.02,belt-.19,-.226],
        [B-.02,belt-.19,-.226],[b-.014,h+.35,-.265]]);
    }
    kit.face('metal',bronze,[[c-.16,h+.48,-.33],[c-.13,h+.88,-.33],[c+.14,h+.88,-.33],
      [c+.17,h+.54,-.33],[c,h+.36,-.35]]);
    // Socket, diagonal flagstaff and its two short braces.
    kit.face('metal',0xb1a488,[[c-.045,h+.72,-.33],[c-.035,h+2.54,-1.50],
      [c+.025,h+2.54,-1.50],[c+.045,h+.72,-.33]]);
  } else {
    for(const u of [l,r-.21]) {
      kit.box('stone',shade,u,u+.22,h+.18,h+.56,-.30,.05);
      kit.box('stone',ochre,u-.035,u+.255,h+.5,h+.62,-.40,.01);
    }
    kit.box('stone',0xf3c590,l-.19,r+.19,h+.60,h+.76,-.44,.05);
    kit.box('stone',ochre,l-.23,r+.23,h+.76,h+.85,-.48,.05);
  }
}

// Run a folded strip along a relief carving. The ridge catches raking light on its two flanks.
function raisedLine(kit,points,radius,depth,color) {
  for(let i=1;i<points.length;i++) {
    const [x,y]=points[i-1], [u,v]=points[i], len=Math.hypot(u-x,v-y);
    const dx=(v-y)*radius/len, dy=(x-u)*radius/len;
    for(const side of [-1,1]) kit.face('stone',color,[
      [x+side*dx,y+side*dy,depth],[x,y,depth-radius],[u,v,depth-radius],[u+side*dx,v+side*dy,depth],
    ]);
  }
}

function upperOrnament(kit,a,b,seal) {
  const c=(a+b)/2, mid=(belt+soffit)/2, w=Math.min((b-a)/2-.24,1);
  if(w<.42)return;
  const hi=mid+.80,lo=mid-.80;
  if(seal) {
    const l=c-.71,r=c+.71, top=mid+.65, bottom=mid-.64;
    kit.box('stone',shade,l-.05,r+.05,bottom-.05,top+.05,-.085,.02);
    kit.box('stone',0xe8be87,l,r,bottom,top,-.118,-.07);
    for(const x of [l,r-.05])kit.box('stone',ochre,x,x+.05,bottom,top,-.18,-.10);
    for(const y of [bottom,top-.05])kit.box('stone',ochre,l,r,y,y+.05,-.18,-.10);
    const rim=[[c-.24,mid+.31],[c+.24,mid+.31],[c+.20,mid-.12],[c,mid-.36],[c-.2,mid-.12]];
    for(let i=0;i<rim.length;i++) {
      const [x,y]=rim[i], [u,v]=rim[(i+1)%rim.length];
      kit.face('stone',0xf9d39e,[[x,y,-.17],[u,v,-.17],[c,mid+.03,-.29]]);
    }
    raisedLine(kit,[...rim,rim[0]],.028,-.20,ochre);
    for(const sign of [-1,1]) {
      const points=xy=>xy.map(([x,y])=>[c+sign*x,mid+y]);
      raisedLine(kit,points([[.02,-.47],[.30,-.43],[.51,-.21],[.41,.02],[.38,.19],[.50,.39],[.57,.34],[.52,.25]]),.055,-.175,ochre);
      raisedLine(kit,points([[.33,-.25],[.55,-.18],[.61,-.29],[.54,-.35]]),.039,-.159,0xf5c78f);
      raisedLine(kit,points([[.03,.34],[.18,.46],[.31,.43],[.36,.53]]),.041,-.18,ochre);
    }
    return;
  }
  const l=c-w,r=c+w;
  kit.box('brick',0xf0dbc5,l,r,lo,hi,-.027,.006);
  for(const x of [l,r-.06])kit.box('brick',0xf6dbbd,x,x+.06,lo,hi,-.054,-.019);
  for(const y of [lo,hi-.06])kit.box('brick',0xf6dbbd,l,r,y,y+.06,-.054,-.019);
  // Header-and-stretcher courses turn diagonally around a small stone inset.
  for(let ring=1;ring<=5;ring++) {
    const rx=(w-.09)*ring/5,ry=.69*ring/5;
    raisedLine(kit,[[c-rx,mid],[c,mid+ry],[c+rx,mid],[c,mid-ry],[c-rx,mid]],
      .010,-.036,0xc7a38d);
  }
  const rx=Math.min(.115,w*.19),ry=.13;
  kit.face('stone',ochre,[[c-rx,mid,-.061],[c,mid+ry,-.061],[c+rx,mid,-.061],[c,mid-ry,-.061]]);
}

function cornice(kit) {
  const {box}=kit;
  // Broad copper eave above the pale masonry course, with exposed rafter ends.
  box('stone',0xf4cd93,-.05,width+.05,soffit-.14,soffit+.03,-.13,.02);
  box('metal',0x3e443b,-.22,width+.22,soffit+.02,soffit+.14,-.39,.03);
  box('metal',copper,-.31,width+.31,soffit+.14,soffit+.31,-.47,.02);
  box('wood',0x645641,-.35,width+.35,soffit+.31,12.33,-.39,.03);
  for(let u=.18;u<width;u+=.46)
    box('wood',0x493d31,u-.045,u+.045,soffit+.12,soffit+.29,-.48,-.12);
  for(const [a,b] of [[-.35,0],[width,width+.35]])
    box('metal',copper,a,b,soffit+.06,12.35,-.40,16.40);
  box('wood',0x615444,-.33,width+.33,soffit,12.35,16.0,16.38);
  box('brick',clay,.01,width-.01,10.59,soffit,15.95,16.0);
}

function hippedTiles(kit) {
  // Four slopes meet on hips at each end of the 16 m-deep street wing.
  const edge=-.40, crest=8, back=2*crest-edge, end=-.38, far=width+.38;
  const run=7.94-end, pitch=crest-edge, eave=12.35, ridge=15.85;
  const height=(x,d)=>eave+(ridge-eave)*Math.max(0,Math.min(
    (d-edge)/pitch,(back-d)/pitch,(x-end)/run,(far-x)/run,1));
  const at=(x,d,offset=0)=>[x,height(x,d)+offset,d];
  const palette=[0x59483c,0x604b3f,0x635044,0x594a3d,0x655145,0x5d493c];
  const roll=[0,.024,.060,.061,.025,0];

  // A roll terminates at the ridge or hip. The short faces at each eave expose its lip.
  function tileRoll(from,to,eaveLine,tipFrom,tipTo,index,acrossEnd) {
    const point=(t,near,h)=>{
      const span=THREE.MathUtils.lerp(from,to,t);
      const slope=near?eaveLine:THREE.MathUtils.lerp(tipFrom,tipTo,t);
      return acrossEnd?at(slope,span,h):at(span,slope,h);
    };
    const tint=palette[(index+Math.floor(index/5))%palette.length];
    for(let j=1;j<roll.length;j++) {
      const lo=(j-1)/(roll.length-1),hi=j/(roll.length-1),h0=roll[j-1],h1=roll[j];
      const left=point(lo,true,h0),right=point(hi,true,h1);
      kit.face('roof',tint,[left,point(lo,false,h0),point(hi,false,h1),right]);
      kit.face('roof',0x48392e,[[left[0],left[1]-.045,left[2]],left,right,[right[0],right[1]-.045,right[2]]]);
    }
  }
  const rows=Math.ceil((far-end)/.265);
  for(const faceEdge of [edge,back]) {
    const depthSign=faceEdge===edge?1:-1;
    const hipDepth=x=>faceEdge+depthSign*pitch*Math.min((x-end)/run,(far-x)/run,1);
    for(let i=0;i<rows;i++) {
      const a=THREE.MathUtils.lerp(end,far,i/rows),b=THREE.MathUtils.lerp(end,far,(i+1)/rows);
      tileRoll(a,b,faceEdge,hipDepth(a),hipDepth(b),i,false);
    }
    for(const endU of [end,far]) {
      const dir=endU===end?1:-1;
      for(let j=0;j<32;j++) {
        const f=j/32,g=(j+1)/32, d0=faceEdge+depthSign*pitch*f,d1=faceEdge+depthSign*pitch*g;
        tileRoll(d0,d1,endU,endU+dir*run*f,endU+dir*run*g,j,true);
      }
      for(let i=0;i<26;i++) {
        const f=i/26,g=(i+1)/26, d0=faceEdge+depthSign*pitch*f,d1=faceEdge+depthSign*pitch*g;
        const x=endU+dir*run*f,y=endU+dir*run*g;
        for(const side of [-1,1])kit.face('roof',ridgeTone,[at(x+side*.10,d0,.055),at(x,d0,.15),
          at(y,d1,.14),at(y+side*.10,d1,.055)]);
      }
    }
  }
  kit.box('roof',ridgeTone,7.94,width-7.94,ridge-.02,ridge+.094,crest-.12,crest+.12);
}

export function createAgricultureFront() {
  const group=new THREE.Group(), kit=agricultureKit(), openings=makeOpenings();
  group.name='Ferry Station Post Office, Embarcadero street elevation';
  const origin=new THREE.Vector3(...agriculturePoint(0,0,0));
  const x=new THREE.Vector3(...agriculturePoint(1,0,0)).sub(origin);
  const z=new THREE.Vector3(...agriculturePoint(0,1,0)).sub(origin);
  group.matrix.makeBasis(x,new THREE.Vector3(0,1,0),z).setPosition(origin);
  group.matrixAutoUpdate=false;
  piercedWall(kit,openings,1.55,baseTop,'stone',granite);
  piercedWall(kit,openings,baseTop,soffit,'brick',clay);
  for(const o of openings){
    windowReveal(kit,o);
    addAgricultureOpening(kit,o);
    if(o.kind==='entrance'||o.kind==='centerEntrance')entrance(kit,o);
  }
  endPavilion(kit);
  kit.box('stone',0xdfae77,.005,width-.005,belt-.16,belt+.11,-.165,.015);
  kit.box('stone',0xffdeb0,.005,width-.005,belt+.11,belt+.16,-.191,.021);
  for(const [l,r,seal] of [[1.68,3.51],[5.29,6.77],[8.13,10.75],[12.45,15.55],[17.25,20.25],
    [21.95,25.05,true],[26.75,29.75,true],[31.45,34.65],[36.35,39.65],[41.35,43.36],
    [44.91,47.15],[48.85,width-1.7]]) upperOrnament(kit,l,r,seal);
  cornice(kit); hippedTiles(kit); finishAgriculture(group,kit.builders);
  return group;
}
