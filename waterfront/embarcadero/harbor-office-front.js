// The short south building on lot 3715/025. Its restaurant has a separately
// surveyed entrance. This elevation begins at that entrance's cornice.
import * as THREE from 'three';
import { agricultureKit } from './agriculture-materials.js';
import { createOfficeFinishes } from './harbor-office-materials.js';
import { addOfficeGlass } from './harbor-office-glass.js';
import { addOfficeRoofPlant } from './harbor-office-roof.js';
import { dropGeometry } from '../../src/render/drop-geometry.ts';

const south = [140.97, 271.26], north = [131.72, 261.75];
const width = Math.hypot(north[0] - south[0], north[1] - south[1]);
const alongX = (north[0] - south[0]) / width, alongZ = (north[1] - south[1]) / width;
const datum = 3.27, bottom = 8.73;
const sill = datum + 6, head = datum + 9.22, frieze = datum + 9.98;
const cornice = 13.92, parapet = 15.048;
const bays = [[1.28, 4.07], [5.38, 8.19], [9.45, 12.24]].reverse()
  .map(([a,b]) => [width - b, width - a]);
const masonry = 0xd2c5b0, sandstone = 0xcfc3aa, copper = 0x436864, frame = 0x33434a;

function rosette({face}, x, y) {
  // Three concentric rims throw a thin shadow across the round end medallions.
  const rings = [[.243,-.061],[.236,-.094],[.215,-.113],[.194,-.066],[.147,-.052],[.02,-.069]];
  function point([radius,d], angle) {
    return [x + radius*Math.cos(angle), y + radius*Math.sin(angle), d];
  }
  for(let step=0;step<32;step++) {
    const a=step*Math.PI/16,b=(step+1)*Math.PI/16;
    for(let k=1;k<rings.length;k++)
      face('stone',k===2?0xe1cfae:sandstone,[point(rings[k-1],a),point(rings[k-1],b),
        point(rings[k],b),point(rings[k],a)]);
  }
}

function addMasonry(kit) {
  const {box,face}=kit;
  box('brick',masonry,0,width,bottom,sill,0,.53);
  box('brick',masonry,0,width,head,frieze,0,.53);
  let previous=0;
  for(const [l,r] of bays) {
    box('brick',masonry,previous,l,sill,head,0,.53);
    // A narrow stone stool and separate jambs leave the dark brick reveal visible.
    box('stone',0xc4b7a3,l-.08,r+.08,sill-.112,sill+.016,-.094,.44);
    for(const x of [l,r-.078]) box('brick',0xd0b18b,x,x+.078,sill,head,-.019,.44);
    const count=9, step=(r-l+.10)/count;
    for(let i=0;i<count;i++) {
      const a=l-.05+i*step, b=a+step-.008, crown=head+.32+(i===4?.084:0);
      const flare=.032*(4-i);
      face('stone',i===4?0xd8c3a3:0xc3ad8c,[[a,head,-.044],[a+flare,crown,-.055],
        [b+flare,crown,-.055],[b,head,-.044]]);
      if(i===4) box('stone',0xdec9aa,a-.027,b+.027,crown-.033,crown+.014,-.085,-.008);
    }
    previous=r;
  }
  box('brick',masonry,previous,width,sill,head,0,.53);

  const piers=[[0,bays[0][0]],[bays[0][1],bays[1][0]],[bays[1][1],bays[2][0]],[bays[2][1],width]];
  for(const [l,r] of piers) {
    const a=l+.082,b=r-.082;
    box('brick',0xcfc2ad,a,b,sill+.085,frieze-.20,-.045,.018);
    for(const [y,h,d] of [[sill,.085,-.068],[frieze-.245,.071,-.097],[frieze-.17,.13,-.077]])
      box('stone',sandstone,a-.028,b+.028,y,y+h,d,-.02);
  }
  for(const x of [.39,width-.39]) rosette(kit,x,frieze-.275);

  // The green projecting entablature reads across the original three bays.
  box('stone',sandstone,0,width,frieze-.075,frieze+.108,-.075,.42);
  box('metal',0x365550,0,width,frieze+.085,frieze+.26,-.14,.31);
  for(let x=.047;x<width-.076;x+=.148)
    box('metal',copper,x,x+.072,frieze+.150,frieze+.306,-.224,-.087);
  box('metal',0x4b6861,0,width,frieze+.30,frieze+.374,-.264,.26);
  face('metal',0x548078,[[0,frieze+.36,-.257],[0,frieze+.487,-.566],
    [width,frieze+.487,-.566],[width,frieze+.36,-.257]]);
  box('metal',0x51736c,0,width,frieze+.476,cornice,-.60,.17);
  box('stone',0xcbb99f,0,width,cornice,cornice+.075,-.63,.46);
  box('brick',0xc5b6a0,.05,width-.05,cornice+.084,parapet+.012,.119,.57);
  for(let x=.06;x<width-.082;x+=1.44)
    box('stone',0xccbca4,x,Math.min(x+1.427,width-.06),parapet-.089,parapet+.018,.04,.54);
}

function addOfficeRoom(kit,l,r,index) {
  const {box,panel,face}=kit;
  const low=sill-.30, high=head+.38, back=3.3+.61*index, mid=(l+r)/2;
  const wall=[0xa29882,0x8e948a,0xaaa390][index], wood=0x8d7154, iron=0x5a5e58;
  box('wood',0x756651,l-.23,r+.23,low-.16,low,.15,back+.12);
  box('room',wall,l-.23,r+.23,low,high,back,back+.16);
  for(const a of [l-.23,r+.11]) box('room',wall,a,a+.12,low,high,.13,back+.12);
  box('room',0x979784,l-.23,r+.23,high,high+.14,.12,back+.16);

  // Three different sightlines. The street can see desk edges and chair backs
  // in the first two bays and low shelving in the third.
  const deskDepth=[1.35,2.47,2.08][index], x=mid+[-.48,.73,-.77][index], desk=low+.83;
  box('wood',wood,x-.76,x+.76,desk-.067,desk,deskDepth,deskDepth+.61);
  for(const a of [x-.66,x+.59]) for(const d of [deskDepth+.05,deskDepth+.52])
    box('metal',iron,a,a+.045,low,desk,d,d+.045);
  if (index !== 2) {
    box('metal',0x515752,x-.12,x+.12,desk,desk+.028,deskDepth+.29,deskDepth+.48);
    box('metal',iron,x-.043,x+.043,desk+.02,desk+.19,deskDepth+.395,deskDepth+.44);
    box('metal',0x373e3d,x-.292,x+.292,desk+.15,desk+.51,deskDepth+.372,deskDepth+.416);
    panel('room',index===1?0x71847e:0x586869,x-.264,x+.264,desk+.17,desk+.487,deskDepth+.364);
  } else {
    // A file tray and closed folders share the third room with the bookcase.
    box('wood',0x675b49,x-.37,x+.02,desk,desk+.045,deskDepth+.18,deskDepth+.50);
    box('room',0xabb1a3,x-.34,x-.01,desk+.046,desk+.073,deskDepth+.19,deskDepth+.46);
  }
  const chairX=x+.28,chairD=deskDepth+1.04;
  box('room',0x565850,chairX-.22,chairX+.22,low+.45,low+.51,chairD-.19,chairD+.19);
  box('room',0x62685d,chairX-.21,chairX+.21,low+.55,low+.94,chairD+.147,chairD+.21);
  box('metal',iron,chairX-.041,chairX+.041,low,low+.63,chairD-.031,chairD+.04);
  // Suspended acoustic ceiling has a dark reveal behind the upper transoms.
  box('room',0x5f635b,l-.13,r+.13,head-.20,head-.12,.65,back);
  for(let a=l+.18;a<r-.10;a+=.82)
    box('metal',0x616861,a,a+.022,head-.218,head-.196,.75,back);
  if(index===2) {
    for(const y of [low+.41,low+1.14,low+1.86])
      box('wood',wood,l+.16,r-.10,y,y+.057,back-.425,back);
    for(let n=0;n<14;n++) {
      const a=l+.25+n*.102, tall=.31+.15*Math.sin(n*7);
      box('room',[0x645e51,0x907b69,0xa8997c,0x677572][n%4],a,a+.088,low+1.197,low+1.197+tall,back-.338,back-.068);
    }
  } else {
    const lampX=x-.52, lampD=deskDepth+.31;
    box('metal',iron,lampX-.08,lampX+.08,desk,desk+.03,lampD-.08,lampD+.08);
    box('metal',iron,lampX-.013,lampX+.013,desk+.025,desk+.408,lampD-.014,lampD+.014);
    for(let j=0;j<12;j++){
      const a=2*Math.PI*j/12,b=2*Math.PI*(j+1)/12;
      const lamp=(t,radius,y)=>[lampX+Math.cos(t)*radius,y,lampD+Math.sin(t)*radius];
      face(index===0?'shade':'room',0xc7b38f,[lamp(a,.116,desk+.34),lamp(a,.064,desk+.48),lamp(b,.064,desk+.48),lamp(b,.116,desk+.34)]);
    }
  }
}

function addHeritageWindows(kit) {
  const {box,panel,face}=kit;
  bays.forEach(([l,r],index)=>{
    addOfficeRoom(kit,l,r,index);
    const z=.23;
    for(const x of [l+.074,r-.133]) box('metal',frame,x,x+.059,sill,head,z,z+.078);
    for(const fraction of [.32,.70]){
      const x=l+(r-l)*fraction;
      box('metal',0x405258,x-.026,x+.026,sill,head,z+.018,z+.078);
    }
    for(const h of [sill+.027,sill+.89,head-.68,head-.032])
      box('metal',0x405359,l+.076,r-.076,h-.025,h+.025,z-.008,z+.076);
    // The three sets of opening sashes are caught at different inclinations
    // in the street photograph. A tilted pane reflects a different part of
    // the opposite pier while the fixed head reflects sky.
    const units=[l+.077,l+(r-l)*.32,l+(r-l)*.70,r-.077];
    for(let bay=0;bay<3;bay++) {
      const a=units[bay]+.010, b=units[bay+1]-.010;
      const upper=head-.68, lower=sill+.89;
      const tilt=[[.12,.27,.16],[.06,.14,.23],[.22,.32,.16]][index][bay];
      panel('glass',0x516676,a,b,upper+.025,head-.033,z+.082);
      face('glass',0x788c94,[[a,lower+.024,z+.082+tilt],[a,upper-.027,z+.082],
        [b,upper-.027,z+.082],[b,lower+.024,z+.082+tilt]]);
      // Thin steel lower rails / end stiles show the operating sashes from either end.
      box('metal',0x596867,a,b,lower,lower+.035,z+.055+tilt,z+.103+tilt);
      for(const x of [a,b-.018]) face('metal',0x4b5756,[[x,lower,z+.071+tilt],[x,upper,z+.071],
        [x+.018,upper,z+.071],[x+.018,lower,z+.071+tilt]]);
      panel('glass',0x6b8287,a,b,sill+.038,lower-.024,z+.082);
      if ((index===0 && bay===0) || (index===1 && bay===2) || (index===2 && bay===1)) {
        const drop=[.57,1.04,.35][index], depth=.58;
        for(let h=head-.05;h>head-drop;h-=.082)
          face('room',0x777870,[[a,h-.045,depth],[a,h+.013,depth+.048],
            [b,h+.013,depth+.048],[b,h-.045,depth]]);
      }
    }
  });
}

export function createHarborOfficeFront() {
  const kit = agricultureKit();
  addMasonry(kit);
  addHeritageWindows(kit);
  addOfficeGlass(kit, width, datum);
  addOfficeRoofPlant(kit, width);

  const finishes = createOfficeFinishes();
  const group = new THREE.Group();
  group.name = 'Harbor office · 132 The Embarcadero upper facade';
  for (const [key, builder] of kit.builders) {
    const geometry = builder.geometry();
    const { position, normal } = geometry.attributes;
    const uv = new Float32Array(position.count * 2);
    const local = new Float32Array(position.array);
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i), y = position.getY(i), depth = position.getZ(i);
      uv[2*i] = Math.abs(normal.getX(i)) > .65 ? depth : x;
      uv[2*i+1] = Math.abs(normal.getY(i)) > .65 ? depth : y;
      position.setXYZ(i, south[0] + alongX*x + alongZ*depth, y, south[1] + alongZ*x - alongX*depth);
    }
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geometry.setAttribute('officeLocal', new THREE.BufferAttribute(local, 3));
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    const material = finishes.materials[key];
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = material.name;
    mesh.castShadow = !material.transparent;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  group.userData.setNight = finishes.setNight;
  group.userData.dispose = () => {
    for (const mesh of group.children) dropGeometry(mesh.geometry);
    finishes.dispose();
  };
  return group;
}
