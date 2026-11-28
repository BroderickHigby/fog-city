import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

// Z stations are fractions of the vehicle's half length. Belt, hood and sill are metres.
const SHAPES = {
  'compact-hatch': { belt:.77, front:-.57, roofFront:-.19, roofRear:.54, rear:.94, hood:.67, sill:.22, taper:.76, arch:.018, grille:.48, kind:'hatch' },
  sedan: { belt:.77, front:-.45, roofFront:-.09, roofRear:.36, rear:.68, hood:.66, sill:.22, taper:.77, arch:.021, grille:.57, kind:'sedan' },
  'utility-suv': { belt:.98, front:-.53, roofFront:-.25, roofRear:.79, rear:.95, hood:.91, sill:.26, taper:.82, arch:.033, grille:.56, kind:'suv' },
  'short-pickup': { belt:1.02, front:-.52, roofFront:-.27, roofRear:.12, rear:.25, hood:.92, sill:.29, taper:.82, arch:.036, grille:.64, kind:'pickup' },
  'cargo-van': { belt:1.09, front:-.84, roofFront:-.49, roofRear:.84, rear:.96, hood:.90, sill:.25, taper:.86, arch:.029, grille:.61, kind:'van' },
};

const palette = {
  paint: [0xffffff, .31, .24], plastic: [0x252b30, .58, .05], rubber: [0x202327, .62, 0],
  grille: [0x171c20, .56, .05], metal: [0x8e969a, .32, .68], tyre: [0x202124, .90, 0],
  rim: [0xb8bec0, .24, .80], hub: [0x495258, .43, .5], amber: [0x9e571f, .22, .12],
  interior: [0x242a2c, .66, 0], upholstery: [0x59554e, .78, 0],
  light_headlight: [0xbebfba, .12, .22], light_taillight: [0x911511,.2,.06],
};

function materials() {
  const result = Object.fromEntries(Object.entries(palette).map(([name,[color,roughness,metalness]]) => {
    const emissive = name === 'light_headlight' ? 0xffe9cd : name === 'light_taillight' ? 0xef1608 : 0;
    return [name,new T.MeshStandardMaterial({name,color,roughness,metalness,emissive,emissiveIntensity:0})];
  }));
  result.glass = new T.MeshPhysicalMaterial({
    name:'fleet_glass', color:0x526773, transparent:true, opacity:.79, alphaTest:.001,
    metalness:.1, roughness:.10, clearcoat:1, clearcoatRoughness:.1, depthWrite:false,
  });
  return result;
}

class Parts {
  constructor() { this.groups = new Map(); this.panels = new Map(); }
  add(key, geometry) {
    if (!this.groups.has(key)) this.groups.set(key, []);
    this.groups.get(key).push(geometry);
  }
  quad(key, a,b,c,d, outward) {
    if (!this.panels.has(key)) this.panels.set(key,[]);
    const start = new T.Vector3().fromArray(a);
    const axis = new T.Vector3().fromArray(outward);
    for (const [p,q] of [[b,c],[c,d]]) {
      const u = new T.Vector3().fromArray(p).sub(start);
      const v = new T.Vector3().fromArray(q).sub(start);
      const normal = u.cross(v);
      if (normal.lengthSq() < 1e-14) continue;
      this.panels.get(key).push(...a,...(normal.dot(axis)>=0?p:q),...(normal.dot(axis)>=0?q:p));
    }
  }
  box(key, x,y,z,w,h,d) {
    this.add(key, new T.BoxGeometry(w,h,d).toNonIndexed().translate(x,y,z));
  }
  rounded(key, x,y,z,w,h,d,r) {
    this.add(key,new RoundedBoxGeometry(w,h,d,1,r).translate(x,y,z));
  }
  crease(key, points, radius) {
    const curve = new T.CatmullRomCurve3(points.map(p => new T.Vector3(...p)));
    this.add(key,new T.TubeGeometry(curve,points.length+2,radius,4,false).toNonIndexed());
  }
  finish(parent, mats, prefix='') {
    for (const [key, values] of this.panels) {
      const g = new T.BufferGeometry();
      g.setAttribute('position',new T.Float32BufferAttribute(values,3));
      const smooth = key === 'paint' || key === 'glass';
      const shape = smooth ? mergeVertices(g,1e-4) : g;
      shape.computeVertexNormals();
      this.add(key, shape.index ? shape.toNonIndexed() : shape);
    }
    for (const [key, list] of this.groups) {
      for (const g of list) g.deleteAttribute('uv');
      const m = new T.Mesh(mergeVertices(mergeGeometries(list)), mats[key]);
      m.name = prefix+key;
      parent.add(m);
    }
  }
}

function curve(a,b,t) { return a + (b-a)*t; }
function raised(point, delta) { return point.map((v,i)=>v+delta[i]); }

function shell(surface, spec, s) {
  const l=spec.lengthM/2, w=spec.bodyWidthM/2, radius=spec.wheelRadiusM, axle=spec.wheelbaseM/2;
  const fractions=new Set([-1,-.985,-.952,-.88,-.75,-.61,s.front,s.rear,.61,.75,.90,.958,.985,1]);
  for (const f of [-.97,-.93,.93,.97]) fractions.add(f);
  for (const end of [-axle,axle]) for(let i=0;i<=20;i++) fractions.add((end+(radius+.043)*Math.cos(i*Math.PI/20))/l);
  const coord=[...fractions].filter(f=>Math.abs(f)<=1).sort((a,b)=>a-b);
  const ring = f => {
    const z=f*l-Math.sign(f)*.029*Math.max(0,(Math.abs(f)-.91)/.09);
    const d=Math.min(Math.abs(z-axle),Math.abs(z+axle)), r=radius+.044;
    const opening=d<r ? Math.max(s.sill, radius+Math.sqrt(r*r-d*d)) : s.sill;
    const outer=w*(1-.225*Math.max(0,(Math.abs(f)-.86)/.14)**2);
    const deck=f<s.front ? curve(s.hood*.86,s.belt,(1+f)/(1+s.front)) : f>s.rear && s.kind!=='pickup' ? curve(s.belt,s.belt*.87,(f-s.rear)/(1-s.rear)) : s.belt;
    const shoulder=Math.max(opening+.04,deck-.095);
    return {z,outer,opening,deck, shoulder};
  };
  const points=coord.map(ring);
  const edge=(a,side) => [
    [side*a.outer*.97,a.opening+.012,a.z],
    [side*a.outer,Math.max(a.opening+.025,Math.min(a.shoulder-.025,s.sill+.18)),a.z],
    [side*a.outer*.987,a.shoulder,a.z],
    [side*a.outer*.92,a.deck,a.z],
  ];
  const pickup=s.kind==='pickup', bedStart=s.rear*l+.018;
  for(let i=0;i<points.length-1;i++){
    const a=points[i], b=points[i+1];
    for (const sign of [-1,1]){
      const rows=edge(a,sign), next=edge(b,sign);
      for(let j=0;j<3;j++) surface.quad('paint',rows[j],next[j],next[j+1],rows[j+1],[sign,0,0]);
      const arch=a.opening>s.sill+.03 || b.opening>s.sill+.03;
      if (arch) {
        surface.quad('rubber',rows[0],next[0],raised(next[0],[-sign*.13,-.028,0]),raised(rows[0],[-sign*.13,-.028,0]),[0,-1,0]);
        surface.quad('plastic',raised(rows[0],[sign*.007,0,0]),raised(next[0],[sign*.007,0,0]),raised(next[0],[sign*.007,s.arch,0]),raised(rows[0],[sign*.007,s.arch,0]),[sign,0,0]);
      }
    }
    const left=edge(a,-1).at(-1), right=edge(a,1).at(-1), l2=edge(b,-1).at(-1), r2=edge(b,1).at(-1);
    if (!pickup || a.z<bedStart-.03 || b.z>l-.15) {
      // Slight crown across the hood and decklid.
      const insideCabin = a.z >= s.front*l && b.z <= s.rear*l;
      if (!insideCabin) {
        for (const side of [-1,1]) {
          const p=side<0?left:right, q=side<0?l2:r2;
          const shoulder=[p[0]*.76,a.deck+.028,a.z], next=[q[0]*.76,b.deck+.028,b.z];
          surface.quad('paint',p,q,next,shoulder,[0,1,0]);
          surface.quad('paint',shoulder,next,[0,b.deck+.036,b.z],[0,a.deck+.036,a.z],[0,1,0]);
        }
      }
    } else {
      for (const [p,q] of [[left,l2],[right,r2]]) {
        const p1=raised(p,[-Math.sign(p[0])*.115,0,0]), q1=raised(q,[-Math.sign(q[0])*.115,0,0]);
        surface.quad('paint',p,q,q1,p1,[0,1,0]);
        surface.quad('plastic',p1,q1,raised(q1,[0,-.35,0]),raised(p1,[0,-.35,0]),[-Math.sign(p[0]),0,0]);
      }
    }
  }
  if(pickup){
    surface.box('plastic',0,s.belt-.37,(bedStart+l-.15)/2,w*1.54,.035,l-.15-bedStart);
    surface.box('plastic',0,s.belt-.205,bedStart,w*1.53,.34,.05);
    for(let i=-5;i<=5;i++)surface.box('rubber',i*w*.12,s.belt-.343,(bedStart+l-.17)/2,.026,.025,l-.18-bedStart);
  }
  const ends=[points[0],points.at(-1)];
  for(const [i,a] of ends.entries()){
    const e1=edge(a,-1), e2=edge(a,1), direction=i?1:-1;
    for(let j=0;j<3;j++)surface.quad('paint',e1[j],e2[j],e2[j+1],e1[j+1],[0,0,direction]);
    const middle=[0,a.deck+.036,a.z];
    surface.quad('paint',e1[3],e2[3],middle,middle,[0,0,direction]);
  }
  return ends;
}

function cabin(surface, spec, s) {
  const l=spec.lengthM/2, w=spec.bodyWidthM/2*.91, belt=s.belt+.015;
  const rise=spec.heightM-belt, roof=w*s.taper;
  const z0=s.front*l, z1=s.roofFront*l, z2=s.roofRear*l, z3=s.rear*l;
  const glassFront = {
    bottom: [w*.93,belt+.07,z0+.05],
    top: [roof*.94,spec.heightM-.105,z1-.035],
  };
  const glassRear = {
    bottom: [w*.92,belt+.06,z3-.055],
    top: [roof*.94,spec.heightM-.105,z2+.035],
  };
  const mirror=(p,sign)=>[sign*p[0],p[1],p[2]];
  const blend=(a,b,f)=>a.map((v,i)=>curve(v,b[i],f));
  const roofEdge = spec.heightM-.054;
  const cross = [-1,-.88,-.56,0,.56,.88,1];
  for(let i=0;i<cross.length-1;i++){
    const section=(t,z)=>{
      const bow=(1-t*t);
      return [t*roof,roofEdge+.054*bow,z];
    };
    surface.quad('paint',section(cross[i],z1),section(cross[i+1],z1),section(cross[i+1],z2),section(cross[i],z2),[0,1,0]);
  }
  for (const [front,g] of [[true,glassFront],[false,glassRear]]) {
    const lower=front?z0:z3, upper=front?z1:z2, normal=[0,.35,front?-1:1];
    const glass=front||s.kind!=='van';
    const windCurve=(p,t)=>[t*p[0],p[1],p[2]+(front?-1:1)*(1-t*t)*.065];
    for(let i=0;i<cross.length-1;i++){
      const a=cross[i], b=cross[i+1], at=windCurve(g.bottom,a), bt=windCurve(g.bottom,b), au=windCurve(g.top,a), bu=windCurve(g.top,b);
      surface.quad(glass?'glass':'paint',at,bt,bu,au,normal);
      surface.quad('rubber',[a*w,belt,lower],[b*w,belt,lower],bt,at,normal);
      surface.quad('paint',au,bu,[b*roof,roofEdge+.054*(1-b*b),upper],[a*roof,roofEdge+.054*(1-a*a),upper],normal);
    }
  }
  for (const sign of [-1,1]){
    const p0=mirror(glassFront.bottom,sign), p1=mirror(glassFront.top,sign);
    const q0=mirror(glassRear.bottom,sign), q1=mirror(glassRear.top,sign);
    const side=(a,b,s0,s1,key)=>surface.quad(key,a,b,s1,s0,[sign,0,0]);
    side([sign*w,belt,z0],[sign*w,belt,z3],p0,q0,'rubber');
    side(p1,q1,[sign*roof,roofEdge,z1],[sign*roof,roofEdge,z2],'paint');
    const near=p0[2]+.16, far=q0[2]-.11;
    const ranges=s.kind==='van'?[0,.39,.43,1]:s.kind==='pickup'?[0,.48,.53,1]:[0,.46,.50,.74,.77,1];
    const zBottom=t=>curve(near,far,t);
    for(let i=0;i<ranges.length-1;i++){
      const a=ranges[i], b=ranges[i+1], isGlass=s.kind==='van'?i===0:i%2===0;
      const lowerA=blend(p0,q0,(zBottom(a)-p0[2])/(q0[2]-p0[2]));
      const lowerB=blend(p0,q0,(zBottom(b)-p0[2])/(q0[2]-p0[2]));
      side(lowerA,lowerB,blend(p1,q1,a),blend(p1,q1,b),isGlass ? 'glass' : s.kind==='van' && i===2 ? 'paint' : 'rubber');
    }
    side(p0,raised(p0,[0,0,.16]),p1,p1,'rubber');
    side(raised(p0,[-sign*.018,.005,-.016]),raised(p0,[sign*.022,.007,.04]),
      raised(p1,[-sign*.021,.014,-.015]),raised(p1,[sign*.025,.009,.027]),'rubber');
    side(raised(q0,[0,0,-.11]),q0,q1,q1,'rubber');
    const mirrorZ=p0[2]+.18;
    const mx=sign*(spec.bodyWidthM/2+.022);
    const width=spec.totalWidthM/2-Math.abs(mx);
    surface.rounded('paint',mx,belt+.12,mirrorZ,width*1.55,.104,.19,.028);
    surface.box('metal',mx,belt+.12,mirrorZ+.097,width*1.45,.074,.013);
    for(const z of [z0+(z3-z0)*.39,z0+(z3-z0)*.70]){
      surface.box('plastic',sign*(w*1.102),belt-.15,z,.018,.033,.134);
      surface.box('metal',sign*(w*1.11),belt-.14,z,.013,.014,.104);
    }
    // Stamp the shut lines into the large painted door surface. Break the highlight
    // at the belt and kick the rear seam forward before it meets the wheel arch.
    const panelX=spec.bodyWidthM/2;
    const endFractions=s.kind==='pickup'?[.50]:s.kind==='van'?[.34,.73]:[.45,.72];
    for (const t of endFractions) {
      const z=curve(z0,z3,t);
      const base=Math.abs(Math.abs(z)-spec.wheelbaseM/2)<spec.wheelRadiusM+.07?s.belt-.20:s.sill+.13;
      surface.crease('rubber',[[sign*panelX*.94,belt-.018,z],[sign*panelX*.992,belt-.11,z+.01],
        [sign*panelX,base+.06,z-.018],[sign*panelX*.996,base,z-.07]],.004);
    }
    surface.box('plastic',sign*panelX*.971,s.sill+.049,0,.035,.048,spec.wheelbaseM-spec.wheelRadiusM*2-.12);
    if (s.kind==='suv') {
      surface.box('metal',sign*roof*.72,spec.heightM-.012,(z1+z2)/2,.034,.023,z2-z1-.28);
      for (const z of [z1+.21,z2-.21]) surface.box('plastic',sign*roof*.72,spec.heightM-.029,z,.048,.026,.10);
    }
    if (s.kind==='van'){
      const inset=sign*(w+.081);
      surface.box('rubber',inset,belt+.36,(z2+z3)/2,.012,.006,(z3-z2)*.57);
    }
  }
  surface.box('interior',0,belt-.07,curve(z0,z1,.24),w*1.6,.115,.31);
  surface.box('interior',0,belt-.19,curve(z0,z3,.52),w*1.84,.06,(z3-z0)*.89);
  if (s.kind==='van') surface.box('interior',0,belt+rise*.43,curve(z0,z3,.54),w*1.66,rise*.83,.064);
  for(const sign of [-1,1]){
    const x=sign*w*.45, z=curve(z0,z3,.49);
    surface.box('interior',x,belt-.16,z,.36,.17,.28);
    surface.box('upholstery',x,belt+.065,z+.11,.34,.44,.115);
    surface.box('interior',x,belt+.32,z+.115,.19,.13,.095);
  }
  const steering = new T.TorusGeometry(.108,.019,8,22).toNonIndexed().rotateX(-.63);
  steering.translate(-w*.43,belt+.085,curve(z0,z1,.77));
  surface.add('interior',steering);
  surface.box('interior',-w*.43,belt+.085,curve(z0,z1,.77),.187,.025,.026);
  for(const side of [-1,1]){
    surface.box('rubber',side*w*.40,belt+.058,z0+.055,w*.60,.015,.021);
  }
}

function fascia(surface,spec,s,ends) {
  const [front,rear]=ends, l=spec.lengthM/2;
  const full = s.kind==='van'||s.kind==='pickup';
  for(const [i,end] of [front,rear].entries()){
    const frontSide=i===0, dir=frontSide?-1:1, z=dir*(l-.034);
    const w=end.outer*.92;
    surface.box('plastic',0,s.sill+.133,z,w*2.02,.158,.048);
    surface.box('metal',0,s.sill+.189,z+dir*.025,w*1.81,.029,.013);
    const panelY=end.deck-.18;
    if(frontSide){
      const gw=w*s.grille, gh=full?.255:.15;
      surface.box('grille',0,panelY-.023,z,gw*2,gh,.046);
      const strands=full?6:4;
      for(let k=0;k<strands;k++){
        const t=k/(strands-1)-.5;
        if(s.kind==='suv')surface.box('metal',t*gw*1.8,panelY-.023,z-.025,.014,gh*.85,.013);
        else surface.box('metal',0,panelY-.023+t*gh*.82,z-.025,gw*1.90,.012,.013);
      }
      if (panelY-.22>s.sill+.08) surface.box('plastic',0,panelY-.22,z,gw*.87,.07,.045);
      surface.box('metal',0,panelY+.022,z-.031,.074,.037,.01);
    } else {
      surface.box('grille',0,panelY-.11,z,.37,.14,.035);
      surface.box('metal',0,panelY-.11,z+.024,.30,.077,.008);
      surface.box('plastic',0,panelY+.05,z,.13,.027,.043);
      if(s.kind==='van')surface.box('rubber',0,panelY+.16,z+.004,.023,.34,.023);
    }
    for(const sign of [-1,1]){
      const lampZ=z+dir*.006;
      const mx=w*sign*(frontSide?.74:.79);
      const lampW=w*(frontSide?.41:.28);
      const lampH=frontSide?.124:full?.238:.15;
      surface.box('grille',mx,panelY,z,lampW+.04,lampH+.035,.043);
      const lens=frontSide?'light_headlight':'light_taillight';
      const inset=(frontSide?.105:.035)*lampW;
      const outer=mx+sign*lampW/2, inner=mx-sign*lampW/2;
      surface.quad(lens,[inner+sign*inset,panelY-lampH*.42,lampZ+dir*.019],
        [outer,panelY-lampH*.50,lampZ+dir*.019], [outer,panelY+lampH*.50,lampZ+dir*.019],
        [inner,panelY+lampH*.34,lampZ+dir*.019],[0,0,dir]);
      if (frontSide) {
        for (const at of [-.23,.18])
          surface.box('metal',mx+at*lampW,panelY,lampZ-.022,.009,lampH*.73,.005);
      } else {
        surface.box('amber',mx,panelY+.023,lampZ+.023,lampW*.91,.016,.006);
      }
      surface.box(frontSide?'amber':'metal',sign*w*.96,panelY-lampH*.23,z+dir*.024,.044,lampH*.35,.008);
      surface.box('plastic',sign*w*.81,s.sill+.17,z,.10,.065,.047);
    }
  }
}

function wheel(spec,hub,mats) {
  const R=spec.wheelRadiusM, W=spec.wheelWidthM, side=Math.sign(hub[0]);
  const root=new T.Group();
  root.position.fromArray(hub);
  const parts=new Parts();
  const axial=(mat, radius1, radius2, d, x)=>parts.add(mat,new T.CylinderGeometry(radius1,radius2,d,28).toNonIndexed().rotateZ(-Math.PI/2).translate(x,0,0));
  axial('tyre',R,R,W*.70,0);
  for(const end of [-1,1]){
    axial('tyre',end>0?R*.93:R,end>0?R:R*.93,W*.13,end*W*.41);
  }
  const face=side*W*.485;
  // The lip is a ring, leaving clear openings between the swept alloy spokes.
  const lip=new T.LatheGeometry([
    new T.Vector2(R*.60,-.013),new T.Vector2(R*.62,.007),
    new T.Vector2(R*.665,.011),new T.Vector2(R*.68,-.008),
  ],28).toNonIndexed().rotateZ(-side*Math.PI/2).translate(face,0,0);
  parts.add('rim',lip);
  axial('hub',R*.57,R*.57,.012,face-side*.025);
  axial('rim',R*.18,R*.19,.022,face+side*.009);
  const spokes=spec.id==='utility-suv'?6:spec.id==='sedan'?8:5;
  for(let i=0;i<spokes;i++){
    const a=i*Math.PI*2/spokes;
    const blade=new T.BoxGeometry(.022,R*.49,R*(spokes===5?.107:.085)).toNonIndexed()
      .rotateX(-.18).translate(face+side*.011,R*.40,0).rotateX(a);
    parts.add('rim',blade);
  }
  for (let i=0;i<5;i++) {
    const a=i*Math.PI*2/5;
    parts.add('hub',new T.CylinderGeometry(R*.026,R*.026,.008,6).toNonIndexed()
      .rotateZ(Math.PI/2).translate(face+side*.023,Math.cos(a)*R*.12,Math.sin(a)*R*.12));
  }
  parts.finish(root,mats,'wheel_');
  return root;
}

export function makeFleetFamily(spec) {
  const s=SHAPES[spec.id], mats=materials();
  const root=new T.Group();
  root.name=spec.id;
  root.userData={fcFamily:spec.id,front:'-Z',authored:true};
  const parts=new Parts();
  const ends=shell(parts,spec,s);
  cabin(parts,spec,s);
  fascia(parts,spec,s,ends);
  parts.finish(root,mats,'body_');
  for (const [name,{hub}] of Object.entries(spec.wheels)) {
    const part=wheel(spec,hub,mats);
    part.name=name;
    root.add(part);
  }
  return root;
}
