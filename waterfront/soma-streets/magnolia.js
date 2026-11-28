// The Third Street frontage photograph shows low divided trunks and raised,
// irregular masses of evergreen leaves. The aerial supplies the two crown axes.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export function magnoliaSprayTexture() {
  const map = new T.TextureLoader().load(new URL('../hyde-pier/magnolia.webp', import.meta.url).href);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}

export function magnoliaPrototype(far) {
  let seed = 311036;
  const random = () => (seed = (Math.imul(seed,1664525) + 1013904223) >>> 0) / 4294967296;
  const wood = [], sprays = [], tips = [];
  const face = new T.Vector3(0,0,1);
  const bark = new T.Color(0x655d50);
  const point = (angle, radius, y) => new T.Vector3(Math.cos(angle)*radius,y,Math.sin(angle)*radius);
  function limb(points,base,tip,sides) {
    const path = new T.CatmullRomCurve3(points);
    const rings = far ? points.length-1 : (points.length-1)*3;
    const radial = far ? 4 : sides;
    const g = new T.TubeGeometry(path,rings,1,radial,false);
    const pos=g.getAttribute('position'),normals=g.getAttribute('normal');
    const normal=new T.Vector3(),tint=[];
    for(let i=0;i<=rings;i++){
      const t=i/rings, centre=path.getPointAt(t);
      const radius=T.MathUtils.lerp(base,tip,t);
      for(let j=0;j<=radial;j++){
        const k=i*(radial+1)+j,phase=2*Math.PI*j/radial;
        normal.fromBufferAttribute(normals,k);
        const r=radius*(1+.055*Math.cos(phase*3+t*1.4));
        pos.setXYZ(k,centre.x+normal.x*r,centre.y+normal.y*r,centre.z+normal.z*r);
        const value=.93+.13*Math.cos(phase*3+t)+.07*Math.sin(phase*2-t*2);
        tint.push(bark.r*value,bark.g*value,bark.b*value);
      }
    }
    g.setAttribute('color',new T.Float32BufferAttribute(tint,3));wood.push(g);
  }
  const root=new T.Vector3(0,-.11,0), ankle=new T.Vector3(-.045,.45,.025);
  const fork=new T.Vector3(.085,1.62,-.045);
  const leader=new T.Vector3(-.02,2.47,.08);
  limb([root,ankle,fork,leader],.129,.065,10);
  // The seven leaders connect along the trunk, with narrower twigs leaving the
  // *curved* leaders themselves. Both distance tiers share the same crotches.
  for(let i=0;i<7;i++){
    const angle=[.18,1.04,2.34,3.38,4.72,5.64,2.73][i];
    const reach=[1.60,1.46,1.51,1.52,1.65,1.44,.65][i];
    const y=[4.56,4.79,5.04,4.48,4.69,4.59,5.25][i];
    const start=fork.clone().lerp(leader,i/7);
    const elbow=point(angle-.17,reach*.54,start.y+.56);
    const shoulder=point(angle-.03,reach*.84,y-.80);
    const crown=point(angle+.11,reach,y);
    const scaffold=[start,elbow,shoulder,crown];
    if(!far || i%2===0)limb(scaffold,.081-i*.004,.018,7);
    const division=new T.CatmullRomCurve3(scaffold).getPointAt(.67);
    for(const side of [-1,1]){
      const tip=point(angle+side*.39,reach*(side<0?.93:1.10),y+(side<0?.29:.02));
      if(!far)limb([division,division.clone().lerp(tip,.52).add(new T.Vector3(0,-.10,0)),tip],.031,.008,5);
      tips.push(tip);
    }
  }
  const count=far?48:268;
  for(let i=0;i<count;i++){
    const centre=tips[i%tips.length],az=random()*Math.PI*2;
    const v=2*random()-1,r=Math.sqrt(1-v*v)*(.35+.65*Math.sqrt(random()));
    const pos=centre.clone().add(new T.Vector3(Math.cos(az)*r*.81,v*.97,Math.sin(az)*r*.84));
    const size=far?1.28+random()*.55:.53+random()*.52;
    const g=new T.PlaneGeometry(size*(1.04+.21*random()),size);
    const normal=new T.Vector3(Math.cos(az)*r,v*.7+.25,Math.sin(az)*r).normalize();
    g.rotateZ((random()-.5)*2.3);
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(face,normal));
    g.translate(pos.x,pos.y,pos.z);
    const colors=[],normals=g.getAttribute('normal');
    const shade=(.74+.25*random())*(.91+.09*(v+1)*.5);
    for(let j=0;j<4;j++){
      normals.setXYZ(j,normal.x,normal.y,normal.z);
      const value=shade*(j<2?1:.93);
      colors.push(value,value*.98,value*.92);
    }
    g.setAttribute('color',new T.Float32BufferAttribute(colors,3));sprays.push(g);
  }
  const parts={bark:mergeGeometries(wood),leaves:mergeGeometries(sprays)};
  for(const g of [...wood,...sprays])g.dispose();
  // Measured placements scale this radius and height independently in local axes.
  let reach=0,high=0;
  const p=parts.leaves.getAttribute('position');
  for(let i=0;i<p.count;i++){reach=Math.max(reach,Math.hypot(p.getX(i),p.getZ(i)));high=Math.max(high,p.getY(i));}
  for(const g of Object.values(parts)){
    g.scale(2.1/reach,6.6/high,2.1/reach);
    g.computeBoundingSphere();g.computeBoundingBox();
  }
  return parts;
}
