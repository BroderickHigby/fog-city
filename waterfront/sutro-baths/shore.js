// West of the glass wall, in the hall's local metres. Everything here is
// seaward of the accessible floor. The entrance stairs are on the south end.
import * as T from 'three';
import { Y } from './site.mjs';

const sea = -Y;

function seawall({box, beam}, random) {
  // Battered stone piers carry a narrow maintenance gallery over the riprap.
  const blocks = [0x797468, 0x76685a, 0x605e59, 0x827d71];
  box(0x38322b,-38,-1.32,0,2.07,.43,110);
  box(0x968975,-39,-1.12,0,.31,.34,110);
  for (let z=-55; z<=55; z+=5) {
    for (let j=0; j<8; ++j)
      box(blocks[Math.floor(random()*blocks.length)],-37.82-j*.066,-1.89-j*.77,z,1.68+j*.135,.743,1.2+j*.081);
    box(0x514639,-38,-1.51,z,2.25,.39,1.77);
    if (z<55) beam(0x45362a,[-38,-3.58,z],[-38.83,-1.47,z+2.26],.21);
  }
  for (const h of [-.51,-.08]) box(0xb49a72,-38.89,h,0,.09,.084,110);
  for (let z=-55; z<=55; z+=2.5) {
    box(0x39362f,-38.88,-.54,z,.11,1.24,.11);
    box(0x967a4e,-38.88,.1,z,.15,.09,.15);
  }
  for (const side of [-1,1]) {
    // Return the retaining wall into the hillside, clear of the approach.
    box(0x716759,-17,-1.44,side*55.24,40,.45,.65);
    for (let x=-36; x<=2; x+=4)
      box(0x57524a,x,-5.75,side*55.3,1.13,8,.87);
  }
}

// Tileable value noise, shared between the stone grain and the tidal wash.
function mineralGrain(random) {
  const size=128, pixels=new Uint8Array(size*size*4);
  const field=new Float32Array(size*size);
  for (let n=8;n<=size;n*=2) {
    const knots=Float32Array.from({length:n*n},random);
    const at=(i,j)=>knots[(j%n)*n+i%n];
    for (let z=0;z<size;z++) for (let x=0;x<size;x++) {
      const u=x*n/size, v=z*n/size, i=Math.floor(u), j=Math.floor(v), a=u-i, b=v-j;
      field[x+z*size]+=(1-b)*((1-a)*at(i,j)+a*at(i+1,j))+b*((1-a)*at(i,j+1)+a*at(i+1,j+1));
    }
  }
  for (let i=0;i<field.length;i++) {
    const v=Math.min(255,Math.max(0,153+(field[i]-2.5)*88));
    pixels[4*i]=pixels[4*i+1]=pixels[4*i+2]=v; pixels[4*i+3]=255;
  }
  const map = new T.DataTexture(pixels,size,size);
  map.wrapS=map.wrapT=T.RepeatWrapping;
  map.magFilter=T.LinearFilter; map.minFilter=T.LinearMipmapLinearFilter;
  map.generateMipmaps=true; map.needsUpdate=true;
  return map;
}

function outcrops(root,map,random) {
  const large=new T.IcosahedronGeometry(1,1), small=new T.DodecahedronGeometry(1);
  const points=[], colors=[];
  const tones=[0x746964,0x635f60,0x45484a,0x62646b,0x646257,0x4e5052];
  // Warp each shared vertex the same way on adjoining faces, then rake
  // the bedding planes in one direction. Undersides and wet toes darken.
  function rock(x,z,h,w,d,angle) {
    const src=(w>2.15 ? large : small).attributes.position;
    const tint=new T.Color(tones[Math.floor(random()*tones.length)]);
    const tilt=random()*.39+.04, phase=random()*24, ca=Math.cos(angle), sa=Math.sin(angle);
    for (let i=0;i<src.count;i++) {
      const a=src.getX(i), b=src.getY(i), c=src.getZ(i);
      const fracture=1+.14*Math.sin(7*a-4*b+9*c+phase);
      const u=(a+b*tilt)*w*fracture, v=c*d*fracture;
      const px=x+u*ca-v*sa, pz=z+v*ca+u*sa;
      const py=sea+h*(.41+.54*b+.12*a+.078*Math.cos(8*c+phase));
      const depth=Math.min(1,Math.max(0,(py-sea)*.62));
      const light=(.46+.54*depth)*(.73+.36*b+.13*Math.sin(phase+9*a));
      points.push(px,py,pz); colors.push(tint.r*light,tint.g*light,tint.b*light);

    }
  }
  // The high ridge shoulders the gallery. Lower, discontinuous reefs
  // fan out towards the Pacific, with sand pockets left between them.
  for (let row=0;row<4;row++) {
    for(let z=-57;z<58; z+=1.1+random()*2.7) {
      const x=-41-row*3-1.4*random()-.83*Math.sin(.17*z+row);
      const h=(7.3-1.7*row)*(.78+.31*random())+.76*Math.sin(.14*z);
      rock(x,z,h,2+random()*1.48,1.38+random()*1.85,random()-.41);
    }
  }
  for(const side of [-1,1]) for(let x=-38;x<1;x+=2.6)
    rock(x,side*(57+random()*2.7),4.2+random()*3,2.8,2.15+random(),side*.68);
  for(const [x,z,w,d,h] of [
    [-58,-73,10,8,9],[-72,-65,7,6,4],[-57,-50,6,7,4],[-64,-29,4,4,2.3],
    [-54,7,5,8,2],[-52,44,8,12,4],[-74,47,12,18,9],[-83,58,7,6,6],
    [-57,69,10,9,5],[-92,35,4,3,2.7],
  ]) {
    for(let i=0;i<14;i++) {
      const r=i/14, a=i*2.4, scale=1-r*.67;
      rock(x+w*r*Math.cos(a),z+d*r*Math.sin(a),h*scale*(.7+random()*.46),w*.6*scale,d*.48*scale,.53*random()-.4);
    }
  }
  for(let i=0;i<197;i++){
    const w=.32+random()**2*1.04;
    rock(-48-random()*9,-66+random()*129,w*(.7+random()),w,w*(.46+random()),random()*3);
  }
  // Small headlands conceal the right-angle corners of the coarse tidal grid.
  for (const [x,z,h] of [[-66,25,3.7],[-76,28,4.5],[-82,29,3.2],[-88,39,4.3],[-88,48,5.4],
    [-58,-76,5],[-68,-80,3.7],[-78,-79,2.7],[-66,-57,3.2]]) {
    for (let i=0;i<7;i++)
      rock(x+random()*6-3,z+random()*8-4,h*(.64+random()*.53),2.6+random()*2,2+random()*2,.4);
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(points,3));
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  g.setAttribute('uv',new T.BufferAttribute(new Float32Array(points.length/3*2),2));
  g.computeVertexNormals();
  // Keep the mineral grain in scale on steep faces as well as flat shelves.
  const n=g.attributes.normal;
  for(let i=0;i<n.count;i++) {
    const x=points[3*i], y=points[3*i+1], z=points[3*i+2];
    const up=Math.abs(n.getY(i));
    const u=Math.abs(n.getX(i))>Math.abs(n.getZ(i)) ? z : x;
    const v=up>.6 ? (u===x ? z : x) : y;
    g.attributes.uv.setXY(i,.34*u,.58*v-.12*u);
  }
  const ledge=new T.Mesh(g,new T.MeshStandardMaterial({map, vertexColors:true, roughness:.76}));
  ledge.receiveShadow=true;
  ledge.name='Sutro · Pacific rock shelf';
  root.add(ledge);
  large.dispose(); small.dispose();
}

function surf(root,map) {
  const t={value:0};
  const mat=new T.MeshStandardMaterial({map,roughness:.45,transparent:true,depthWrite:false});
  mat.onBeforeCompile=shader=>{
    shader.uniforms.sutroTime=t;
    shader.fragmentShader='uniform float sutroTime;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
      vec2 p=vMapUv;
      float now=sutroTime;
      vec2 flow=vec2(-.97,.12)*now;
      float roll=texture2D(map,(p+flow)*.019).r;
      float chop=texture2D(map,(p+flow*.46)*.053+roll*.035).r;
      float lace=texture2D(map,(p+flow*.26)*.152+chop*.027).r;
      float crest=.5+.5*sin(.82*p.x-.19*p.y-now*1.6+roll*6.+chop*3.);
      float edge=smoothstep(-72.,-48.,p.x+roll*6.);
      float foam=smoothstep(.61,.89,.29*chop+.49*lace+.22*crest+.15*edge);
      diffuseColor.rgb=mix(vec3(.036,.083,.10)*(.77+.8*roll),vec3(.75,.89,.92),foam);
      diffuseColor.a=smoothstep(-89.,-65.,p.x+chop*8.)*(1.-smoothstep(55.,77.,abs(p.y)))*
        clamp(edge*.9+.9*foam,0.,1.);
    `);
  };
  const g=new T.PlaneGeometry(52,156,26,26);
  g.rotateX(-Math.PI/2);
  const p=g.attributes.position;
  for(let i=0;i<p.count;i++) {
    const x=p.getX(i)-64,z=p.getZ(i);
    p.setXYZ(i,x,sea+.10+Math.max(0,64+x)*.063,z);
    g.attributes.uv.setXY(i,x,z);
  }
  g.computeVertexNormals();
  const breakers=new T.Mesh(g,mat);
  breakers.name='Sutro · breaking surf';
  root.add(breakers);
  return seconds=>{ t.value=seconds; };
}

export function buildShore(root,k) {
  let seed=1896;
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  seawall(k,random);
  const map=mineralGrain(random);
  outcrops(root,map,random);
  return surf(root,map);
}
