// Piers 1, 1½, 3 and 5. The Port register's photograph 13 shows the raised
// pavilion faces, the flanking tapering piers and the recessed windows. Sections
// 7.138, 7.143 and 7.148 distinguish each frontage. Dimensions are in metres.
import { Uint8BufferAttribute } from 'three';
import { CENTRAL_BULKHEADS } from './sites.mjs';
import { addPierFiveNorthBay } from './pier-five-north.js';
import { addPierFiveOuterNorthBay } from './pier-five-outer-north.js';
import { addPierFiveStaffBay } from './pier-five-staff.js';
import { addPierFiveLoadingBay } from './pier-five-south.js';
import { addPierThreeNorth } from './pier-three-north.js';
import { addPierThreePair } from './pier-three-pair.js';
import { addPierHalfPublicEntrance, addPierHalfRearOpening } from './pier-half-public-entrance.js';
import { addPierHalfLobbyBar, lobbyBarBay } from './pier-one-half-west.js';
import { addPierOneSouthWing } from './pier-one-south-wing.js';

const stucco = [.67,.625,.53], trim = [.80,.755,.66], base = [.46,.445,.405];
const reveal = [.40,.375,.32], glass = [.092,.143,.15], sash = [.15,.17,.16];
const roof = [.41,.405,.38], door = [.17,.115,.075], gold = [.47,.275,.08];
const line = [.49,.455,.385];
const wingHeight = 10.15;

/** The sides of Pier 1's bulkhead that stand open toward the Ferry Building. */
const OPEN_SIDES = [8, 10];
/**
 * A side wall in the front's own order: a plinth, tall sashes between shallow piers, a belt and small sashes above.
 * `panes`: the pier sheds' SashGlass (sash-glass.mjs), or null at Low, which gets flat glass.
 */
function sideWall(b, a, end, ground, panes) {
  const length = Math.hypot(end[0]-a[0],end[1]-a[1]), dx = (end[0]-a[0])/length, dz = (end[1]-a[1])/length;
  const p = (u,y,d) => [a[0]+dx*u-dz*d,ground+y,a[1]+dz*u+dx*d];
  const panel = (x0,x1,y0,y1,d,color) => b.quad(p(x0,y0,d),p(x1,y0,d),p(x1,y1,d),p(x0,y1,d),color);
  const ledge = (x0,x1,y0,y1,d,color) => {
    panel(x0,x1,y0,y1,d,color);
    b.quad(p(x0,y1,0),p(x0,y1,d),p(x1,y1,d),p(x1,y1,0),color);
  };
  ledge(0,length,-.1,.78,.12,base);
  ledge(0,length,5.72,5.98,.16,trim);
  const bays = Math.round(length/4.1), bay = length/bays;
  for (let i=0;i<=bays;i++) {
    const x0 = Math.max(0,i*bay-.34), x1 = Math.min(length,i*bay+.34);
    for (const [y0,y1] of [[.78,5.72],[5.98,wingHeight-.45]]) {
      panel(x0,x1,y0,y1,.10,trim);
      for (const x of [x0,x1]) b.quad(p(x,y0,0),p(x,y0,.10),p(x,y1,.10),p(x,y1,0),trim);
    }
    if (i===bays) break;
    const mid = (i+.5)*bay;
    for (const [half,y0,y1,cols,rows] of [[1.02,1.55,5.05,3,6],[.92,6.75,8.75,3,3]]) {
      panel(mid-half-.13,mid+half+.13,y0-.1,y1+.13,.03,reveal);
      if (panes) panes.window([p(mid-half,y0,.05),p(mid+half,y0,.05),p(mid+half,y1,.05),p(mid-half,y1,.05)],half*2,y1-y0,cols,rows,.03,sash,(i*.37+y0*.21+length*.13)%1);
      else panel(mid-half,mid+half,y0,y1,.05,glass);
      ledge(mid-half-.18,mid+half+.18,y0-.22,y0-.08,.17,trim);
    }
  }
}

function buildFront(b, record, i0, i1, grade, labels, lighting, glazing, wingFinishes, panes) {
  const ring = record.footprint, a = ring[i0], end = ring[i1];
  const length = Math.hypot(end[0]-a[0],end[1]-a[1]);
  const dx = (end[0]-a[0])/length, dz = (end[1]-a[1])/length;
  const ground = grade((a[0]+end[0])/2,(a[1]+end[1])/2)-.06;
  const p = (u,y,d=0) => [a[0]+dx*u-dz*d,ground+y,a[1]+dz*u+dx*d];
  const panel = (x0,x1,y0,y1,d,color) =>
    b.quad(p(x0,y0,d),p(x1,y0,d),p(x1,y1,d),p(x0,y1,d),color);
  function band(x0,x1,y0,y1,back,front,color) {
    panel(x0,x1,y0,y1,front,color);
    b.quad(p(x0,y1,back),p(x0,y1,front),p(x1,y1,front),p(x1,y1,back),color);
    b.quad(p(x0,y0,back),p(x1,y0,back),p(x1,y0,front),p(x0,y0,front),color);
    for (const x of [x0,x1])
      b.quad(p(x,y0,back),p(x,y0,front),p(x,y1,front),p(x,y1,back),color);
  }
  const label = (text,u,y,w,h,d) => labels.push({text,x:-u,y,z:d,w,h,P:(x,y,d)=>p(-x,y,d)});

  // The restored stonework is floodlit from concealed fixtures. A sampled
  // intensity falloff over its actual face avoids a shadow-casting light per bay.
  function uplight(u, y, width, height, d, intensity) {
    if(!lighting) return;
    const position=(i,j)=>p(u+(i/8-.5)*width,y+j/8*height,d);
    const level=(i,j)=>{
      const x=(i/8-.5)*2, v=j/8;
      const k=intensity*Math.max(0,1-x*x)**3*(1-v)**2*(.4+.6*Math.sin(Math.min(v*5,1)*Math.PI/2));
      return [k,k*.54,k*.19];
    };
    for(let row=0;row<8;row++)for(let col=0;col<8;col++){
      const corners=[[col,row],[col+1,row],[col+1,row+1],[col,row+1]];
      for(const index of [0,1,2,0,2,3]){const [i,j]=corners[index];lighting.p.push(...position(i,j));lighting.c.push(...level(i,j));}
    }
  }

  // Model the inland wall separately so the recessed arch and its glazing
  // can sit behind the plane of the masonry.
  // The source front wiggles around the projecting central pier. Set the flat
  // roof back so its leading edge cannot cut through the taller pavilion face.
  const topRing=ring.map(([x,z],i)=>i>=i0 && i<=i1?[x+dz*1.9,z-dx*1.9]:[x,z]);
  b.polygon(topRing,ground+wingHeight-.13,roof);
  for (let i=0;i<ring.length;i++) {
    if (i>=i0 && i<i1) continue;
    const [x,z]=ring[i], [ex,ez]=ring[(i+1)%ring.length];
    const cut=i0===0 && i===26 && addPierHalfRearOpening(b,[x,z],[ex,ez],
      point=>(point[0]-a[0])*dx+(point[1]-a[1])*dz,ground,stucco);
    if(!cut)b.quad([x,ground,z],[ex,ground,ez],[ex,ground+wingHeight,ez],[x,ground+wingHeight,z],stucco);
    if(i0===0 && OPEN_SIDES.includes(i))sideWall(b,[x,z],[ex,ez],ground,panes);
    b.beam([x,ground+wingHeight-.29,z],[ex,ground+wingHeight-.29,ez],.37,.29,trim);
  }

  function window(x,w,sill,head,lower=false) {
    const l=x-w/2,r=x+w/2,frame=.085;
    const depth=-.25, bar=-.19;
    for(const u of [l,r]) b.quad(p(u,sill,0),p(u,head,0),p(u,head,depth),p(u,sill,depth),reveal);
    b.quad(p(l,head,0),p(r,head,0),p(r,head,depth),p(l,head,depth),reveal);
    b.quad(p(l,sill,depth),p(r,sill,depth),p(r,sill,0),p(l,sill,0),trim);
    panel(l,r,sill,head,depth,lower?[.058,.096,.10]:glass);
    for(const u of [l,x,r]) panel(u-frame/2,u+frame/2,sill,head,bar,sash);
    const rail=lower?head-.74:(head+sill)/2;
    panel(l,r,rail-.038,rail+.038,bar+.01,sash);
    if (lower) panel(l,r,sill+.34,sill+.39,bar+.01,sash);
    band(l-.07,r+.07,sill-.10,sill,.03,.14,trim);
  }

  // Three glazed door pairs sit under a continuous bronze transom at Pier 5.
  // The front of the dressed arch and the inner window frame have distinct profiles.
  function pierFiveEntrance(center,r,spring,rise,depth,front) {
    const bronze=[.064,.057,.047], highlight=[.18,.151,.111], shadow=[.028,.032,.03];
    const low=2.34, high=3.74;
    const frameDepth=depth+.08;
    const innerR=r-.58, innerRise=rise-.98;
    for (let i=0;i<30;i++) {
      const angle=i*Math.PI/30, next=(i+1)*Math.PI/30;
      const point=(t,rx,ry,d)=>p(center+rx*Math.cos(t),spring+ry*Math.sin(t),d);
      // Stone turns back onto the curved fanlight. Only its narrow glazing
      // bead is bronze (August 2021 street photograph, frame 251403416660062).
      b.quad(point(angle,r,rise,depth+.015),point(next,r,rise,depth+.015),
        point(next,innerR+.07,innerRise+.07,frameDepth),point(angle,innerR+.07,innerRise+.07,frameDepth),trim);
      b.quad(point(angle,innerR+.07,innerRise+.07,frameDepth),point(next,innerR+.07,innerRise+.07,frameDepth),
        point(next,innerR,innerRise,frameDepth),point(angle,innerR,innerRise,frameDepth),bronze);
    }
    // Above the doors, divide the glazing at the spring and into three courses.
    const edges=[high,spring+innerRise*.25,spring+innerRise*.52,spring+innerRise*.77];
    const crown=off=>spring+innerRise*Math.sqrt(Math.max(0,1-(off/innerR)**2));
    for(let i=0;i<12;i++) {
      const l=innerR*(2*i/12-1),rt=innerR*(2*(i+1)/12-1);
      const glassTone=i%5===0?[.125,.196,.18]:i%3===1?[.18,.252,.242]:[.153,.225,.219];
      glazing.quad(p(center+l,high,depth+.035),p(center+rt,high,depth+.035),
        p(center+rt,crown(rt),depth+.035),p(center+l,crown(l),depth+.035),glassTone);
    }
    for (let i=1;i<12;i++) {
      const off=innerR*(2*i/12-1);
      const top=crown(off);
      panel(center+off-.038,center+off+.038,high,top,frameDepth,bronze);
    }
    for (const y of edges) {
      const t=Math.max(0,(y-spring)/innerRise),w=innerR*Math.sqrt(1-t*t);
      panel(center-w,center+w,y-.042,y+.042,frameDepth+.012,bronze);
    }
    panel(center-r,center+r,-.08,low,frameDepth,shadow);
    const doorWidth=innerR*2/3;
    for(let pair=0;pair<3;pair++) {
      const left=center-innerR+pair*doorWidth;
      for(let leaf=0;leaf<2;leaf++) {
        const l=left+leaf*doorWidth/2,rt=l+doorWidth/2;
        const paneDepth=frameDepth+.025;
        glazing.quad(p(l+.075,.27,paneDepth),p(rt-.075,.27,paneDepth),
          p(rt-.075,low-.13,paneDepth),p(l+.075,low-.13,paneDepth),[.016,.023,.024]);
        panel(l+.075,rt-.075,1.15,1.20,frameDepth+.037,bronze);
        const handle=leaf===0?rt-.15:l+.15;
        panel(handle-.018,handle+.018,.82,1.25,frameDepth+.047,highlight);
      }
    }
    band(center-r,center+r,low,high,depth+.07,depth+.24,[.109,.103,.087]);
    for(const y of [low,high-.08])
      band(center-r,center+r,y,y+.08,depth+.24,depth+.31,bronze);
    for (let j=-3;j<=3;j++) {
      const x=center+j*r/4;
      panel(x-.027,x+.027,high-.58,high-.11,depth+.25,bronze);
    }
    for (const side of [-1,1]) {
      const x=center+side*(r+.79);
      band(x-.62,x+.62,2.04,2.54,front+.11,front+.16,bronze);
      panel(x-.50,x+.50,2.13,2.45,front+.17,highlight);
      panel(x-.44,x+.44,2.16,2.42,front+.18,bronze);
    }
  }

  function arch(center,r,spring,rise,outer,wallTop,gated,front,pierFive=false) {
    // The strip between the half-ellipse and the spandrel forms real holes;
    // each voussoir also has a recessed inner return visible from the side.
    const depth=front-(r>3.7?1.9:.72),steps=30,half=r+outer;
    const edge=(i,extra,d)=>{const t=Math.PI-i*Math.PI/steps;
      return p(center+(r+extra)*Math.cos(t),spring+(rise+extra)*Math.sin(t),d)};
    const inset=[.055,.07,.07],rimFront=front+.115;
    // A projecting round moulding and the splayed rear of the reveal catch
    // daylight along both jambs and around the vault as a single contour.
    const profile=pierFive ? [
      [0,rimFront,trim],[-.075,rimFront-.05,trim],[-.09,rimFront-.12,trim],
      [-.045,rimFront-.21,reveal],[0,rimFront-.25,trim],[0,depth+.18,trim],
      [-.065,depth+.08,trim],[0,depth,trim]
    ] : [[0,rimFront,reveal],[0,depth,reveal]];
    for(let i=0;i<steps;i++) {
      const v=edge(i,outer,front),w=edge(i+1,outer,front);
      b.quad(v,w,[w[0],ground+wallTop,w[2]],[v[0],ground+wallTop,v[2]],stucco);
      b.quad(edge(i,0,rimFront),edge(i+1,0,rimFront),edge(i+1,outer,rimFront),edge(i,outer,rimFront),i%2?trim:[.745,.70,.61]);
      for(let k=1;k<profile.length;k++) {
        const [a,da]=profile[k-1], [c,dc,color]=profile[k];
        b.quad(edge(i,c,dc),edge(i+1,c,dc),edge(i+1,a,da),edge(i,a,da),color);
      }
      b.tri(p(center,spring,depth),edge(i+1,0,depth),edge(i,0,depth),pierFive?[.14,.22,.211]:gated?inset:glass);
    }
    for(let i=1;i<steps;i++) {
      const theta=Math.PI-i*Math.PI/steps, cs=Math.cos(theta),sn=Math.sin(theta);
      const joint=(q,e)=>p(center+(r+e)*cs+sn*q,spring+(rise+e)*sn-cs*q,rimFront+.012);
      const gap=pierFive?.044:.014, mortar=pierFive?[.30,.265,.215]:line;
      b.quad(joint(-gap,0),joint(gap,0),joint(gap,outer),joint(-gap,outer),mortar);
    }
    for(const sign of [-1,1]) {
      const x=center+sign*r,far=center+sign*half;
      band(Math.min(x,far),Math.max(x,far),0,spring,front,rimFront,trim);
      for(let k=1;k<profile.length;k++) {
        const [a,da]=profile[k-1], [c,dc,color]=profile[k];
        b.quad(p(x+sign*c,0,dc),p(x+sign*a,0,da),p(x+sign*a,spring,da),p(x+sign*c,spring,dc),color);
      }
      for(let y=pierFive?2.58:.66;y<spring-.15;y+=.68)
        panel(Math.min(x,far),Math.max(x,far),y,y+(pierFive?.069:.020),rimFront+.009,pierFive?[.30,.265,.215]:line);
    }
    panel(center-r,center+r,-.08,spring,depth,gated?inset:glass);
    if(pierFive) {
      pierFiveEntrance(center,r,spring,rise,depth,front);
      return;
    }
    const parts=gated?16:10;
    for(let i=1;i<parts;i++){
      const off=r*(2*i/parts-1),y=spring+rise*Math.sqrt(1-(off/r)**2);
      const bar=gated?.024:.043;
      panel(center+off-bar,center+off+bar,.05,y,depth+.05,gated?sash:[.25,.26,.23]);
    }
    for(const y of [1.03,2.4,spring,spring+rise*.34,spring+rise*.67]){
      const t=Math.max(0,(y-spring)/rise),w=r*Math.sqrt(1-t*t);
      panel(center-w,center+w,y-.044,y+.044,depth+.07,sash);
    }
    if(r>3.7) {
      const halfDoor=.65, separation=1.4;
      for(const mid of [center-separation,center,center+separation]){
        const l=mid-halfDoor, rt=mid+halfDoor;
        panel(l,rt,0,2.37,depth+.09,[.095,.12,.117]);
        panel(l+.09,rt-.09,.35,2.18,depth+.11,[.055,.093,.101]);
        panel(rt-.21,rt-.166,.85,1.23,depth+.14,[.52,.46,.29]);
        panel(l,rt,.05,.20,depth+.12,sash);
      }
      band(center-2.19,center+2.19,2.36,2.49,depth,depth+.16,sash);
    }
    for(const x of [center-r+.40,center+r-.40]){
      const v=p(x,0,front+.19);b.column(v[0],v[2],ground,ground+.64,.18,.12,8,base);
    }
  }

  function wing(from,to,kinds,pierHalf=false,northThree=false) {
    const total=kinds.reduce((sum,k)=>sum+(k==='door'?.66:1),0);
    let x0=from;
    for(const [i,kind] of kinds.entries()) {
      if(northThree && i===2){
        addPierThreeNorth({p,builder:b,lighting,...wingFinishes});
        break;
      }
      if(pierHalf && i===1) {
        // The south casing finishes at the face of the adjoining passage pilaster.
        // Preserve the original concealed uplight on the adjacent door pier.
        uplight(x0+.20,1.15,.9,7.1,.15,.49);
        addPierThreePair({p,builder:b,lighting,from:x0,to:79.33,...wingFinishes});
        x0=79.33;
        continue;
      }
      if(pierHalf && i===2) {
        // The gate and the following City Room once occupied the same span.
        // Align their shared pilaster; the previously accepted signed lobby
        // and its bar retain their original station and facade geometry.
        addPierHalfPublicEntrance({p,builder:b,lighting,from:x0,to:90.43,ground,groundAt:grade,...wingFinishes});
        x0=90.43;
        continue;
      }
      if (pierHalf && i===5) {
        // The last pair of repeated bays used to put a second open passage
        // in the bar. The single measured bay closes at the wing junction.
        addPierHalfLobbyBar({p,builder:b,lighting,joinEnd:to,...wingFinishes});
        break;
      }
      const w=(to-from)*(kind==='door'?.66:1)/total;
      const lobby=pierHalf && kind==='lobby';
      const cityRoom=pierHalf && i===3;
      const x1=lobby?lobbyBarBay.start:cityRoom?100.705:x0+w;
      if (record.id===CENTRAL_BULKHEADS[1] && from>length*.5 && kind==='door') {
        addPierFiveStaffBay({p,builder:b,lighting,from:x0,to:x1,...wingFinishes});
        // Both full pilasters and the north boundary lighting overlap the
        // adjacent parcels. Keep their existing positions, surfaces and colour.
        uplight(x0+.20,1.15,.9,7.1,.15,.49);
        for(const x of [x0,x1]){
          panel(x-.28,x+.28,0,9.32,.13,trim);
          for(let y=.87;y<9.1;y+=.68)panel(x-.28,x+.28,y,y+.027,.142,line);
        }
        x0=x1;
        continue;
      }
      if (record.id===CENTRAL_BULKHEADS[1] && kind==='pass') {
        addPierFiveLoadingBay({p,builder:b,lighting,from:x0,to:x1,...wingFinishes});
        x0=x1;
        continue;
      }
      const c=lobby?105.076:cityRoom?96.333:(x0+x1)/2;
      const rounded=kind==='pass'||kind==='shop'||kind==='lobby';
      const radius=w*.326, spring=kind==='pass'?3.6:3.2,rise=kind==='pass'?1.4:.75;
      // Fill the masonry between openings so the sill, head and jambs
      // cast real shadows on the sashes recessed a quarter metre behind them.
      function punched(row,sill,head,lower) {
        let prev=x0;
        for(const [mid,ww] of row) {
          panel(prev,mid-ww/2,sill,head,0,stucco);
          window(mid,ww,sill,head,lower);
          prev=mid+ww/2;
        }
        panel(prev,x1,sill,head,0,stucco);
      }
      const northFive=record.id===CENTRAL_BULKHEADS[1] && from===0;
      if (northFive) {
        const addNorthBay=kind==='pair'?addPierFiveOuterNorthBay:addPierFiveNorthBay;
        addNorthBay({p,builder:b,panel,lighting,from:x0,to:x1,...wingFinishes});
      } else if (rounded) {
        panel(x0,c-radius-.25,0,5.96,0,stucco);
        panel(c+radius+.25,x1,0,5.96,0,stucco);
        arch(c,radius,spring,rise,.25,5.96,kind==='pass',0);
      } else if (kind==='door') {
        panel(x0,c-1.12,0,5.96,0,stucco);
        panel(c+1.12,x1,0,5.96,0,stucco);
        panel(c-1.12,c+1.12,3.85,5.96,0,stucco);
        panel(c-1.12,c+1.12,0,3.85,-.27,door);
        window(c,1.96,1.15,3.55,true);
        panel(c-.04,c+.04,.04,3.6,-.10,door);
        for(const h of [-1,1]) panel(c+h*.14-.02,c+h*.14+.02,.83,1.17,-.12,gold);
      } else {
        const ww=w*.25;
        panel(x0,x1,0,.87,0,stucco);
        punched([[c-w*.19,ww],[c+w*.19,ww]],.87,4.28,true);
        panel(x0,x1,4.28,5.96,0,stucco);
      }
      if(lobby) {
        // The signed main entrance and its suspended aqua glass canopy are
        // just north of the bar. The source photograph places the lettering
        // below the canopy on the transom, away from the retail window.
        band(c-1.45,c+1.45,2.35,2.81,-.675,-.592,[.075,.083,.060]);
        label('PIER 1½',c,2.385,2.54,.36,-.575);
        for(const x of [c-2.43,c+2.43]) {
          b.beam(p(x,4.39,.09),p(x,3.30,1.38),.029,.029,[.28,.29,.26]);
          b.beam(p(x,3.00,.04),p(x,3.25,1.43),.075,.069,[.24,.25,.22]);
        }
        const canopy=wingFinishes?.glass;
        (canopy??b).quad(p(c-2.47,3.01,.04),p(c+2.47,3.01,.04),p(c+2.47,3.26,1.43),p(c-2.47,3.26,1.43),[.27,.72,.77]);
        if(canopy) (canopy.pierAlpha??=[]).push(.48,.48,.58,.48,.58,.58);
        b.beam(p(c-2.50,3.255,1.43),p(c+2.50,3.255,1.43),.069,.058,[.36,.37,.33]);
      }
      if (!northFive) {
        const panes=kind==='door'?2:4;
        panel(x0,x1,5.96,6.18,0,stucco);
        const upper=Array.from({length:panes},(_,j)=>[(lobby||cityRoom?c-w/2:x0)+w*(.16+.68*(j+.5)/panes),w*.102]);
        punched(upper,6.18,8.46,false);
        upper.forEach(([mid,ww])=>uplight(mid,6.19,ww*.85,1.55,-.17,.38));
        panel(x0,x1,8.46,wingHeight,0,stucco);
      }
      uplight(x0+.20,1.15,.9,7.1,.15,.49);
      b.quad(p(x0,wingHeight-.13,-2.65),p(x1,wingHeight-.13,-2.65),
        p(x1,wingHeight-.13,0),p(x0,wingHeight-.13,0),roof);
      for(const [y,h,proj] of [[5.96,.12,.14],[9.18,.19,.20],[9.43,.30,.34],[9.94,.24,.38]])
        band(x0,x1,y,y+h,0,proj,trim);
      for(const x of lobby?[]:i===0?[x0,x1]:[x1]) {
        panel(x-.28,x+.28,0,9.32,.13,trim);
        for(let y=.87;y<9.1;y+=.68)panel(x-.28,x+.28,y,y+.027,.142,line);
      }
      const sections=rounded?[[x0,c-radius-.26],[c+radius+.26,x1]]:[[x0,x1]];
      if (!northFive) {
        for(const [lo,hi] of sections){panel(lo,hi,-.2,.70,.03,base);band(lo,hi,.70,.81,0,.125,trim);}
      }
      x0=x1;
    }
  }

  function pavilion(x0,x1,name) {
    const center=(x0+x1)/2,w=x1-x0,side=12.52,top=14.73,front=.53;
    const pierFive=name==='PIER 5';
    const radius=Math.min(4.64,w*.26),outer=pierFive?1.52:.58,half=radius+outer;
    panel(x0,center-half,-.15,side,front,stucco);
    panel(center+half,x1,-.15,side,front,stucco);
    arch(center,radius,4.14,4.88,outer,side,name==='PIER 3',front,pierFive);
    const depth=10.2;
    const shoulder=pierFive?w*.18:0;
    b.tri(p(x0+shoulder,side,front),p(x1-shoulder,side,front),p(center,top,front),stucco);
    b.tri(p(x1-shoulder,side,-depth),p(x0+shoulder,side,-depth),p(center,top,-depth),stucco);
    for(const x of [x0,x1]){
      const hip=x+(x<center?shoulder:-shoulder);
      b.quad(p(x,wingHeight,-depth),p(x,wingHeight,front),p(x,side,front),p(x,side,-depth),stucco);
      // Pier 5 has level shoulders on both sides of the pediment.
      const cornice=(u0,y0,u1,y1)=>{
        b.quad(p(u0,y0,front),p(u1,y1,front),p(u1,y1,-depth),p(u0,y0,-depth),roof);
        b.quad(p(u0,y0-.38,.79),p(u1,y1-.38,.79),p(u1,y1,.79),p(u0,y0,.79),trim);
        b.quad(p(u0,y0,front),p(u0,y0,.79),p(u1,y1,.79),p(u1,y1,front),trim);
        if(pierFive) b.quad(p(u0,y0-.51,.66),p(u1,y1-.51,.66),p(u1,y1-.39,.66),p(u0,y0-.39,.66),line);
      };
      if(shoulder) cornice(x,side,hip,side);
      cornice(hip,side,center,top);
      const dir=x<center?1:-1,px=x+dir*.72;
      b.quad(p(px-dir*.73,-.1,.80),p(px+dir*.73,-.1,.80),p(px+dir*.49,12.24,.80),p(px-dir*.49,12.24,.80),stucco);
      band(px-.84,px+.84,.42,.93,.52,.92,trim);
      band(px-.81,px+.81,11.94,12.37,.52,.94,trim);
      band(px-.97,px+.97,12.37,12.82,.52,1.04,trim);
      for(let tooth=-.73;tooth<.79;tooth+=.18)
        band(px+tooth,px+tooth+.083,12.25,12.36,.85,.97,trim);
      uplight(px,.94,.94,11.0,.821,1.08);
      for(let y=1.43;y<11.9;y+=.70)panel(px-.49,px+.49,y,y+.018,.811,line);
    }
    panel(center-w/2,center+w/2,wingHeight,side,-depth,stucco);
    for (const side of [-1,1]) {
      const lo=side<0?x0:center+half, hi=side<0?center-half:x1;
      band(lo,hi,-.10,.73,front,front+.14,base);
      band(lo,hi,.73,.90,front,front+.20,trim);
      const slit=center+side*(half+1.20);
      panel(slit-.19,slit+.19,1.55,3.09,front+.025,reveal);
      panel(slit-.10,slit+.10,1.59,2.99,front+.041,sash);
      uplight(center+side*(radius+outer*.49),.92,outer*.94,6.8,front+.14,.76);
    }
    label(name,center,pierFive?10.63:10.42,5.7,1.13,front+.04);
    const mast=p(center,top,-1.12);
    b.column(mast[0],mast[2],ground+top,ground+top+5.7,.069,.036,8,trim);
    b.column(mast[0],mast[2],ground+top+5.70,ground+top+5.86,.098,.028,8,gold);
    // Striped, gently waving flag, visible in both travel directions.
    const flag=(t,h)=>p(center-2.35*t,top+5.55-h-.23*t,-1.12+.23*Math.sin(t*6));
    for(let i=0;i<13;i++)for(let j=0;j<4;j++){
      const a=j/4,bx=(j+1)/4,c=i*.093,d=(i+1)*.093;
      const cloth=(j<2&&i<7)?[.075,.12,.19]:i%2?[.83,.80,.70]:[.49,.11,.08];
      b.quad(flag(a,c),flag(bx,c),flag(bx,d),flag(a,d),cloth);
    }
  }

  if(record.id===CENTRAL_BULKHEADS[1]) {
    wing(0,length*.325,['pair','door']);pavilion(length*.325,length*.675,'PIER 5');
    wing(length*.675,length,['door','pass']);
  } else {
    // Pier 1 occupies the southern 210 feet of this continuous survey record.
    const p1=length-64.0;
    wing(0,39.8,['pair','pass','pair','door'],false,true);
    pavilion(39.8,62.4,'PIER 3');
    wing(62.4,p1,['door','pair','pass','shop','lobby','shop','pass'],true);
    wing(p1,p1+19.7,['pass','pair']);pavilion(p1+19.7,length-20.6,'PIER 1');
    addPierOneSouthWing({p, length, builder: b, lighting, ...wingFinishes});
  }
}

export function addCentralBulkheads(builder,records,grade,lighting,glazing=builder,wingFinishes,panes=null) {
  const labels=[];
  for (const [index,id] of CENTRAL_BULKHEADS.entries()) {
    const record=records.get(id);
    if (record) buildFront(builder,record,index===0?0:2,index===0?8:10,grade,labels,lighting,glazing,wingFinishes,panes);
  }
  return labels;
}

// Glass and metal fittings share the ferry zone's existing draw. A per-vertex
// flag applies the dielectric finish only to the 18 panes, before scene lighting.
export function applyPierGlazing(geometry, metal, start, end) {
  const flags = new Uint8Array(geometry.getAttribute('position').count);
  flags.fill(1, start, end);
  geometry.setAttribute('pierPane', new Uint8BufferAttribute(flags, 1));
  const material = metal.clone();
  material.onBeforeCompile = shader => {
    shader.vertexShader = 'attribute float pierPane; varying float paneWeight;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\npaneWeight = pierPane;');
    shader.fragmentShader = 'varying float paneWeight;\n' + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_physical_fragment>', `
      if (paneWeight > 0.5) {
        float grazing = 1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0);
        diffuseColor.rgb += vec3(.16,.18,.20) * pow(grazing, 2.5);
        roughnessFactor = .24;
        metalnessFactor = 0.0;
      }
      #include <lights_physical_fragment>
    `);
  };
  return material;
}
