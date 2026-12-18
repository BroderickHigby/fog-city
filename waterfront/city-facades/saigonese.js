// The Cowell warehouse turns the corner at Union and Front. Its northeast
// storefront is the 715 ft² café. The Union Street office is a separate entry.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { masonryTextures } from '../ballpark/materials.js';

export const saigoneseTile = 't-2_-2';
export const cowellWarehouseId = '201006.0001921';
export const saigoneseShop = 'sf-d1eb557f19e2';

const corner = [-603.35, -659.59];
const eastEnd = [-597.66, -623.29], northEnd = [-641.25, -653.12];
const floor = 3.38, roof = 14.89;

export function saigoneseExterior() {
  const [albedo, normalMap] = masonryTextures();
  const brick = new T.MeshStandardMaterial({ map: albedo, normalMap, normalScale: new T.Vector2(.72,.72), roughness: .92, vertexColors: true });
  // This scan has stronger red/black contrast than the sun-faded Cowell brick.
  brick.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
      #ifdef USE_MAP
        vec3 clay = texture2D(map,vMapUv).rgb;
        diffuseColor.rgb *= vec3(.086,.038,.019) + clay * vec3(.93,1.17,1.25);
      #endif
    `);
  };
  const trim = new T.MeshStandardMaterial({ roughness: .72, vertexColors: true });
  const metal = new T.MeshStandardMaterial({ roughness: .50, metalness: .32, vertexColors: true });
  const glass = new T.MeshStandardMaterial({ roughness: .19, metalness: .32, envMapIntensity: .85, vertexColors: true });
  const probe = new T.TextureLoader().load(new URL('./union-street-reflection.webp',import.meta.url).href);
  probe.colorSpace=T.SRGBColorSpace; probe.wrapS=T.RepeatWrapping; probe.anisotropy=4;
  // This panorama was rendered in the game at Union and Front. Lighting still
  // acts on the resulting pane color as the time and weather change.
  glass.userData.streetProbe = probe;
  glass.onBeforeCompile = shader => {
    shader.uniforms.shopStreet={value:probe};
    const varyings='varying vec3 panelWorld; varying vec3 panelNormal;';
    shader.vertexShader=shader.vertexShader.replace('#include <common>', '#include <common>\n'+varyings)
      .replace('#include <begin_vertex>','#include <begin_vertex>\npanelWorld=(modelMatrix*vec4(position,1.)).xyz;panelNormal=normalize(mat3(modelMatrix)*normal);');
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\n'+varyings+' uniform sampler2D shopStreet;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 reflectedRay=reflect(normalize(panelWorld-cameraPosition),normalize(panelNormal));
        vec2 probeUv=vec2(atan(reflectedRay.z,reflectedRay.x)*0.15915494,
          clamp(.5+.5*reflectedRay.y/max(.01,length(reflectedRay.xz)),.006,.994));
        float grazing=1.-abs(dot(normalize(cameraPosition-panelWorld),normalize(panelNormal)));
        diffuseColor.rgb=vec3(.022,.031,.028)+texture2D(shopStreet,probeUv).rgb*(.26+.40*grazing);
      `);
  };
  const parts = new Map(), transform = new T.Matrix4();
  const iron = 0x383831, zinc = 0x8d9290, sash = 0x37372e, mustard = 0xf3c536;
  function add(g, mat, tint) {
    const flat = g.index ? g.toNonIndexed() : g;
    if (flat !== g) g.dispose();
    // All brick UVs use metres, including the returns around the arches.
    if (mat === brick) {
      const positions = flat.attributes.position, normals = flat.attributes.normal, uv = flat.attributes.uv;
      for (let i=0; i<positions.count; i++) {
        const nx=Math.abs(normals.getX(i)), ny=Math.abs(normals.getY(i));
        uv.setXY(i, nx>.8 ? positions.getZ(i) : positions.getX(i), ny>.8 ? positions.getZ(i) : positions.getY(i));
      }
    }
    const color = new T.Color(tint);
    const rgb = new Float32Array(flat.attributes.position.count*3);
    for (let i=0; i<rgb.length; i+=3) color.toArray(rgb,i);
    flat.setAttribute('color',new T.BufferAttribute(rgb,3));
    flat.applyMatrix4(transform);
    if (!parts.has(mat)) parts.set(mat,[]);
    parts.get(mat).push(flat);
  }
  function box(x,y,z,w,h,d,mat,tint,angle=0) {
    add(new T.BoxGeometry(w,h,d).rotateX(angle).translate(x,y,z),mat,tint);
  }
  function rod(a,b,r,mat,tint) {
    const start = new T.Vector3(...a), end = new T.Vector3(...b), v = end.clone().sub(start);
    const q=new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),v.clone().normalize());
    const g=new T.CylinderGeometry(r,r,v.length(),6).applyQuaternion(q);
    const mid=start.add(end).multiplyScalar(.5);
    add(g.translate(mid.x,mid.y,mid.z),mat,tint);
  }
  function panel(shape,depth,z,mat,tint) {
    const g=new T.ExtrudeGeometry(shape,{depth,bevelEnabled:false,curveSegments:12}).translate(0,0,z);
    add(g,mat,tint);
  }
  function arch(x,lo,spring,w,rise) {
    const s=new T.Shape(); s.moveTo(x-w/2,lo); s.lineTo(x+w/2,lo);
    s.lineTo(x+w/2,spring); s.quadraticCurveTo(x,spring+2*rise,x-w/2,spring); s.closePath();
    return s;
  }
  function shutter(x,lo,h,w) {
    box(x,lo+h/2,.225,w,h,.052,metal,zinc);
    for (const y of [.16,h*.50,h-.16]) box(x,lo+y,.255,w*.90,.036,.025,metal,0x525953);
    box(x-w*.42,lo+h/2,.258,.026,h*.94,.023,metal,0x525953);
  }
  function aperture({x,w,lo,top,type},holes) {
    const rise = type==='alley' ? .0 : type==='upper' ? .07 : (type==='gate'||type==='office') ? .24 : .16;
    const spring = top-rise;
    const outline=arch(x,lo,spring,w,rise);
    holes.push(new T.Path(outline.getPoints(20)));
    // The steel frame and its inner glass follow the same curved opening.
    panel(outline,.035,.059,metal,iron);
    panel(arch(x,lo+.055,spring-.045,w-.14,rise-.018),.018,.099,glass,type==='gate'?0x303332:0x425052);
    // Individual bricks spring across the head of the segmental arch.
    for (let i=0;type!=='alley' && i<17;i++) {
      const u0=i/17,u1=(i+.94)/17;
      const head = u => spring+rise*(1-(2*u-1)**2);
      const s=new T.Shape();
      s.moveTo(x+(u0-.5)*w,head(u0));
      s.lineTo(x+(u1-.5)*w,head(u1)); s.lineTo(x+(u1-.5)*(w+.16),head(u1)+.20);
      s.lineTo(x+(u0-.5)*(w+.16),head(u0)+.20); s.closePath();
      panel(s,.030,.211,trim,[0x89513e,0x985d45,0xa16349,0x895541][i%4]);
    }
    if (type==='gate') {
      for (let xx=x-w/2+.08;xx<x+w/2;xx+=.093) box(xx,(top+lo)/2,.125,.018,top-lo-.22,.02,metal,0x565854);
      return;
    }
    const transom=(type==='door'||type==='office')?lo+2.19:type==='upper'?top-.45:lo+.92;
    box(x,transom,.15,w-.09,.055,.065,metal,sash);
    if (type==='upper' || type==='alley') {
      box(x,lo-.045,.17,w+.20,.10,.20,trim,0x81796b);
      return;
    }
    if (type==='door' || type==='office') {
      if(type==='office'){
        for(const side of [-1,1])box(x+side*w*.32,(lo+transom)/2,.15,.08,transom-lo,.07,metal,0x797974);
        for(const side of [-1,1]){box(x+side*(w/2+.30),lo+2.12,.24,.18,.32,.11,metal,0x665b43);box(x+side*(w/2+.30),lo+2.12,.305,.14,.23,.025,trim,0xdacaac);}
      }
      for(const t of [-.23,.23])box(x+w*t,(top+transom)/2,.145,.032,top-transom-.11,.05,metal,sash);
      box(x+.04,(top+transom)/2,.142,.043,top-transom-.04,.05,metal,sash);
      box(x,(lo+transom)/2,.142,.039,transom-lo,.055,metal,sash);
      rod([x+.09,.9,.22],[x+.09,1.20,.22],.022,metal,0xb2a58e);
      for(const side of [-1,1])box(x+side*w*.25,.96,.162,w*.41,.032,.05,metal,0x989485);
      box(x,lo+.09,.14,w-.08,.16,.04,metal,0x53534d);
    } else {
      const ph=transom-lo-.08, tilt=-.27, cy=transom-ph*.49, cz=.14+ph*.132;
      box(x,cy,cz,w-.11,ph,.043,glass,0x53676a,tilt);
      for (const side of [-1,1]) box(x+side*(w/2-.072),cy,cz+.028,.042,ph,.035,metal,sash,tilt);
      box(x,lo+.055,cz+ph*.13,w-.075,.06,.05,metal,iron);
      box(x,lo-.04,.21,w+.15,.10,.24,brick,0xf1d7bb);
    }
    if(type==='office')return;
    shutter(x+w/2+.25,lo+.05,top-lo-.06,.39);
    if(type==='window')shutter(x-w/2-.24,lo+.05,top-lo-.06,.37);
  }
  function elevation(dx,dz,start,end,openings,pilasters,origin=corner) {
    transform.makeRotationY(-Math.atan2(dz,dx)).setPosition(origin[0],floor,origin[1]);
    const h=roof-floor;
    const wall=new T.Shape(); wall.moveTo(start,-.68);wall.lineTo(end,-.68);wall.lineTo(end,h);wall.lineTo(start,h);wall.closePath();
    for (const opening of openings) aperture(opening,wall.holes);
    panel(wall,.11,.095,brick,0xe4b79e);
    // Render the stone plinth in segments so the door threshold is continuous.
    let left=start;
    for(const o of openings.filter(o=>['office','door','gate'].includes(o.type)).sort((a,b)=>a.x-b.x)) {
      const right=o.x-o.w/2;
      if(right>left)box((left+right)/2,.10,.22,right-left,.98,.081,trim,0xabaa9f);
      left=o.x+o.w/2;
    }
    if(end>left)box((left+end)/2,.10,.22,end-left,.98,.081,trim,0xabaa9f);
    for(const y of [4.14,h-.75,h-.48,h-.20])
      box((start+end)/2,y,.225,end-start,.12,y>h-.6?.20:.095,brick,0xc5a085);
    box((start+end)/2,h+.005,.17,end-start+.13,.11,.36,trim,0x65574b);
    for(const p of pilasters)box(p,(h-.58)/2,.22,.38,h-.58,.10,brick,0xdfb99f);
  }
  const opening=(x,w,lo,top,type)=>({x,w,lo,top,type});
  const eastLength=Math.hypot(eastEnd[0]-corner[0],eastEnd[1]-corner[1]);
  const northLength=Math.hypot(northEnd[0]-corner[0],northEnd[1]-corner[1]);
  const frontGround=[opening(-1.35,.88,.90,2.94,'window'),opening(-2.90,1.30,-.04,3.06,'door'),opening(-7.5,2.36,-.05,3.65,'gate')];
  const northGround=[opening(1.83,1.02,.90,2.94,'window'),opening(5.08,1.04,.90,2.94,'window'),opening(8.45,2.66,-.05,3.62,'gate'),opening(30.45,2.65,.57,4.06,'office')];
  const upper=xs=>xs.map(x=>opening(x,1.12,5.62,8.54,'upper'));
  const southWest=[-635.36,-617.14], across=[eastEnd[0]-southWest[0],eastEnd[1]-southWest[1]];
  // The city's John Maher Street study shows four high rectangular openings
  // along the lower brick wall; their spacing is estimated from that view.
  elevation(...across,0,Math.hypot(...across)+.27,[-11,-8.4,-5.8,-3.2].map(offset=>
    opening(Math.hypot(...across)+offset,.86,2.82,4.12,'alley')),[],southWest);
  elevation(northEnd[0]-corner[0],northEnd[1]-corner[1],-.16,northLength,[...northGround,...upper([11.0,14.2,20.6,27.3,30.3,34.0])],[.12,8.14,19.2,28.9,northLength-.18]);
  const address=document.createElement('canvas');address.width=192;address.height=64;
  const letters=address.getContext('2d');letters.fillStyle='#35342e';letters.fillRect(0,0,192,64);
  letters.fillStyle='#e4decb';letters.font='38px Georgia';letters.textAlign='center';letters.fillText('ONE',96,48);
  const addressMap=new T.CanvasTexture(address);addressMap.colorSpace=T.SRGBColorSpace;
  add(new T.PlaneGeometry(.62,.205).translate(30.45,3.35,.165),new T.MeshStandardMaterial({map:addressMap}),0xffffff);
  elevation(corner[0]-eastEnd[0],corner[1]-eastEnd[1],-eastLength-.27,.25,[...frontGround,...upper([-2.4,-5.0,-7.7,-14.3,-17,-19.7,-26.3,-29,-31.7])],[-.11,-11.7,-23.7,-eastLength+.18]);

  // The only prominent café sign in the street photograph is the small OPEN
  // sign hanging behind the entrance glass.
  const canvas=document.createElement('canvas');canvas.width=64;canvas.height=168;
  const ctx=canvas.getContext('2d');ctx.fillStyle='#302d25';ctx.fillRect(0,0,64,168);
  ctx.strokeStyle='#baab8a';ctx.lineWidth=3;ctx.strokeRect(3,3,58,162);
  ctx.textAlign='center';ctx.fillStyle='#ffd47b';ctx.font='bold 36px sans-serif';
  [...'OPEN'].forEach((c,i)=>ctx.fillText(c,32,39+i*35));
  const signMap=new T.CanvasTexture(canvas);signMap.colorSpace=T.SRGBColorSpace;
  const sign=new T.MeshStandardMaterial({map:signMap,roughness:.64});
  add(new T.PlaneGeometry(.155,.40).translate(-3.14,1.79,.165),sign,0xffffff);
  // Café furniture stays beside its wall and leaves the curb route open.
  function foldingSeat(x,z) {
    box(x,.46,z,.35,.043,.33,metal,mustard);
    for(const side of [-1,1]) {
      rod([x+side*.15,.04,z-.17],[x+side*.15,.51,z+.14],.016,metal,mustard);
      rod([x+side*.15,.04,z+.18],[x+side*.15,.83,z-.16],.016,metal,mustard);
    }
    for(const y of [.62,.73])box(x,y,z-.15,.36,.073,.034,metal,mustard);
  }
  for(const x of [-.95,-2.04]) {
    foldingSeat(x,.53);
    box(x,.68,.97,.58,.048,.46,trim,0xb18c65);
    for(const side of [-1,1]){
      rod([x-.21,.02,.97+side*.14],[x+.19,.66,.97+side*.14],.018,metal,iron);
      rod([x+.21,.02,.97+side*.14],[x-.19,.66,.97+side*.14],.018,metal,iron);
    }
    box(x,.43,1.40,.32,.045,.30,metal,mustard);
    for(const a of [-1,1])for(const b of [-1,1])
      rod([x+a*.16,.015,1.40+b*.15],[x+a*.12,.42,1.40+b*.11],.026,metal,mustard);
  }
  // A tapered planter and layered palm-like blades mark the corner of the terrace.
  const px=-.38,pz=.77;
  add(new T.CylinderGeometry(.26,.205,.61,4,1).rotateY(Math.PI/4).translate(px,.305,pz),trim,0x595a4f);
  add(new T.CylinderGeometry(.204,.204,.018,10).translate(px,.62,pz),trim,0x473c2d);
  for(let i=0;i<24;i++){
    const angle=i*2.39996, length=.34+.41*((i*7)%13)/12, spread=.14+.25*((i*5)%11)/10;
    const leaf=new T.Shape();leaf.moveTo(0,0);leaf.quadraticCurveTo(-.085,length*.48,0,length);
    leaf.quadraticCurveTo(.068,length*.48,0,0);
    const g=new T.ExtrudeGeometry(leaf,{depth:.003,bevelEnabled:false,curveSegments:4});
    g.rotateX(spread+.13).rotateY(angle).translate(px+.07*Math.sin(angle),.59,pz+.07*Math.cos(angle));
    add(g,trim,[0x649043,0x7e9a4a,0x496c36,0x779d46][i%4]);
  }
  return [...parts.entries()].map(([material,geometries])=>{
    const geometry=mergeGeometries(geometries); for(const g of geometries)g.dispose();
    const mesh=new T.Mesh(geometry,material);mesh.name='1 Union · Cowell warehouse and Saigonese Café';mesh.receiveShadow=true;return mesh;
  });
}
