import { DAVIS_EAST, DAVIS_SERVICE as site } from './davis-east-tile.mjs';

// The north end of 640 Davis has a utility door, screened intake and a short piece
// of the glazed arcade. Its surveyed wall and the residential bay share six finishes.
export function addDavisServiceWall(kit, parent, edge) {
  const axis = (wall) => {
    const dx = wall.southFoot.x - wall.northFoot.x, dz = wall.southFoot.z - wall.northFoot.z;
    const length = Math.hypot(dx, dz);
    return {x: dx / length, z: dz / length, length};
  };
  const own = axis(edge), base = axis(parent);
  const shelter = [], lamp = [];
  const top = Math.min(edge.northCap.y, edge.southCap.y) - site.grade;
  const foot = Math.min(edge.northFoot.y, edge.southFoot.y) - site.grade;
  const width = own.length;
  function face(material, tint, points) {
    // Match the two per-vertex lighting controls to the shared kit's fan triangulation.
    for (let i=1; i<points.length-1; i++) {
      for (const [u,y,d] of [points[0],points[i],points[i+1]]) {
        if (material === 'glass') shelter.push(y > 4 ? .96 : .30 + y*.11);
        if (material === 'warm') {
          const fold = (d-.186)/.032;
          const falloff = Math.exp(-.38*Math.abs(u-7.66) - .24*Math.abs(y-5.17));
          lamp.push((.72+fold*.74)*falloff*.92+.08);
        }
      }
    }
    kit.face(material,tint,points.map(([u,y,depth]) => {
    const x = edge.northFoot.x - parent.northFoot.x + u * own.x - depth * own.z;
    const z = edge.northFoot.z - parent.northFoot.z + u * own.z + depth * own.x;
    return [x * base.x + z * base.z, y + site.grade - DAVIS_EAST.grade, -x * base.z + z * base.x];
    }));
  }
  function panel(mat, tint, l, r, low, high, depth) {
    if (l < r && low < high) face(mat, tint, [[l,low,depth],[l,high,depth],[r,high,depth],[r,low,depth]]);
  }
  function surround(mat, tint, l, r, low, high, front, back, capped = true) {
    face(mat,tint,[[l,low,front],[l,high,front],[l,high,back],[l,low,back]]);
    face(mat,tint,[[r,low,back],[r,high,back],[r,high,front],[r,low,front]]);
    face(mat,tint,[[l,low,front],[l,low,back],[r,low,back],[r,low,front]]);
    if (capped) face(mat,tint,[[l,high,back],[l,high,front],[r,high,front],[r,high,back]]);
  }
  function solid(mat,tint,l,r,low,high,front,back) {
    panel(mat,tint,l,r,low,high,front);
    surround(mat,tint,l,r,low,high,front,back);
    panel(mat,tint,l,r,low,high,back);
  }
  const clay = 0xc6ada3, shade = 0x9a8176, frame = 0x423b34;
  const wall = (l,r,low,high,tint = clay) => panel('brick',tint,l,r,low,high,0);
  const [serviceL, serviceR] = site.equipment, [glassL, glassR] = site.glazing;
  const {equipmentHead: head, equipmentDepth: steel, glassDepth} = site;
  wall(0,serviceL,foot,head);
  wall(serviceL,serviceR,foot,.022,0x907b6c);
  wall(serviceR,glassL,foot,site.glassHead);
  wall(glassL,glassR,foot,.035,0x907b6c);
  wall(glassR,width,foot,site.glassHead);
  wall(0,serviceR,head,site.glassHead);
  surround('brick',shade,serviceL,serviceR,.022,head,0,steel+.14);
  // The right-hand leaf is full-height pressed steel. Its return behind the jamb
  // and the narrow contact shadow at the threshold are visible from the sidewalk.
  const doorEnd = site.doorEnd, leafFinish = 0x847e74, apronFinish = 0x68635c;
  panel('inner',0x272723,serviceL,serviceR,.022,head,steel+.13);
  solid('inner',leafFinish,serviceL+.036,doorEnd-.032,.050,head-.050,steel,steel+.018);
  solid('frame',0x4b453c,doorEnd-.058,doorEnd-.026,.057,head-.062,steel-.017,steel);
  solid('frame',0x68635a,serviceL+.27,serviceL+.32,.985,1.055,steel-.028,steel);
  solid('frame',0x7c7568,serviceL+.30,serviceL+.43,1.024,1.050,steel-.054,steel-.018);
  // Wide upper intake has three banks of sloping blades. A smaller return grille
  // interrupts the north end of the plain lower metal apron.
  const ventL = doorEnd+.020, ventR = serviceR-.040, upperBase = 1.70, smallR = ventL+1.04;
  const bankWidth = (ventR-ventL)/3;
  for (let i=0; i<3; i++) {
    const l = ventL+i*bankWidth, r = l+bankWidth;
    panel('inner',i === 1 ? 0x645f59 : apronFinish,l+.012,r-.012,i === 0 ? .58 : .048,upperBase-.050,steel);
  }
  panel('inner',apronFinish,smallR,ventL+bankWidth-.012,.048,.58,steel);
  function blades(l,r,low,high,count) {
    const back = steel+.106, nose = site.bladeNose, pitch = (high-low)/count;
    panel('inner',0x212723,l,r,low,high,back);
    for (let i=0; i<count; i++) {
      const y = low+pitch*i;
      face('inner',0x383a35,[[l,y,nose],[l,y+.43*pitch,back-.008],[r,y+.43*pitch,back-.008],[r,y,nose]]);
      panel('inner',i%4 === 2 ? 0x424239 : 0x383a35,l,r,y-.007,y+.007,nose);
    }
  }
  for (let i=0; i<3; i++) {
    const l = ventL+i*bankWidth, r = l+bankWidth;
    blades(l+.033,r-.033,upperBase,head-.090,9);
    solid('frame',0x3f3c35,l,l+.031,upperBase-.012,head-.055,site.dividerNose,steel+.115);
  }
  blades(ventL+.046,smallR-.045,.07,.55,4);
  solid('frame',0x49473e,ventL,ventR,upperBase-.056,upperBase-.012,steel-.032,steel+.10);
  // The short glazed end faces the waterfront. The dark bronze sash has a
  // narrow transom, a sill, two large panes and a shaded room behind it.
  surround('brick',shade,glassL,glassR,.035,site.glassHead,0,glassDepth+.045);
  const transom = site.glassHead-.78, mullion = glassL+(glassR-glassL)*.46;
  for (const [a,b] of [[glassL,glassL+.045],[mullion-.021,mullion+.021],[glassR-.045,glassR]]) {
    solid('frame',frame,a,b,.046,site.glassHead-.031,glassDepth-.061,glassDepth+.022);
  }
  for (const [a,b] of [[.045,.090],[transom,transom+.042],[site.glassHead-.075,site.glassHead-.031]]) {
    solid('frame',frame,glassL+.042,glassR-.042,a,b,glassDepth-.054,glassDepth+.022);
  }
  panel('glass',0x889594,glassL+.032,glassR-.032,.063,site.glassHead-.042,glassDepth);
  // Near the south corner the municipal shell folds back only 25 cm behind
  // this face. Keep linings and frames in front of the preserved back wall.
  const rear = .224;
  surround('inner',0x514e42,glassL,glassR,.033,site.glassHead+.003,glassDepth-.008,rear);
  panel('inner',0x43493f,glassL,glassR,.033,site.glassHead+.003,rear);
  solid('inner',0x6c6456,glassL+.11,glassL+.19,.06,site.glassHead-.12,.179,.219);
  solid('frame',0xab9d88,glassL-.035,glassR+.026,site.glassHead-.012,site.glassHead+.06,-.060,.025);

  // A small hooded fitting and its curved conduit are visible above the
  // glazed return, 1.4 m from its southern end. Its dark face stays unlit.
  const housing=width-1.40, capY=site.glassHead+.35;
  solid('frame',0x6a6257,housing-.045,housing+.045,capY-.033,capY+.045,-.095,.008);
  const ring=(j,r,d)=>[housing+Math.cos(j*Math.PI/5)*r,capY+Math.sin(j*Math.PI/5)*r,d];
  for(let j=0;j<10;j++) {
    face('frame',0xaaa49a,[ring(j,.056,-.136),ring(j+1,.056,-.136),ring(j+1,.047,-.065),ring(j,.047,-.065)]);
    face('frame',0x887f74,[ring(j,.056,-.136),ring(j,.032,-.139),ring(j+1,.032,-.139),ring(j+1,.056,-.136)]);
    face('inner',0x26302f,[[housing,capY,-.138],ring(j,.032,-.139),ring(j+1,.032,-.139)]);
  }
  const conduit=[[housing,capY-.04],[housing-.022,capY-.11],[housing-.040,capY-.23],[housing-.092,capY-.31]];
  for(let i=1;i<conduit.length;i++) {
    const [x,y]=conduit[i-1], [xx,yy]=conduit[i];
    face('frame',0x9d968d,[[x-.009,y,-.024],[x+.009,y,-.024],[xx+.009,yy,-.024],[xx-.009,yy,-.024]]);
  }

  // The mechanical wall continues in brick above the intake. Only the
  // adjoining glazed end has a dark, low arched residential loggia.
  const sill = 4.18, spring = 6.09, rise = .44;
  const archL = glassL-.09, archR = width-.19, archDepth = .150;
  wall(0,width,site.glassHead,sill);
  wall(0,archL,sill,spring+rise);
  wall(archR,width,sill,spring+rise);
  for (let j=0; j<12; j++) {
    const along = (k) => archL+(archR-archL)*k/12;
    const h = (k) => spring+rise*Math.sin(Math.PI*k/12);
    const a = along(j), b = along(j+1), high = spring+rise+.009;
    face('brick',clay,[[a,h(j),0],[a,high,0],[b,high,0],[b,h(j+1),0]]);
    face('brick',shade,[[a,h(j),0],[b,h(j+1),0],[b,h(j+1),archDepth],[a,h(j),archDepth]]);
  }
  surround('inner',0x4f4c43,archL,archR,sill,spring+rise+.018,archDepth-.014,rear);
  panel('glass',0x84908d,archL,archR,sill,spring+rise+.008,archDepth+.005);
  panel('inner',0x47433e,archL,archR,sill,spring+rise+.02,rear);
  // Evening occupancy is inferred: a drawn curtain in the living space only.
  const curtains = [[archL+.045,archR-.71,8],[archR-.60,archR-.045,3]];
  for (const [start,end,folds] of curtains) {
    for (let i=0; i<folds; i++) {
      const a=start+(end-start)*i/folds, b=start+(end-start)*(i+1)/folds;
      const z=.186+(i%2)*.032, zz=.186+((i+1)%2)*.032;
      const tint=i%2 ? 0x60564a : 0x706151;
      const heights=[sill+.066,5.17,spring+rise+.01];
      for (let k=0;k<2;k++) {
        face('warm',tint,[[a,heights[k],z],[a,heights[k+1],z],[b,heights[k+1],zz],[b,heights[k],zz]]);
      }
    }
  }
  solid('frame',frame,archL+.70,archL+.74,sill,spring+rise,archDepth-.026,archDepth+.029);
  // The opening has square jambs up to the spring line and a pale sill edge.
  surround('brick',shade,archL,archR,sill,spring,0,archDepth,false);
  solid('stone',0x978a76,archL-.023,archR+.023,sill-.074,sill,-.050,archDepth+.013);
  wall(0,width,spring+rise,top);
  solid('brick',shade,.02,width-.02,top-.26,top-.12,-.024,.046);
  solid('frame',0x6c645a,.012,width-.012,top-.12,top-.050,-.048,.071);
  return {shelter,lamp};
}
