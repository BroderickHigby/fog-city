import * as THREE from 'three';
import { Builder, rgb } from '../marina-landmarks/geometry.js';
import { deckStations, deckXZ, keeperHouses, keeperRing, ODOUL_HALF_WIDTH, ODOUL_HEIGHT } from './streets.mjs';

// SF Planning's rehabilitation survey, plate 1 and photographs 1–18, places the
// fixed machinery tower and concrete counterweights at the north end of the lift.
export function createStreetCrossings(scene, ground, shadows) {
  const up = [0, 1, 0];
  const steel = rgb('#414741'), edge = rgb('#60645a'), joint = rgb('#303632');
  const concrete = rgb('#a8a593'), plank = rgb('#877262'), asphalt = rgb('#535556');
  const trim = rgb('#dec054'), enamel = rgb('#dbdad0');
  const structure = new Builder(), roadway = new Builder(), grating = new Builder();
  const maxS = deckStations.at(-1);
  const p = (s, d, h) => {
    const [x, z] = deckXZ(s, d);
    return [x, Math.max(ground(x, z), ODOUL_HEIGHT) + .232 + h, z];
  };
  function strip(b, from, to, left, right, lift, color) {
    const cuts = [from, ...deckStations.filter(s => s > from && s < to), to];
    for (let i = 1; i < cuts.length; i++) {
      const a = cuts[i - 1], z = cuts[i];
      b.quadFacing(p(a,left,lift),p(a,right,lift),p(z,right,lift),p(z,left,lift),color,up);
    }
  }
  function rail(from, to, width, color) {
    structure.rod(p(...from), p(...to), width, color, 4);
  }
  // Pairs of flange plates and narrow lattice ties put daylight through the girders.
  function girder(from, to, d, size, lattice = true) {
    const [a,h] = from, [b,k] = to;
    rail([a,d-size/2,h],[b,d-size/2,k],size*.42,steel);
    rail([a,d+size/2,h],[b,d+size/2,k],size*.42,edge);
    if (!lattice) return;
    const n = Math.ceil(Math.hypot(b-a,k-h)/1.23);
    for (let j=0;j<n;j++) {
      const u=j/n,v=(j+1)/n, side=j%2 ? -.5 : .5;
      rail([a+(b-a)*u,d+size*side,h+(k-h)*u], [a+(b-a)*v,d-size*side,h+(k-h)*v], .11, steel);
    }
  }
  // Riveted gusset plates at the truss joints, on both faces of each truss line.
  function plate(s, h, d, r = .62) {
    const [ax, az] = deckXZ(s, 0), [bx, bz] = deckXZ(s, 1), nx = bx - ax, nz = bz - az;
    for (const o of [-.34, .34]) {
      const f = Math.sign(o);
      structure.quadFacing(p(s-r,d+o,h-r),p(s+r,d+o,h-r),p(s+r,d+o,h+r),p(s-r,d+o,h+r),joint,[nx*f,0,nz*f]);
    }
  }
  strip(roadway,0,maxS,-8.85,8.85,0,asphalt);
  // The landmark resolution lists one set of railroad tracks: the old belt line's rails stay set in the
  // asphalt of the inner east lane, each with its dark flangeway beside it.
  for (const r of [-2.2 - .7175, -2.2 + .7175]) {
    strip(roadway,0,maxS,r-.035,r+.035,.012,rgb('#9a9893'));
    strip(roadway,0,maxS,r+.035,r+.11,.009,rgb('#2c2d2e'));
  }
  const liftStart = 32, liftEnd = 76;
  strip(grating,liftStart,liftEnd,.25,8.83,.014,rgb('#b5a791'));
  for (const side of [-1,1]) {
    const outer = side * ODOUL_HALF_WIDTH, inner = side * 8.9;
    strip(roadway,0,maxS,inner,outer,.13,plank);
    strip(roadway,0,maxS,inner,inner+side*.16,.19,concrete);
    strip(roadway,0,maxS,side*.085,side*.19,.044,trim);
    for(let a=1;a<maxS;a+=11) strip(roadway,a,Math.min(a+3,maxS),side*4.26,side*4.37,.041,enamel);
    const d = side*8.93;
    const top = [[32,0],[43,9.2],[66.5,9.2],[76,0]];
    for(let i=1;i<top.length;i++) girder(top[i-1],top[i],d,.54);
    girder([32,.22],[76,.22],d,.48);
    for(const s of [43,50.8,58.6,66.5]) girder([s,.3],[s,9.05],d,.36);
    for(const [a,b] of [[43,50.8],[50.8,58.6],[66.5,58.6]]) girder([a,9.05],[b,.3],d,.33,false);
    const tower = [[4,16.1],[13,20.2],[25.4,20.2],[43,9.2],[32,.22],[17,.22],[17,13.9],[4,16.1]];
    for(let i=1;i<tower.length;i++) girder(tower[i-1],tower[i],d,.81);
    for(const [a,b] of [[[13,20.2],[17,13.9]],[[17,13.9],[25.4,20.2]],[[17,13.9],[32,.22]]]) girder(a,b,d,.47);
    for (const [s,h] of [[32,.22],[43,.3],[50.8,.3],[58.6,.3],[66.5,.3],[76,.22],[43,9.1],[50.8,9.1],[58.6,9.1],[66.5,9.1],
      [4,16.1],[13,20.2],[25.4,20.2],[17,13.9],[17,.4]]) plate(s,h,d,s===13||s===25.4||s===4 ? .82 : .62);
    // The north counterweights have a sloping heel and a square nose, one per side: board-formed
    // concrete gone grey with ninety years of weather, darker where rain runs off the bottom.
    const weathered = rgb('#8f8d84'), lift = rgb('#7d7b73'), stain = rgb('#66645d');
    structure.extrude([[3.8,15.8],[12.2,14.1],[10.8,12.1],[10.8,7.25],[5.2,7.25],[3.8,10.2]],
      (s,h,t) => p(s,d+side*(t*2.65-.8),h),weathered,{capColor:rgb('#9c998f')});
    for (const t of [-.8 - .02, 1.85 + .02]) {
      const face = d + side * t, out = [0, 0, 0];
      const [ax, az] = deckXZ(10, 0), [bx, bz] = deckXZ(10, 1), f = side * Math.sign(t);
      out[0] = (bx - ax) * f; out[2] = (bz - az) * f;
      for (let h = 7.95; h < 12.1; h += .76) structure.quadFacing(p(5.2,face,h),p(10.8,face,h),p(10.8,face,h+.05),p(5.2,face,h+.05),lift,out);
      structure.quadFacing(p(5.2,face,7.25),p(10.8,face,7.25),p(10.8,face,7.9),p(5.2,face,7.9),stain,out);
    }
    for (const [s,h] of [[4.2,15.8],[17,13.8],[25.4,20],[32,.5],[43,9.1]]) {
      structure.rod(p(s,d-.68,h),p(s,d+.68,h),.69,joint,12);
    }
    // Wood plank seams and continuous outer pedestrian handrails.
    for(let s=.6;s<maxS;s+=.53) strip(roadway,s,Math.min(s+.019,maxS),inner,outer,.147,rgb('#61584e'));
    for(let s=2;s<maxS-2;s+=2.2) rail([s,outer,.14],[s,outer,1.32],.065,edge);
    for(const h of [.67,1.31]) for(let i=1;i<deckStations.length;i++) rail([deckStations[i-1],outer,h],[deckStations[i],outer,h],.07,edge);
    for(let i=1;i<deckStations.length;i++) structure.quadFacing(p(deckStations[i-1],outer,.12),p(deckStations[i],outer,.12),p(deckStations[i],outer,-.7),p(deckStations[i-1],outer,-.7),steel,[side*-1,0,side*.52]);
    for (const s of [17,32,76,92]) {
      const [x,z] = deckXZ(s,side*8.35);
      structure.cylinder(x,-.9,z,1.0,4.25,concrete,10);
    }
  }
  // Through-truss portals and cross-bracing; their lowest crossbeam stays over traffic.
  for(const [s,h] of [[13,20.2],[25.4,20.2],[43,9.2],[50.8,9.2],[58.6,9.2],[66.5,9.2]]) {
    rail([s,-8.92,h],[s,8.92,h],.22,edge);
  }
  for(const [s,t,h] of [[13,25.4,20.2],[43,50.8,9.2],[50.8,58.6,9.2],[58.6,66.5,9.2]]) {
    rail([s,-8.91,h],[t,8.91,h],.11,steel); rail([s,8.91,h],[t,-8.91,h],.11,steel);
  }

  const plaster = rgb('#d4cbbb'), sash = rgb('#eee6d6'), panes = rgb('#485f64'), roof = rgb('#60766c');
  // Glazed keeper booths, hipped metal roofs and their supporting pile platforms.
  for (const {s,length,width} of keeperHouses) {
    const d=-13.7, home=keeperRing(s,length,d+width/2,d-width/2);
    const base=ODOUL_HEIGHT+.37, eave=base+2.60;
    const platform=keeperRing(s,length+1.5,-11.42,-16.95);
    structure.prism(platform,base-.62,base,concrete);
    for (const [x,z] of keeperRing(s,length+.3,-12.2,-16.15))
      structure.cylinder(x,-.85,z,.35,base+.3,concrete,10);
    structure.prism(home,base,eave,plaster);
    const cap=keeperRing(s,length+.5,d+(width+.5)/2,d-(width+.5)/2);
    const ridgeA=deckXZ(s-(length-width)/2,d),ridgeB=deckXZ(s+(length-width)/2,d);
    const roofY=eave+.96, roofFace=cap.map(([x,z])=>[x,eave,z]);
    const A=[ridgeA[0],roofY,ridgeA[1]],B=[ridgeB[0],roofY,ridgeB[1]];
    structure.triFacing(roofFace[0],roofFace[1],A,roof,up);
    structure.quadFacing(roofFace[1],roofFace[2],B,A,roof,up);
    structure.triFacing(roofFace[2],roofFace[3],B,roof,up);
    structure.quadFacing(roofFace[3],roofFace[0],A,B,roof,up);
    // Each wall uses its exact surveyed corners to orient frames and glass.
    for(let j=0;j<home.length;j++) {
      const a=home[j],b=home[(j+1)%4],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);
      const nx=dz/len,nz=-dx/len;
      const face=(u,y,out)=>[a[0]+dx*u+nx*out,y,a[1]+dz*u+nz*out];
      const pane=(a,b,low,high,out,col)=>structure.panel(face(a,low,out),face(b,low,out),face(b,high,out),face(a,high,out),col);
      for(const mid of len>4.2?[.27,.73]:[.5]) {
        const half=.55/len;
        pane(mid-half-.018,mid+half+.018,base+.75,eave-.28,.055,sash);
        pane(mid-half,mid+half,base+.83,eave-.37,.066,panes);
        pane(mid-half,mid+half,base+1.39,base+1.46,.078,sash);
      }
    }
  }

  function add(b, name, extra = {}) {
    const mat = new THREE.MeshStandardMaterial({vertexColors:true,roughness:.84,...extra});
    const mesh = new THREE.Mesh(b.geometry(),mat);
    mesh.name = name;
    mesh.castShadow = shadows && b===structure;
    mesh.receiveShadow = true;
    scene.add(mesh);
    return mesh;
  }
  add(structure,'Lefty O’Doul Bridge · Strauss bascule trusses',{metalness:.27});
  add(roadway,'Lefty O’Doul Bridge · deck, lane stripes and plank walks');
  // Mipmapped repeating grid replaces thin subpixel geometry on the grated driving lane.
  const tile = new Uint8Array(32*32*4);
  for(let z=0;z<32;z++) for(let x=0;x<32;x++){
    const line=x<3 || z<5, rim=x===3 || z===5, v=line ? 148 : rim ? 103 : 66;
    tile.set([v,v,v,255],4*(z*32+x));
  }
  const grid = new THREE.DataTexture(tile,32,32);
  grid.colorSpace = THREE.SRGBColorSpace; grid.wrapS = grid.wrapT = THREE.RepeatWrapping;
  grid.magFilter = THREE.LinearFilter; grid.minFilter = THREE.LinearMipmapLinearFilter; grid.generateMipmaps = true; grid.anisotropy=4; grid.needsUpdate = true;
  const grateMesh = add(grating,'Lefty O’Doul Bridge · grated southbound lane',{map:grid,metalness:.2});
  const pos=grateMesh.geometry.attributes.position,uv=[];
  const theta=Math.atan2(33.45,56.41), nx=Math.cos(theta), nz=-Math.sin(theta);
  for(let i=0;i<pos.count;i++) uv.push((pos.getX(i)*nx+pos.getZ(i)*nz)/.15,(pos.getZ(i)*nx-pos.getX(i)*nz)/.22);
  grateMesh.geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));

  // The terrain tile omits triangles at water-mask samples. Restore just the
  // inland median underneath its existing street and rail layers using their ground lattice.
  const infill = new Builder(), median = rgb('#777370');
  for(let z=380;z<430;z+=10) for(let x=240;x<270;x+=10) {
    const v=(xx,zz)=>[xx,ground(xx,zz)+.026,zz];
    infill.triFacing(v(x,z),v(x+10,z),v(x,z+10),median,up);
    infill.triFacing(v(x+10,z),v(x+10,z+10),v(x,z+10),median,up);
  }
  add(infill,'Rincon Park · dry transit median');
}
