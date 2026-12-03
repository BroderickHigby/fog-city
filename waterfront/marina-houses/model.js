import { pointInRing, ringArea, rgb } from '../marina-landmarks/geometry.js';
import { ELEVATIONS } from './elevations.mjs';
import { finish } from './finishes.js';
import { addPhotoFrontage, getPhotoFrontage } from '../photo-frontages/index.js';
import { SURFACES, axis } from './surfaces.js';
import { BOULEVARD } from './boulevard-options.mjs';

// A face describes a wall in local metres. Depth is positive towards the street.
function face(lot, a, b) {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const u = (b[0]-a[0])/length, v = (b[1]-a[1])/length;
  const nx = lot.ux*(-v) + lot.nx*u, nz = lot.uz*(-v) + lot.nz*u;
  function point(along, y, depth=0) {
    const l = a[0] + u*along - v*depth, d = a[1] + v*along + u*depth;
    return [lot.x + lot.ux*l + lot.nx*d, lot.base+y, lot.z + lot.uz*l + lot.nz*d];
  }
  return { length, point, normal:[nx,0,nz] };
}

function panel(builder, f, a, b, y0, y1, col, d=.04) {
  if (b-a<.015 || y1-y0<.015) return;
  builder.quadFacing(f.point(a,y0,d),f.point(b,y0,d),f.point(b,y1,d),f.point(a,y1,d),col,f.normal);
}

function solid(builder, f, a, b, y0, y1, back, front, col, top=col) {
  if (b<=a || y1<=y0) return;
  const ring = [[a,back],[b,back],[b,front],[a,front]].map(([x,d])=>{
    const p=f.point(x,0,d);return [p[0],p[2]];
  });
  const y=f.point(0,0)[1];builder.prism(ring,y+y0,y+y1,col,{top});
}

// A solid that stands on a wall (a sill, a casing, a step, a rail). Its face toward the wall can never be
// seen from the street, so it is not drawn. The picture is the same as solid() with two triangles fewer.
// `ends` says which end faces to draw (1 = the end at a, 2 = the end at b): an end that another solid covers
// is left out. `top=false` leaves out a top that another solid covers.
function ledge(builder, f, a, b, y0, y1, back, front, col, top=col, ends=3) {
  if (b<=a || y1<=y0) return;
  const lo=Math.min(back,front), hi=Math.max(back,front);
  const p0=f.point(0,0), p1=f.point(1,0), along=[p1[0]-p0[0],0,p1[2]-p0[2]], against=along.map(v=>-v);
  builder.quadFacing(f.point(a,y0,hi),f.point(b,y0,hi),f.point(b,y1,hi),f.point(a,y1,hi),col,f.normal);
  if (ends&1) builder.quadFacing(f.point(a,y0,lo),f.point(a,y0,hi),f.point(a,y1,hi),f.point(a,y1,lo),col,against);
  if (ends&2) builder.quadFacing(f.point(b,y0,lo),f.point(b,y0,hi),f.point(b,y1,hi),f.point(b,y1,lo),col,along);
  if (top) builder.quadFacing(f.point(a,y1,lo),f.point(b,y1,lo),f.point(b,y1,hi),f.point(a,y1,hi),top,[0,1,0]);
}

// A rail picket: a square bar set on the diagonal, drawn as its two street faces.
function picket(builder, f, x, y0, y1, d, half, col) {
  const p0=f.point(0,0), p1=f.point(1,0), ux=p1[0]-p0[0], uz=p1[2]-p0[2], n=f.normal;
  builder.quadFacing(f.point(x-half,y0,d-half),f.point(x,y0,d+half),f.point(x,y1,d+half),f.point(x-half,y1,d-half),col,[n[0]-ux,0,n[2]-uz]);
  builder.quadFacing(f.point(x,y0,d+half),f.point(x+half,y0,d-half),f.point(x+half,y1,d-half),f.point(x,y1,d+half),col,[n[0]+ux,0,n[2]+uz]);
}

// Pass 3 (boulevard-options.mjs, BOULEVARD.fine). A finish with `fine` (finishes.js) turns the new detail on,
// so the Prado and Mallorca rows, which bring their own finishes, are unchanged. fineOf() gives the builders
// of the fine tier (drawn inside BOULEVARD.fineRange only) or null.
const fineOf = (kit, c) => (c.fine && kit.fine) || null;
const gridOf = (w, t, panes) => (w - 2 * t) / Math.max(1, panes) <= 1.25;
const noise = (a, b, c = 0) => { const s = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453; return s - Math.floor(s); };
// A thin bar between two points of a wall, in wall coordinates (along, height).
function bar(builder, f, x0, y0, x1, y1, half, col, d) {
  const l = Math.hypot(x1 - x0, y1 - y0) || 1, nx = -(y1 - y0) / l * half, ny = (x1 - x0) / l * half;
  builder.quadFacing(f.point(x0 - nx, y0 - ny, d), f.point(x1 - nx, y1 - ny, d), f.point(x1 + nx, y1 + ny, d), f.point(x0 + nx, y0 + ny, d), col, f.normal);
}

// Openings sit behind the wall plane. The street wall of a kit house gains a plaster skin SKIN metres thick
// in front of the survey shell. cutSkin() reserves an opening in it; closeSkin() then builds the skin around
// every reserved opening with jamb, head and sill faces. A window, garage or door whose opening was reserved
// is drawn 3 cm in front of the old wall, so its glass stands about 11 cm behind the new wall face. An
// opening that cannot be reserved (too near an edge, above the eave, on a bay or another proud element,
// or overlapping another opening) is drawn in front of the wall as before.
const SKIN=.16;
function cutSkin(f,a,b,y0,y1,sill=false) {
  const s=f.skin;
  if(!s||a<.12||b>f.length-.12||y0<0||y1>s.top-.12||b-a<.3||y1-y0<.3)return false;
  if(s.holes.some(o=>a<o[1]+.12&&b>o[0]-.12&&y0<o[3]+.12&&y1>o[2]-.12))return false;
  s.holes.push([a,b,y0,y1,sill]);return true;
}
function closeSkin(shell,f,c) {
  const s=f.skin;
  if(!s||s.closed)return;
  s.closed=true;
  const w=f.length,top=s.top,holes=s.holes;
  const p0=f.point(0,0),p1=f.point(1,0),along=[p1[0]-p0[0],0,p1[2]-p0[2]],against=along.map(v=>-v);
  const xs=[...new Set([0,w,...holes.flatMap(o=>[o[0],o[1]])])].sort((p,q)=>p-q);
  const ys=[...new Set([0,top,...holes.flatMap(o=>[o[2],o[3]])])].sort((p,q)=>p-q);
  // Strips of wall between openings. A strip that keeps its two ends over several rows is one panel.
  const run=new Map();
  const flush=(keep,y)=>{for(const [key,v] of run)if(!keep.has(key)){panel(shell.matte,f,v[0],v[1],v[2],y,c.wall,0);run.delete(key);}};
  for(let j=0;j<ys.length-1;j++){
    const y0=ys[j],y1=ys[j+1],ym=(y0+y1)/2,strips=[];let start=null;
    for(let i=0;i<xs.length-1;i++){
      const xm=(xs[i]+xs[i+1])/2,open=holes.some(o=>xm>o[0]&&xm<o[1]&&ym>o[2]&&ym<o[3]);
      if(!open&&start===null)start=xs[i];
      if(start!==null&&(open||i===xs.length-2)){strips.push([start,open?xs[i]:xs[i+1]]);start=null;}
    }
    flush(new Set(strips.map(v=>v[0]+':'+v[1])),y0);
    for(const v of strips)if(!run.has(v[0]+':'+v[1]))run.set(v[0]+':'+v[1],[v[0],v[1],y0]);
  }
  flush(new Set(),top);
  // Reveals: slightly darker plaster, because the game has no ambient occlusion pass.
  const side=(x0,ya,x1,yb,dir,col=c.plinth)=>shell.matte.quadFacing(f.point(x0,ya,0),f.point(x1,yb,0),f.point(x1,yb,-SKIN),f.point(x0,ya,-SKIN),col,dir);
  // An opening with a sill has no bottom reveal: the top of the sill is that face.
  for(const [a,b,y0,y1,sill] of holes){
    side(a,y0,a,y1,along);side(b,y0,b,y1,against);side(a,y1,b,y1,[0,-1,0]);
    if(y0>.01&&!sill)side(a,y0,b,y0,[0,1,0]);
  }
  // Belt course at the first floor line (pass 3), stopped at every opening that crosses it.
  if(c.fine&&s.belt){
    let x0=0;
    for(const o of [...holes.filter(o=>o[2]<s.belt+.05&&o[3]>s.belt-.13).sort((p,q)=>p[0]-q[0]),[w,w]]){
      if(o[0]-x0>.3)ledge(shell.matte,f,x0,o[0],s.belt-.11,s.belt+.02,0,.055,c.trim,c.trim,(x0>0?1:0)|(o[0]<w?2:0));
      x0=Math.max(x0,o[1]);
    }
  }
  // The ends of the skin. Its top is under the eave, the roof or the parapet and is not drawn.
  side(0,0,0,top,against,c.wall);side(w,0,w,top,along,c.wall);
  // Plinth, stopped at every opening that reaches it.
  // An end at a garage or door opening is covered by the casing of that opening.
  let x0=0,cased=false;
  for(const o of [...holes.filter(o=>o[2]<.38).sort((p,q)=>p[0]-q[0]),[w,w,0,0,true]]){
    if(o[0]-x0>.02)ledge(shell.matte,f,x0,o[0],0,.38,-.025,.045,c.plinth,c.plinth,(cased?0:1)|(o[4]?2:0));
    if(o[1]>=x0){x0=o[1];cased=!o[4];}
  }
}

function window(kit, f, x, y, w, h, c, panes=2, base=.055, blinds=false) {
  const a=x-w/2,b=x+w/2, t=Math.min(.105,w*.06,h*.07);
  const cut=base===.055&&cutSkin(f,a,b,y,y+h,true), sillBack=cut?.03-SKIN:base, sillFront=cut?.07:base+.11;
  if(cut)base=.03-SKIN;
  const firstGlassTriangle = kit.glass.triangles;
  // In a recess the dark surround is behind the wall, so only a window on the wall face has one.
  if(!cut)panel(kit.matte,f,a-.065,b+.065,y-.07,y+h+.075,c.shadow,base);
  panel(kit.matte,f,a,b,y,y+h,c.sash,base+.013);
  panel(kit.glass,f,a+t,b-t,y+t,y+h-t,c.glass,base+.024);
  if(blinds) panel(kit.matte,f,a+t,b-t,y+h*.82,y+h-t,c.trim,base+.038);
  else panel(kit.glass,f,a+t,b-t,y+h*.74,y+h-t,c.skyGlass,base+.033);
  // Curtains behind the glass (pass 3). They are drawn with the glass, so a lit room still glows at night.
  const q=c.fine?f.point(x,y):null, pick=q?noise(q[0],q[2],y):1;
  if(c.fine&&!blinds&&w>.5){
    const ga=a+t,gb=b-t,gw=gb-ga;
    if(pick<.34){
      const dw=Math.min(.36,gw*.21);
      panel(kit.glass,f,ga,ga+dw,y+t,y+h-t,c.drape,base+.037);panel(kit.glass,f,gb-dw,gb,y+t,y+h-t,c.drape,base+.037);
    }else if(pick<.56)panel(kit.glass,f,ga,gb,y+h*.58,y+h-t,c.drape,base+.037);
    else if(pick<.72)panel(kit.glass,f,ga,gb,y+t,y+h*.74,c.sheer,base+.03);
  }
  kit.glass.recordRoom?.(firstGlassTriangle, f.point(x, y+h/2));
  for(let j=1;j<panes;j++){
    const k=a+w*j/panes;
    panel(kit.matte,f,k-.034,k+.034,y+t,y+h-t,c.sash,base+.043);
  }
  if (h>1.3 && panes>1) panel(kit.matte,f,a+t,b-t,y+h*.74-.025,y+h*.74+.025,c.sash,base+.047);
  ledge(kit.matte,f,a-.08,b+.08,y-.1,cut?y:y-.016,sillBack,sillFront,c.trim);
  if(!c.fine)return;
  // Painted casing round a recessed window: two jambs and a head on the wall face.
  if(cut){
    const cw=Math.min(.12,w*.1);
    panel(kit.matte,f,a-cw,a,y,y+h,c.trim,.018);panel(kit.matte,f,b,b+cw,y,y+h,c.trim,.018);
    panel(kit.matte,f,a-cw-.035,b+cw+.035,y+h,y+h+cw*1.2,c.trim,.024);
  }
  // Muntins (fine tier): divided lites over the whole sash, or in the top sash only.
  const fk=fineOf(kit,c);
  // A picture window keeps its big panes: only sashes with panes of 1.25 m or less are divided, and a fifth
  // of those stay plain.
  if(fk&&w>.6&&h>.8&&gridOf(w,t,panes)&&noise(q[2],q[0],y+3)>.2){
    const d=base+.05,half=.014,ga=a+t,gw=w-2*t,gy=y+t,gh=h-2*t,full=pick>.62||h<1.25;
    const cols=Math.max(panes*2,Math.round(gw/.44)),rows=Math.max(2,Math.round(gh/.47)),from=full?gy:y+h*.74;
    for(let i=1;i<cols;i++){
      if(panes>1&&(i*panes)%cols===0)continue;   // a mullion stands there already
      panel(fk.matte,f,ga+gw*i/cols-half,ga+gw*i/cols+half,from,gy+gh,c.sash,d);
    }
    for(let j=1;j<rows;j++){
      const yy=gy+gh*j/rows;
      if(yy<from+.08||Math.abs(yy-(y+h*.74))<.07)continue;
      panel(fk.matte,f,ga,ga+gw,yy-half,yy+half,c.sash,d);
    }
  }
}

// Semicircular window or doorway with a raised curved reveal, flat spring line and masonry sill.
function arch(kit, f, x, y, w, h, c, inside, d=.055) {
  const rad=w/2, spring=y+h-rad, a=x-rad,b=x+rad, t=Math.min(.13,w*.07);
  // A reserved arch keeps its raised trim on the wall face; everything inside the opening moves back.
  const cut=d===.055&&cutSkin(f,a,b,y,spring+rad,true), ring=cut?.02:d+.02, sillFront=cut?.07:d+.13;
  if(cut){
    d=.03-SKIN;
    panel(kit.matte,f,a-t,a,y,spring,c.trim,.02);panel(kit.matte,f,b,b+t,y,spring,c.trim,.02);
  }else panel(kit.matte,f,a-t,b+t,y,spring,c.trim,d);
  panel(kit.matte,f,a,b,y,spring+.012,inside,d+.022);
  const origin=f.point(x,spring,d+.022);
  const p0=f.point(0,0),p1=f.point(1,0),ux=p1[0]-p0[0],uz=p1[2]-p0[2];
  for(let j=0;j<12;j++){
    const t0=Math.PI*j/12,t1=Math.PI*(j+1)/12;
    const p=(angle,r,depth)=>f.point(x+Math.cos(angle)*r,spring+Math.sin(angle)*r,depth);
    kit.matte.triFacing(origin,p(t0,rad,d+.022),p(t1,rad,d+.022),inside,f.normal);
    kit.matte.quadFacing(p(t0,rad,ring),p(t0,rad+t,ring),p(t1,rad+t,ring),p(t1,rad,ring),c.trim,f.normal);
    if(cut){
      // The wall between the arc and the square corner of the reserved opening, and the curved soffit.
      const tm=(t0+t1)/2;
      kit.matte.triFacing(f.point(j<6?b:a,spring+rad,0),p(t0,rad,0),p(t1,rad,0),c.wall,f.normal);
      kit.matte.quadFacing(p(t0,rad,0),p(t1,rad,0),p(t1,rad,-SKIN),p(t0,rad,-SKIN),c.plinth,[-Math.cos(tm)*ux,-Math.sin(tm),-Math.cos(tm)*uz]);
    }
  }
  panel(kit.matte,f,x-.033,x+.033,y+.035,spring+rad*.65,c.sash,d+.04);
  panel(kit.matte,f,a,b,spring-.035,spring+.035,c.sash,d+.04);
  ledge(kit.matte,f,a-.08,b+.08,y-.1,cut?y:y-.025,d,sillFront,c.trim);
  const fk=fineOf(kit,c);
  if(fk&&inside!==c.shadow&&w>.7){
    // Fan lights in the head, an inner ring, and lites below the spring line.
    for(const angle of [Math.PI*.25,Math.PI*.75])bar(fk.matte,f,x+Math.cos(angle)*rad*.34,spring+Math.sin(angle)*rad*.34,x+Math.cos(angle)*rad*.97,spring+Math.sin(angle)*rad*.97,.014,c.sash,d+.045);
    for(let j=0;j<6;j++){
      const t0=Math.PI*j/6,t1=Math.PI*(j+1)/6;
      bar(fk.matte,f,x+Math.cos(t0)*rad*.34,spring+Math.sin(t0)*rad*.34,x+Math.cos(t1)*rad*.34,spring+Math.sin(t1)*rad*.34,.014,c.sash,d+.045);
    }
    const rows=Math.max(1,Math.round((spring-y)/.5));
    for(let j=1;j<rows;j++)panel(fk.matte,f,a+.03,b-.03,y+(spring-y)*j/rows-.014,y+(spring-y)*j/rows+.014,c.sash,d+.045);
    for(const k of [.25,.75])panel(fk.matte,f,a+w*k-.014,a+w*k+.014,y+.035,spring,c.sash,d+.045);
  }
  return cut;
}

function rails(kit,f,a,b,y,d,c) {
  ledge(kit.matte,f,a-.12,b+.12,y-.17,y+.02,0,d+.08,c.trim);
  ledge(kit.metal,f,a,b,y+.77,y+.82,d-.035,d+.035,c.rail);
  const count=Math.ceil((b-a)/.35);
  for(let i=0;i<=count;i++){
    const x=a+i*(b-a)/count;
    picket(kit.metal,f,x,y+.02,y+.78,d,.03,c.rail);
  }
  for (const x of [a,b]) ledge(kit.metal,f,x-.038,x+.038,y+.77,y+.82,.08,d,c.rail);
  const fk=fineOf(kit,c);
  if(fk){
    // Wrought-iron work between the pickets: a second rail, a row of rings under it and a belly scroll.
    ledge(fk.metal,f,a,b,y+.62,y+.645,d-.02,d+.02,c.rail,false,0);
    ledge(fk.metal,f,a,b,y+.13,y+.155,d-.02,d+.02,c.rail,false,0);
    for(let i=0;i<count;i++){
      const x0=a+i*(b-a)/count,x1=a+(i+1)*(b-a)/count,m=(x0+x1)/2,r=Math.min(.055,(x1-x0)*.3);
      for(let k=0;k<4;k++){
        const t0=Math.PI/2*k+Math.PI/4,t1=t0+Math.PI/2;
        bar(fk.metal,f,m+Math.cos(t0)*r,y+.705+Math.sin(t0)*r,m+Math.cos(t1)*r,y+.705+Math.sin(t1)*r,.009,c.rail,d+.012);
      }
      if(i%2===0){bar(fk.metal,f,x0+.03,y+.17,m,y+.39,.009,c.rail,d+.012);bar(fk.metal,f,m,y+.39,x1-.03,y+.6,.009,c.rail,d+.012);}
      else{bar(fk.metal,f,x0+.03,y+.6,m,y+.39,.009,c.rail,d+.012);bar(fk.metal,f,m,y+.39,x1-.03,y+.17,.009,c.rail,d+.012);}
    }
  }
}

function garage(kit,f,lot,c) {
  const w=f.length, left=Boolean(lot.seed % 2);
  const double=[201,255,289,295,325,425,479,561,585,699].includes(lot.address);
  const width=Math.min(w*(double?.61:.49),double?5.25:3.55);
  const centre=ELEVATIONS[lot.address]?.[3];
  const a=centre===undefined ? (left?w*.065:w-width-w*.065) : Math.max(.26,Math.min(w-width-.26,w*centre-width/2));
  const b=a+width,doorX=a>w-b ? a*.46 : b+(w-b)*.53;
  const h=Math.min(2.38,lot.height*.38);
  // The garage door stands back in the wall: the casing becomes two jambs and a head around the opening.
  const cutG=cutSkin(f,a,b,0,h), r=cutG?SKIN+.053:0;
  if(cutG){
    ledge(kit.matte,f,a-.13,a,0,h,-.04,.075,c.trim,false);ledge(kit.matte,f,b,b+.13,0,h,-.04,.075,c.trim,false);
    ledge(kit.matte,f,a-.13,b+.13,h,h+.15,-.04,.075,c.trim);
  }else ledge(kit.matte,f,a-.13,b+.13,0,h+.15,-.04,.075,c.trim);
  panel(kit.matte,f,a,b,.015,h,c.shadow,.083-r);
  if(f.skin)f.skin.ground=[[a-.13,b+.13]];   // ground-level wall a hedge must leave free (see hedge())
  const drop=BOULEVARD.aprons[lot.address];
  if(drop){
    // Concrete apron: the sidewalk falls `drop` below the sill, so a ramp runs from the door 2 m out to it.
    const ramp=rgb('#a9a69c'),x0=a-.13,x1=b+.13,d0=.093-r,d1=2;
    kit.matte.quadFacing(f.point(x0,0,d0),f.point(x0,-drop,d1),f.point(x1,-drop,d1),f.point(x1,0,d0),ramp,[0,1,0]);
    kit.matte.triFacing(f.point(x0,0,d0),f.point(x0,-drop,d0),f.point(x0,-drop,d1),ramp,f.point(-1,0).map((v,i)=>v-f.point(0,0)[i]));
    kit.matte.triFacing(f.point(x1,0,d0),f.point(x1,-drop,d1),f.point(x1,-drop,d0),ramp,f.point(1,0).map((v,i)=>v-f.point(0,0)[i]));
  }
  const kind=lot.seed%3, door=kit.b['garage'+kind];
  if (door) {
    // Textured door: U fits a whole number of panels (boards), V = 0 threshold, V = 1 head.
    const s=SURFACES['garage'+kind], span=b-a-.11, units=Math.max(2,Math.round(span/s.unitM));
    const o=f.point(a+.055,.04,.093-r);
    door.frame={o:o.map((v,i)=>v-axis(o,f.point(a+1.055,.04,.093-r),1)[i]*s.uOffset*span*s.perRepeat/units),
      u:axis(o,f.point(a+1.055,.04,.093-r),span*s.perRepeat/units),v:[0,1/(h-.09),0]};
    panel(door,f,a+.055,b-.055,.04,h-.05,c.garage,.093-r);
  } else panel(kit.matte,f,a+.055,b-.055,.04,h-.05,c.garage,.093-r);
  if (door) {
    // The map draws the joints, boards and lites.
  } else if (kind===0) {
    for(let j=1;j<=7;j++) panel(kit.matte,f,a+width*j/8-.015,a+width*j/8+.015,.05,h-.09,c.shadow,.107-r);
  } else {
    for(let j=1;j<=4;j++)panel(kit.matte,f,a+.065,b-.065,h*j/5-.017,h*j/5+.017,c.shadow,.107-r);
    if(kind===2){
      for(let j=0;j<4;j++)panel(kit.glass,f,a+width*(j+.22)/4,a+width*(j+.78)/4,h*.78,h*.91,c.glass,.111-r);
    }
  }
  const doorW=Math.min(1.12,w*.18);
  const steps=[165,201,235,245,265,271,325,393,445,451,455,465,475,515,575,619,669,839].includes(lot.address)?5:
    [137,145,151,215,311,351,485,501,627,685,699,761,777].includes(lot.address)?3:1;
  const lift=(steps-1)*.16;
  for(let j=0;j<steps;j++){
    const d=.08+(steps-j)*.27;
    ledge(kit.matte,f,doorX-doorW*.68,doorX+doorW*.68,j*.16,(j+1)*.16,.06,d,c.stone,c.stone,steps>=3?0:3);  // cheek walls cover the ends
  }
  if(steps>=3){
    for(const edge of [-1,1]){
      const sideAt=doorX+edge*(doorW*.68+.07);
      for(let j=0;j<steps;j++) ledge(kit.matte,f,sideAt-.07,sideAt+.07,j*.16,(j+1)*.16+.3,.08,.08+(steps-j)*.27,c.plinth);
    }
  }
  const stair=doorW*.68+(steps>=3?.14:0);
  f.skin?.ground?.push([doorX-stair,doorX+stair]);
  let back=0;
  if(['arched','gabled','turret','loggia'].includes(lot.style)){
    if(arch(kit,f,doorX,lift+.09,doorW+.28,h+.24,c,c.shadow))back=SKIN+.025;
  } else {
    const dA=doorX-doorW*.55,dB=doorX+doorW*.55,dT=lift+h+.08;
    if(cutSkin(f,dA,dB,lift+.085,dT)){
      back=SKIN+.042;
      ledge(kit.matte,f,doorX-doorW*.65,dA,lift+.07,dT,-.015,.06,c.trim,false);
      ledge(kit.matte,f,dB,doorX+doorW*.65,lift+.07,dT,-.015,.06,c.trim,false);
      ledge(kit.matte,f,doorX-doorW*.65,doorX+doorW*.65,dT,lift+h+.18,-.015,.06,c.trim);
    }else ledge(kit.matte,f,doorX-doorW*.65,doorX+doorW*.65,lift+.07,lift+h+.18,-.015,.06,c.trim);
    panel(kit.matte,f,dA,dB,lift+.085,dT,c.shadow,.072-back);
  }
  panel(kit.matte,f,doorX-doorW/2,doorX+doorW/2,lift+.12,lift+h-.06,c.door,.117-back);
  panel(kit.glass,f,doorX-doorW*.33,doorX+doorW*.33,lift+h*.59,lift+h-.23,c.glass,.127-back);
  panel(kit.metal,f,doorX+doorW*.28,doorX+doorW*.32,lift+.88,lift+1.10,c.trim,.145-back);
  const fk=fineOf(kit,c);
  if(fk){
    // Door panels, a wall lantern and the number plate.
    const dark=c.door.map(v=>v*.72);
    for(const [y0,y1] of [[lift+.22,lift+h*.5],[lift+h*.62,lift+h-.16]])
      for(const k of [-1,1])panel(fk.matte,f,doorX+k*doorW*.25-doorW*.17,doorX+k*doorW*.25+doorW*.17,y0,Math.min(y1,lift+h*.56),dark,.121-back);
    const side=doorX<w/2?1:-1,lx=doorX+side*(doorW*.68+.36),ly=lift+1.72;
    if(lx>.3&&lx<w-.3&&!f.skin?.holes.some(o=>lx>o[0]-.15&&lx<o[1]+.15&&ly<o[3]+.1&&ly+.34>o[2]-.1)){
      ledge(fk.metal,f,lx-.035,lx+.035,ly+.3,ly+.34,0,.17,c.rail);
      ledge(fk.metal,f,lx-.085,lx+.085,ly,ly+.045,.06,.25,c.rail);ledge(fk.metal,f,lx-.1,lx+.1,ly+.25,ly+.3,.045,.265,c.rail);
      ledge(fk.glass,f,lx-.07,lx+.07,ly+.045,ly+.25,.075,.235,rgb('#f2deae'),false);
      panel(fk.matte,f,lx-.13,lx+.13,ly-.32,ly-.2,rgb('#26241f'),.012);
    }
  }
}

function bay(kit,lot,f,c,center,width,depth,bottom,top,cedar=false,minCenterPanes=1) {
  const a=center-width/2,b=center+width/2,slant=Math.min(width*.22,.9);
  const local=[[a,0],[a+slant,depth],[b-slant,depth],[b,0]];
  const ring=local.map(([x,d])=>{ const p=f.point(x,0,d);return [p[0],p[2]]; });
  kit.matte.prism(ring,lot.base+bottom,lot.base+top,cedar?c.cedar:c.wall,{top:c.roof});
  kit.matte.prism(ring,lot.base+bottom-.13,lot.base+bottom,cedar?c.wood:c.trim);
  // The facets stand on f. When f is the outside of the plaster skin they move forward with it.
  const out=f.skin?SKIN:0;
  const faces=local.slice(0,-1).map((v,i)=>face(lot,[v[0]-f.length/2,v[1]+out],[local[i+1][0]-f.length/2,local[i+1][1]+out]));
  const dy=(top-bottom)/lot.floors;
  for(let j=0;j<lot.floors;j++){
    for(const [i,facet] of faces.entries()){
      const gap=i===1?.25:.14;
      const width=facet.length-gap;
      if(width<.38)continue;
      window(kit,facet,facet.length/2,bottom+j*dy+.30,width,dy*.68,c,i===1?Math.max(minCenterPanes,Math.round(width/1.25)):1,.045,(j+lot.seed+i)%9===0);
      if(cedar){
        for(let k=1;k<=4;k++){
          const y=bottom+(j+1)*dy-k*.085;
          panel(kit.matte,facet,0,facet.length,y,y+.018,c.wood,.05);
        }
      }
    }
  }
  kit.matte.prism(ring,lot.base+top,lot.base+top+.12,cedar?c.wood:c.trim,{top:c.roof});
}

// The eave of a clay tile roof (fine tier): the round butt of every cover tile, proud of the eave line, and
// the rafter tails under the overhang. (a, b) along the wall; the eave is at height `edge`, `d` metres out;
// the roof climbs `rise` over `run` metres back.
function eaveTiles(fk,f,c,a,b,edge,d,rise,run) {
  const pitch=.29,n=Math.max(2,Math.round((b-a)/pitch)),step=(b-a)/n,len=Math.hypot(rise,run),sy=rise/len,sd=-run/len;
  const lit=c.tile.map(v=>Math.min(1,v*1.12)),dark=c.tile.map(v=>v*.5);
  for(let i=0;i<n;i++){
    const x0=a+step*(i+.2),x1=a+step*(i+.8),xm=(x0+x1)/2,y0=edge+.012,y1=edge+.075,y2=edge+.105,out=d+.05;
    // Butt of the cover tile: a low arch in three faces, then its back running up the slope.
    fk.matte.quadFacing(f.point(x0,y0,out),f.point(x1,y0,out),f.point(x1,y1,out),f.point(x0,y1,out),dark,f.normal);
    fk.matte.triFacing(f.point(x0,y1,out),f.point(x1,y1,out),f.point(xm,y2,out),dark,f.normal);
    const up=.62;
    fk.matte.quadFacing(f.point(x0,y1,out),f.point(xm,y2,out),f.point(xm,y2+sy*up,out+sd*up),f.point(x0,y1+sy*up,out+sd*up),lit,[0,1,0]);
    fk.matte.quadFacing(f.point(xm,y2,out),f.point(x1,y1,out),f.point(x1,y1+sy*up,out+sd*up),f.point(xm,y2+sy*up,out+sd*up),c.tile,[0,1,0]);
  }
  if(d<.3)return;
  for(let x=a+.35;x<b-.2;x+=.61)ledge(fk.matte,f,x-.045,x+.045,edge-.15,edge-.012,0,d-.03,c.soffit,false);
}

// A stucco chimney with a cap and a clay pot, behind the street roof (shell tier: it shows on the skyline).
function chimney(shell,lot,f,c,eave,top) {
  const w=f.length,x=noise(lot.seed,5)>.5?w*.15:w*.85,cw=Math.min(.86,w*.12),back=-2.3-noise(lot.seed,6)*1.1;
  const deep=Math.max(...lot.shell.map(([px,pz])=>-((px-lot.x)*lot.nx+(pz-lot.z)*lot.nz)));
  if(deep<-back+1.4||w<5)return;
  const rise=top+.85+noise(lot.seed,7)*.5;
  solid(shell.matte,f,x-cw/2,x+cw/2,eave-.15,rise,back-.6,back,c.wall,c.roof);
  solid(shell.matte,f,x-cw/2-.07,x+cw/2+.07,rise,rise+.12,back-.67,back+.07,c.trim);
  solid(shell.matte,f,x-.15,x+.15,rise+.12,rise+.46,back-.45,back-.15,c.tile,c.shadow);
}

// A canvas awning over a window (detail tier): the sloped cloth, a valance and two cheeks.
function awning(kit,f,c,a,b,y) {
  const out=.78,drop=.5,top=[f.point(a,y+.22,.03),f.point(b,y+.22,.03)],low=[f.point(a,y+.22-drop,out),f.point(b,y+.22-drop,out)];
  const p0=f.point(0,0),p1=f.point(1,0),along=[p1[0]-p0[0],0,p1[2]-p0[2]],against=along.map(v=>-v),pale=c.awning.map(v=>Math.min(1,v*1.25+.03));
  kit.matte.quadFacing(top[0],top[1],low[1],low[0],c.awning,[f.normal[0],1,f.normal[2]]);
  kit.matte.quadFacing(low[0],low[1],f.point(b,y+.22-drop-.17,out),f.point(a,y+.22-drop-.17,out),pale,f.normal);
  kit.matte.triFacing(top[0],low[0],f.point(a,y+.22-drop,.03),c.awning,against);
  kit.matte.triFacing(top[1],low[1],f.point(b,y+.22-drop,.03),c.awning,along);
}

function pitched(kit,lot,f,c,edge,height,wide,offset,frontGable=false, slate=false) {
  const a=offset,b=offset+wide,d=.23,back=-Math.min(4.1,wide*.53);
  const tile=slate?c.slate:c.tile;
  // Textured roof: V = 0 on the eave line, +V up-slope, U along the eave (courses run along U).
  const key=slate?'roofSlate':'roofTile', roof=kit.b[key]??kit.matte, size=SURFACES[key].sizeM;
  const frame=(o,along,up)=>{ if(roof!==kit.matte) roof.frame={o,u:axis(o,along,size),v:axis(o,up,size),uv0:[0,SURFACES[key].vEave??0]}; };
  if(frontGable){
    const peak=(a+b)/2;
    kit.matte.triFacing(f.point(a,edge,d),f.point(b,edge,d),f.point(peak,edge+height,d),c.wall,f.normal);
    frame(f.point(a-.08,edge,d+.12),f.point(a-.08,edge,back),f.point(peak,edge+height,d+.12));
    roof.quadFacing(f.point(a-.08,edge,d+.12),f.point(peak,edge+height,d+.12),f.point(peak,edge+height,back),f.point(a-.08,edge,back),tile,[0,1,0]);
    frame(f.point(b+.08,edge,d+.12),f.point(b+.08,edge,back),f.point(peak,edge+height,d+.12));
    roof.quadFacing(f.point(peak,edge+height,d+.12),f.point(b+.08,edge,d+.12),f.point(b+.08,edge,back),f.point(peak,edge+height,back),tile,[0,1,0]);
  }else{
    frame(f.point(a,edge,d),f.point(b,edge,d),f.point(a,edge+height,back));
    roof.quadFacing(f.point(a,edge,d),f.point(b,edge,d),f.point(b,edge+height,back),f.point(a,edge+height,back),tile,[0,1,0]);
    for(let j=1;j<=5 && roof===kit.matte;j++){
      const s=j/6, q=s+.017;
      kit.matte.quadFacing(f.point(a,edge+height*s+.014,d+(back-d)*s),f.point(b,edge+height*s+.014,d+(back-d)*s),f.point(b,edge+height*q+.014,d+(back-d)*q),f.point(a,edge+height*q+.014,d+(back-d)*q),slate?c.roof:c.wood,[0,1,0]);
    }
    for(const l of [a,b]){
      const normal=l===a?[-lot.ux,0,-lot.uz]:[lot.ux,0,lot.uz];
      kit.matte.triFacing(f.point(l,edge,d),f.point(l,edge+height,back),f.point(l,edge,back),c.wall,normal);
    }
    const fk=!slate&&fineOf(kit,c);
    if(fk&&wide>1.2)eaveTiles(fk,f,c,a,b,edge,d,height,d-back);
  }
}

// Clay tile pent on a flat parapet (boulevard-options.mjs): one tile slope, a dark soffit under its
// overhang and two trim ends. The top edge tucks under the parapet cap at `y + rise`.
function coping(kit,lot,f,c,y,a,b,out=BOULEVARD.coping.out,rise=BOULEVARD.coping.rise) {
  const roof=kit.b.roofTile??kit.matte, size=SURFACES.roofTile.sizeM, back=.15;
  const lo0=f.point(a,y,out),lo1=f.point(b,y,out),hi0=f.point(a,y+rise,back),hi1=f.point(b,y+rise,back);
  if(roof!==kit.matte)roof.frame={o:lo0,u:axis(lo0,lo1,size),v:axis(lo0,hi0,size),uv0:[0,SURFACES.roofTile.vEave??0]};
  roof.quadFacing(lo0,lo1,hi1,hi0,c.tile,[0,1,0]);
  kit.matte.quadFacing(lo0,lo1,f.point(b,y,back),f.point(a,y,back),c.wood,[0,-1,0]);
  for(const [l,n] of [[a,[-lot.ux,0,-lot.uz]],[b,[lot.ux,0,lot.uz]]])
    kit.matte.triFacing(f.point(l,y,out),f.point(l,y+rise,back),f.point(l,y,back),c.trim,n);
  const fk=fineOf(kit,c);
  if(fk)eaveTiles(fk,f,c,a,b,y,out,rise,out-back);
}

// A clipped hedge in front of the widest free span of the ground-floor wall (boulevard-options.mjs): free of
// every opening that reaches the ground and of the garage casing, apron and door steps. Its foot goes .5 m
// below the lot base, so it stands on the sidewalk where the sidewalk falls below the base.
function hedge(kit,f) {
  const s=f.skin;if(!s)return;
  const used=[...s.holes.filter(o=>o[2]<.85).map(o=>[o[0],o[1]]),...(s.ground??[])].sort((p,q)=>p[0]-q[0]);
  let best=null,x=0;
  for(const [a,b] of [...used,[f.length,f.length]]){
    if(a-x>=BOULEVARD.hedgeSpan&&(!best||a-x>best[1]-best[0]))best=[x,a];
    x=Math.max(x,b);
  }
  // Front, top and two ends (8 triangles): the face toward the wall is never seen from the street.
  // With BOULEVARD.planting the leafy hedge of ../marina-boulevard stands here instead (see garden()).
  if(best&&!BOULEVARD.planting)ledge(kit.matte,f,best[0]+.2,best[1]-.2,-.5,.85,.25,.85,rgb('#3f5536'));
}

// The front garden of a lot (pass 3): every free span of the ground-floor wall, for ../marina-boulevard to
// plant. A planting bed with a concrete edge stands in each span of a metre or more (detail tier).
function garden(kit,lot,f,c) {
  const s=f.skin;if(!s)return;
  const used=[...s.holes.filter(o=>o[2]<.85).map(o=>[o[0]-.15,o[1]+.15]),...(s.ground??[])].sort((p,q)=>p[0]-q[0]);
  const spans=[],nooks=[];let x=.12;
  for(const [a,b] of [...used,[f.length-.12,f.length]]){
    if(a-x>=1)spans.push([x,a]);
    else if(a-x>=.5)nooks.push([x,a]);
    x=Math.max(x,b);
  }
  const soil=rgb('#4b4034'),edge=rgb('#a9a498'),depth=BOULEVARD.gardenDepth;
  for(const [a,b] of spans)ledge(kit.matte,f,a+.05,b-.05,-.5,.1,.05,depth,edge,soil);
  // A narrow strip between two openings holds a terracotta pot (the plant comes from ../marina-boulevard).
  for(const [a,b] of nooks){
    const p=f.point((a+b)/2,0,.42);
    kit.matte.cylinder(p[0],p[1]-.02,p[2],.2,.4,c.pot,7);
    kit.matte.cylinder(p[0],p[1]+.36,p[2],.235,.06,c.pot.map(v=>v*.85),7,false);
  }
  lot.garden={spans,nooks,depth,width:f.length,point:(along,y,d)=>f.point(along,y,d)};
}

// The back slope of a shed tile roof (pitched, not a front gable): from the ridge down to the flat roof
// behind it, so the roof reads as a ridge from the air. Skipped where the lot is too shallow for it.
function hipBack(kit,lot,f,c,edge,height,wide,offset,slate=false) {
  const a=offset,b=offset+wide,d=.23,back=-Math.min(4.1,wide*.53),foot=2*back-d;
  const deep=Math.max(...lot.shell.map(([x,z])=>-((x-lot.x)*lot.nx+(z-lot.z)*lot.nz)));
  if(deep<-foot+.6)return;
  const key=slate?'roofSlate':'roofTile',roof=kit.b[key]??kit.matte,size=SURFACES[key].sizeM,tile=slate?c.slate:c.tile;
  const o=f.point(b,edge,foot);
  if(roof!==kit.matte)roof.frame={o,u:axis(o,f.point(a,edge,foot),size),v:axis(o,f.point(b,edge+height,back),size),uv0:[0,SURFACES[key].vEave??0]};
  roof.quadFacing(f.point(a,edge+height,back),f.point(b,edge+height,back),f.point(b,edge,foot),f.point(a,edge,foot),tile,[0,1,0]);
  for(const l of [a,b]){
    const normal=l===a?[-lot.ux,0,-lot.uz]:[lot.ux,0,lot.uz];
    kit.matte.triFacing(f.point(l,edge,back),f.point(l,edge+height,back),f.point(l,edge,foot),c.wall,normal);
  }
}

function exposedReturns(kit,lot,c,records,bottom,eave) {
  const shell=lot.shell, sign=Math.sign(ringArea(shell));
  const local=([x,z])=>[(x-lot.x)*lot.ux+(z-lot.z)*lot.uz,(x-lot.x)*lot.nx+(z-lot.z)*lot.nz];
  for(let i=0;i<shell.length;i++) {
    const A=shell[i], B=shell[(i+1)%shell.length], dx=B[0]-A[0], dz=B[1]-A[1], len=Math.hypot(dx,dz);
    if(len<2.0)continue;
    const outside=[sign*dz/len,-sign*dx/len];
    const forward=outside[0]*lot.nx+outside[1]*lot.nz;
    let a=local(A),b=local(B);
    const setback=-(a[1]+b[1])*.5;
    if(forward<-.75||Math.max(a[1],b[1]) < -14)continue;
    // A wide lot can have a second street room several metres behind an oriel.
    // Decorate that wall separately, while excluding the primary frontage at zero.
    const streetReturn=forward>.75;
    if(streetReturn&&(setback<.35||setback>9.5))continue;
    // Check each window independently. Neighbouring party walls and small light wells
    // do not receive a row of exposed side windows.
    let f=face(lot,a,b);
    if(f.normal[0]*outside[0]+f.normal[2]*outside[1]<0)f=face(lot,b,a);
    if(streetReturn&&len>2.7){
      const far=f.point(len*.5,0,.8);
      if(records.some(n=>n.id!==lot.id && pointInRing(far[0],far[2],n.footprint)))continue;
      const step=(eave-bottom-.14)/lot.floors;
      for(let k=0;k<lot.floors;k++){
        const multi=k===lot.floors-1&&len>5;
        if(multi)for(const fraction of [.27,.73])window(kit,f,len*fraction,bottom+k*step+.34,len*.31,step*.61,c,2);
        else window(kit,f,len*.5,bottom+k*step+.34,len*.68,step*.62,c,3);
      }
      if(lot.address===611){
        const a=len*.17,b=len*.83;
        panel(kit.matte,f,a,b,.015,2.25,c.garage,.08);
        for(let k=1;k<=4;k++)panel(kit.matte,f,a,b,k*.43,k*.43+.03,c.shadow,.095);
      }else if(len>3.6){
        window(kit,f,len*.5,.88,Math.min(2.0,len*.57),1.28,c,2);
      }
      solid(kit.matte,f,0,len,eave-.08,eave+.10,-.12,.12,c.trim,c.roof);
      if(['gabled','arched','loggia'].includes(lot.style))
        pitched(kit,lot,f,c,eave+.10,Math.min(.58,len*.11),len,0);
      continue;
    }
    const count=Math.max(1,Math.floor(len/3.3));
    for(let j=0;j<count;j++){
      const u=(j+.5)*len/count, q=f.point(u,0,1.45);
      if(local([q[0],q[2]])[1]<-15)continue;
      if(records.some(neighbour=>neighbour.id!==lot.id && pointInRing(q[0],q[2],neighbour.footprint)))continue;
      const step=(eave-bottom-.14)/lot.floors;
      for(let k=0;k<lot.floors;k++) window(kit,f,u,bottom+k*step+.48,Math.min(1.55,len/count*.58),
        Math.min(step*.58,1.7),c,(j+k+lot.seed)%3===0?1:2,.035);
    }
  }
}

function towers(kit,lot,f,c,eave) {
  for(const x of [f.length*.16,f.length*.84]){
    const y=eave-.15, r=Math.min(1.45,f.length*.10);
    const ring=[];
    for(let j=0;j<8;j++){
      const ang=j*Math.PI/4, p=f.point(x+r*Math.cos(ang),0,-r*.7+r*Math.sin(ang));
      ring.push([p[0],p[2]]);
    }
    kit.matte.prism(ring,lot.base+y,lot.top+.4,c.trim,{top:c.tile});
    const cap=f.point(x,lot.height+1.3,-r*.7);
    for(let j=0;j<8;j++){
      const a=ring[j],b=ring[(j+1)%8];
      kit.matte.triFacing([a[0],lot.top+.4,a[1]],[b[0],lot.top+.4,b[1]],cap,c.tile,[0,1,0]);
    }
  }
}

// Marina Boulevard, Figure 47 of SF Planning's historic context statement.
// Each foreground projection is part of a measured lot. The chimney can be the
// highest survey point even when the tiled street eave is considerably lower.
function marina600Face(shell,kit,lot,f,c,bottom,eave) {
  const w=f.length,upper=(eave-bottom)/2;
  const dark={...c,sash:rgb('#504e45'),trim:rgb('#8e8779')};
  const roofRun=Math.min(1.42,w*.33),rise=lot.address===619?.67:.81;
  const clay=lot.address===619?rgb('#645f54'):rgb('#975f4d');
  const roof={...c,tile:clay,wood:rgb('#604e43')};
  shell.matte.quadFacing(f.point(-.21,eave,.31),f.point(w+.21,eave,.31),
    f.point(w+.13,eave+rise,-roofRun),f.point(-.13,eave+rise,-roofRun),clay,[0,1,0]);
  solid(shell.matte,f,-.20,w+.20,eave-.11,eave+.025,.14,.37,roof.wood);
  for(let at=-.17;at<w+.20;at+=.19){
    const a=f.point(at,eave+.025,.23),b=f.point(at,eave+rise+.025,-roofRun);
    kit.matte.beam(...a,...b,.070,.056,clay);
  }

  if(lot.address===601){
    window(kit,f,w*.50,bottom+.32,w*.76,upper*.61,c,3);
    const deck=bottom+upper-.06,depth=1.04;
    solid(kit.matte,f,.04,w-.04,deck-.15,deck+.05,0,depth,c.trim);
    for(let i=0;i<8;i++){
      const x=w*(.075+i*.121);
      solid(kit.matte,f,x-.105,x+.105,deck-.43,deck-.10,.07,depth*.83,c.wood);
    }
    const span=(w-.30)/3,lower=deck+.09,h=eave-lower;
    for(let i=0;i<3;i++){
      const x=.15+(i+.50)*span;
      arch(kit,f,x,lower,span*.92,h*.86,c,c.shadow,.065);
      window(kit,f,x,lower+.18,span*.67,h*.66,dark,2,.115);
      solid(kit.matte,f,x-span*.33,x+span*.33,lower+.14,lower+.39,depth*.69,depth*.97,c.wood);
      for(let k=0;k<5;k++){
        const p=f.point(x+span*(k-2)*.12,lower+.47+.09*Math.sin(k),depth*.91);
        kit.matte.ball(...p,.18,rgb(k%2?'#506048':'#69714c'),1.1,0);
      }
    }
    for(let j=0;j<=3;j++){
      const x=.15+j*span;
      solid(kit.matte,f,x-.12,x+.12,lower,eave,.58,.92,c.trim);
      solid(kit.matte,f,x-.18,x+.18,eave-.38,eave-.18,.52,1.01,c.trim);
    }
    rails(kit,f,.11,w-.11,deck,depth,c);
    const x=w*.085;
    solid(shell.matte,f,x-.39,x+.39,eave+.18,lot.height+.28,-roofRun,-roofRun+.82,c.wall);
    solid(kit.matte,f,x-.26,x+.26,lot.height-.19,lot.height+.11,-roofRun+.81,-roofRun+.84,c.shadow);
    const chimney=face(lot,[x-.48-w/2,-roofRun+.88+SKIN],[x+.48-w/2,-roofRun+.88+SKIN]);
    pitched(shell,lot,chimney,roof,lot.height+.22,.28,.96,0,true);
  }else if(lot.address===611){
    const archHeight=Math.min(2.98,upper*.84);
    arch(kit,f,w*.53,bottom+.16,w*.49,archHeight,dark,c.skyGlass);
    const canopy=bottom+upper-.085;
    pitched(kit,lot,f,roof,canopy,.37,w*.84,w*.08);
    solid(kit.matte,f,w*.08,w*.92,canopy-.12,canopy+.014,.12,.40,roof.wood);
    window(kit,f,w*.50,canopy+.51,w*.43,upper*.48,dark,2);
    window(kit,f,w*.89,canopy+.51,w*.14,upper*.48,dark,1);
    solid(shell.matte,f,w*.20,w*.40,eave+.30,lot.height,-2.7,-1.7,c.wall);
  }else{
    const center=w*.68,wide=w*.53,left=center-wide/2,right=center+wide/2;
    const front=.92, cap=bottom+upper*.94;
    solid(shell.matte,f,left,right,bottom-.11,cap,-.05,front,c.wall);
    const g=face(lot,[left-w*.5,front+SKIN],[right-w*.5,front+SKIN]);
    pitched(kit,lot,g,roof,cap,Math.min(1.2,upper*.36),wide+.20,-.10,true);
    solid(kit.matte,g,-.08,wide+.08,cap-.13,cap+.05,-.03,.18,c.trim);
    window(kit,g,wide*.50,bottom+.34,wide*.76,upper*.61,dark,3);
    window(kit,f,w*.185,bottom+.41,w*.22,upper*.52,dark,2);
    window(kit,f,w*.185,cap+.51,w*.22,upper*.48,dark,2);
    rails(kit,f,w*.04,w*.34,cap+.44,.43,c);
    solid(shell.matte,f,w*.69,w*.80,eave+.3,lot.height+.14,-2.8,-2.13,c.wall);
  }
  const planted=lot.address===601?[.13,.70]:lot.address===611?[.34]:[.20];
  for(const station of planted){
    const p=f.point(w*station,0,2.10),bark=rgb('#786955');
    kit.matte.cylinder(p[0],p[1]+.02,p[2],.095,2.25,bark,7);
    for(let j=0;j<12;j++){
      const angle=j*2.39996,r=Math.sqrt((j+.2)/12)*.83;
      kit.matte.ball(p[0]+Math.cos(angle)*r,p[1]+2.59+.15*Math.cos(j*1.7),
        p[2]+Math.sin(angle)*r,.53+.08*Math.cos(j*2),rgb(j%3?'#51603f':'#637048'),1.08,0);
    }
  }
}

export function buildHouse(shell, kit, lot, neighbours=[]) {
  const c=finish(lot), w=lot.width, h=lot.height;
  shell.trimColour=kit.trimColour=c.trim;   // routeTrim (surfaces.js) sends these triangles to the trim surface
  let f=face(lot,[-w/2,0],[w/2,0]);
  const style=lot.style;
  // Footing below the shell: closes the see-through slot where the sidewalk falls below the lot's base
  // (685 Marina Blvd garage, survey repair 2026-11-30). Hidden wherever the ground is at or above the base.
  shell.matte.prism(lot.shell,lot.base-1.2,lot.base+.005,c.plinth,{top:false});
  const photo = getPhotoFrontage(lot.id);
  if (photo) {
    const eave = h * photo.shellHeight;
    shell.matte.prism(lot.shell,lot.base,lot.base+eave,c.wall,{top:c.roof});
    exposedReturns(kit,lot,c,neighbours,Math.min(3.05,h*.43),eave);
    addPhotoFrontage(shell,kit,lot,photo);
    return;
  }
  const tiled=lot.address===155||['gabled','loggia','arched','turret','tudor','dormer','corner-towers'].includes(style)
    || (style==='classical'&&lot.seed%2===1) || lot.address===611;
  const roofRise=style==='tudor'?Math.min(h*.31,3.05):lot.address===155?Math.min(h*.24,2.22):tiled?Math.min(h*.2,1.75):.24;
  const marina600=[601,611,619].includes(lot.address);
  const eave=marina600 ? h-({601:1.45,611:2.34,619:1.58}[lot.address]) : h-roofRise, bottom=Math.min(3.05,h*.43), upper=(eave-bottom-.14)/lot.floors;
  shell.matte.prism(lot.shell,lot.base,lot.base+eave,c.wall,{top:c.roof});
  // From here the street face is the outside of the plaster skin (see cutSkin). closeSkin() builds the skin
  // and the plinth once every opening is known.
  f=face(lot,[-w/2,SKIN],[w/2,SKIN]);f.skin={holes:[],top:eave};
  if(c.fine&&!marina600&&!['moderne','ribbon','tudor'].includes(style))f.skin.belt=bottom-.12;
  if(!marina600&&tiled){
    pitched(shell,lot,f,c,eave,roofRise,w+.16,-.08,style==='tudor',style==='tudor'||style==='classical');
    if(BOULEVARD.hipBack&&style!=='tudor')hipBack(shell,lot,f,c,eave,roofRise,w+.16,-.08,style==='classical');
  }else if(!marina600){
    solid(shell.matte,f,0,w,eave-.12,h,-.6,.15,c.trim,c.roof);
    if(BOULEVARD.tileCoping&&BOULEVARD.copingStyles.includes(style)&&!BOULEVARD.copingSkip.includes(lot.address))
      coping(shell,lot,f,c,h-BOULEVARD.coping.drop,-.06,w+.06);
  }

  exposedReturns(kit,lot,c,neighbours,bottom,eave);
  if(style==='corner-towers') towers(shell,lot,f,c,eave);
  if(style==='dormer'&&!marina600) pitched(shell,lot,f,c,eave-.18,.97,w*.47,w*.26,true,true);
  if(lot.address===499){
    for(const t of [.11,.30,.70,.89])window(kit,f,w*t,.55,w*.13,1.48,c,2);
    arch(kit,f,w*.50,.08,Math.min(2.2,w*.19),2.65,c,c.door);
  }else garage(kit,f,lot,c);
  if(marina600){
    marina600Face(shell,kit,lot,f,c,bottom,eave);
    closeSkin(shell,f,c);
    return;
  }
  if(lot.address===479){
    const a=w*.26,b=a+Math.min(.72,w*.1);
    ledge(kit.matte,f,a,b,0,eave+.35,.28,.51,c.stone);
    for(let y=.25;y<eave;y+=.28)panel(kit.matte,f,a,b,y,y+.018,c.wood,.518);
    f.skin.ground?.push([a,b]);
  }
  if(BOULEVARD.hedges)hedge(kit,f);
  if(c.fine&&BOULEVARD.planting)garden(kit,lot,f,c);
  if(c.fine&&noise(lot.seed,4)<BOULEVARD.chimneys&&!['moderne','ribbon','terrace','corner-towers'].includes(style))chimney(shell,lot,f,c,eave,h);
  const depth=Math.min(1.2,lot.projection+.10), side=lot.seed%2;
  if(['canted','twin','timber'].includes(style)){
    const twin=style==='twin'&&w>6.9;
    if(twin){
      for(const x of [w*.26,w*.74])bay(kit,lot,f,c,x,w*.39,depth*.84,bottom,eave-.23);
    }else{
      const center=w*(side?.64:.36);
      bay(kit,lot,f,c,center,w*.57,depth,bottom,eave-.25,style==='timber');
      const small=w*(side?.155:.845);
      for(let i=0;i<lot.floors;i++)window(kit,f,small,bottom+upper*i+.37,w*.2,upper*.61,c,1);
    }
  }else if(style==='tudor'){
    const width=w*(lot.address===145?.68:.79),offset=(w-width)*.62,front=depth*.80;
    solid(kit.matte,f,offset,offset+width,bottom,eave,-.04,front,c.wall);
    const g=face(lot,[offset-w/2,front+SKIN],[offset+width-w/2,front+SKIN]);
    pitched(kit,lot,g,c,eave,roofRise,width+.12,-.06,true,true);
    window(kit,g,width*.5,bottom+.43,width*.79,(eave-bottom)*.69,c,3,.075);
    const beam=(x0,y0,x1,y1,d=.27)=>{
      const a=g.point(x0,y0,d),b=g.point(x1,y1,d);
      kit.matte.beam(...a,...b,.112,.102,c.wood);
    };
    for(const x of [width*.045,width*.5,width*.955])
      ledge(kit.matte,g,x-.073,x+.073,bottom,eave,-.015,.16,c.wood);
    for(const y of [bottom,bottom+.37,eave-.11])
      ledge(kit.matte,g,0,width,y,y+.10,-.015,.17,c.wood);
    beam(0,eave,width/2,eave+roofRise);beam(width/2,eave+roofRise,width,eave);
    panel(kit.matte,g,width/2-.065,width/2+.065,eave,eave+roofRise-.09,c.wood,.265);
    for(let j=0;j<4;j++){
      beam(j*width/4,bottom,(j+1)*width/4,bottom+.38,.18);
      if(lot.address===455)beam((j+1)*width/4,bottom,j*width/4,bottom+.38,.18);
    }
    for(const t of [.22,.78])beam(t*width,eave,t*width,eave+roofRise*.42);
  }else if(style==='terrace'){
    const rails=kit.metal,dr=Math.min(.84,depth);
    const dark={...c,sash:c.rail};
    for(let j=0;j<2;j++){
      const y=bottom+j*(eave-bottom)/2;
      ledge(kit.matte,f,w*.015,w*.985,y-.16,y+.12,-.07,dr+.15,c.plinth);
      window(kit,f,w*.68,y+.16,w*(j===0?.53:.40),(eave-bottom)*.34,dark,j===0?3:4);
      window(kit,f,w*.22,y+.16,w*.30,(eave-bottom)*.34,dark,2);
      for(let k=0;k<5;k++)ledge(rails,f,w*.025,w*.975,y+.33+k*.12,y+.355+k*.12,dr,dr+.035,c.rail);
      for(let k=0;k<=6;k++){const x=w*(.025+.95*k/6);ledge(rails,f,x-.024,x+.024,y+.13,y+.88,dr,dr+.05,c.rail);}
    }
  }else if(style==='ribbon'){
    const dark=lot.address===295||lot.address===561;
    const frame=dark?c.wood:c.trim;
    solid(kit.matte,f,w*.045,w*.955,bottom,eave-.08,-.04,.36,frame,c.roof);
    const sash={...c,sash:dark?c.rail:c.trim};
    for(let i=0;i<lot.floors;i++)
      window(kit,f,w*(lot.address===295?.45:.50),bottom+upper*i+.26,w*(lot.address===295?.72:.81),upper*.69,sash,lot.address===585?5:4,.39);
    if(lot.address===295)solid(kit.matte,f,w*.09,w*.92,eave-.06,eave+.12,-1.8,.39,c.wood);
  }else if(style==='turret'){
    const center=w*.53,turretW=w*.42,rad=turretW/2;
    const sides=[];
    for(let j=0;j<=8;j++){
      const ang=Math.PI*(1-j/8);sides.push([center+Math.cos(ang)*rad,.09+Math.sin(ang)*depth]);
    }
    const ring=sides.map(([u,d])=>{const p=f.point(u,0,d);return [p[0],p[2]];});
    kit.matte.prism(ring,lot.base+bottom-.08,lot.base+eave+.24,c.wall,{top:c.tile});
    const cap=f.point(center,h+.25,.10);
    for(let j=0;j<sides.length-1;j++){
      const p=sides[j],q=sides[j+1];
      kit.matte.triFacing(f.point(p[0],eave+.24,p[1]),f.point(q[0],eave+.24,q[1]),cap,c.tile,[0,1,0]);
    }
    const flatWidth=w*.24, centerFace=face(lot,[center-w/2-flatWidth/2,depth+.13+SKIN],[center-w/2+flatWidth/2,depth+.13+SKIN]);
    arch(kit,centerFace,flatWidth/2,bottom+.47,flatWidth*.94,Math.min(2.15,eave-bottom-.25),c,c.glass,.04);
    for(const t of [.13,.87])window(kit,f,t*w,bottom+.35,w*.15,Math.min(2.15,eave-bottom-.5),c,1);
  }else{
    const classic=style==='classical', rowCount=classic?3:Math.max(2,Math.min(style==='picture'?2:4,Math.round(w/3.15)));
    for(let i=0;i<lot.floors;i++){
      const y=bottom+upper*i, isTop=i===lot.floors-1;
      const elevation=ELEVATIONS[lot.address];
      const layout=lot.address===755 && lot.id==='201006.0021129' ? (isTop?'two-arches':'pair') : elevation ? (isTop && lot.floors>1 ? elevation[2] : elevation[1]) : null;
      if(layout==='loggia'||(!layout&&style==='loggia'&&isTop)){
        ledge(kit.matte,f,w*.09,w*.91,y+.03,y+upper*.82,-.025,.035,c.shadow);
        for(let j=0;j<3;j++)window(kit,f,w*(.23+.27*j),y+.15,w*.17,upper*.63,c,1,.06);
        for(let j=0;j<4;j++){
          const x=w*(.09+.82*j/3);ledge(kit.matte,f,x-.115,x+.115,y,y+upper*.85,.15,depth*.75,c.trim);
        }
        ledge(kit.matte,f,w*.055,w*.945,y+upper*.82,y+upper*.94,-.03,depth*.85,c.trim,c.tile);
        rails(kit,f,w*.08,w*.92,y,depth*.76,c);
        continue;
      }
      const counts={'single':1,'picture':1,'pair':2,'triplet':3,'four':4,'ribbon':2,'tall-casements':3,
        'arch':1,'two-arches':2,'arcade':3,'arch-and-sash':2};
      const n=counts[layout]??(style==='tudor'?2:rowCount);
      for(let j=0;j<n;j++){
        const pos=(j+.5)*w/n;
        const fraction=layout==='picture'?.67:layout==='single'?.36:layout==='arch'?.41:layout==='ribbon'?.91:
          layout==='tall-casements'?.48:style==='moderne'?.88:style==='picture'?.81:classic&&j===1?.80:.65;
        const windowW=w/n*fraction;
        const windowH=upper*(style==='picture'?.66:.68);
        if(['arch','two-arches','arcade'].includes(layout)||(layout==='arch-and-sash'&&j===1)||(!layout&&style==='arched'&&(!isTop||lot.floors===1))){
          arch(kit,f,pos,y+.33,Math.min(windowW,windowH*1.23),windowH,c,c.glass);
        }else{
          const panes=layout==='picture'?3:layout==='ribbon'?3:layout==='tall-casements'?2:style==='moderne'?2:style==='picture'?Math.max(1,Math.round(windowW/1.65)):classic?2:1;
          window(kit,f,pos,y+.33,windowW,windowH,c,panes,.055,(lot.seed+i+j)%7===0);
          if(c.fine&&j===Math.floor(n/2)){
            const lot01=noise(lot.seed,9+i);
            // One canvas awning on the street-room window of some houses; a Juliet balcony at the top floor of others.
            if(i===0&&lot.floors>1&&noise(lot.seed,8)<BOULEVARD.awnings&&style!=='moderne')awning(kit,f,c,pos-windowW/2-.12,pos+windowW/2+.12,y+.33+windowH);
            else if(isTop&&lot01<BOULEVARD.juliets&&!classic&&style!=='moderne'&&style!=='arched'&&windowW>1.1&&windowW<3.6)
              rails(kit,f,pos-windowW/2-.1,pos+windowW/2+.1,y+.33+.02,.3,c);
          }
          if(style==='tudor' || (style==='gabled'&&j===0&&lot.seed%2===0)){
            for(const edge of [-1,1]){
              const x=pos+edge*(windowW*.5+.16);
              panel(kit.matte,f,x-.09,x+.09,y+.31,y+.36+windowH,c.wood,.065);
            }
          }
        }
      }
      if((style==='arched'&&i===0)||(classic&&isTop&&lot.seed%3!==0)){
        rails(kit,f,w*.12,w*.88,y+.18,Math.min(.63,depth*.72),c);
      }else if(style==='moderne'){
        for(const dy of [0,.15])ledge(kit.matte,f,0,w,y-.025+dy,y+.045+dy,.02,.14,c.trim);
      }
    }
    if (classic) {
      for(const x of [w*.055,w*.945]){
        if(lot.address===155){
          for(let y=.35;y<eave-.2;y+=.54)ledge(kit.matte,f,x-.20,x+.20,y,y+.34,.01,.12,c.plinth);
        }
        ledge(kit.matte,f,x-.1,x+.1,bottom,eave-.15,.01,.13,c.trim);
        ledge(kit.matte,f,x-.18,x+.18,eave-.32,eave-.16,.01,.17,c.trim);
      }
    }
  }
  closeSkin(shell,f,c);
}

// Shared street-elevation geometry in local wall coordinates.
export { face, solid, panel, window, arch, bay, pitched, rails };
