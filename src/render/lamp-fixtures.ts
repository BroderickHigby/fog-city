// Geometry is authored at the pole foot. Both solids share that pivot in the
// renderer and the collision animation. Road arms extend towards local -z.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function merge(parts: T.BufferGeometry[]) {
  const geometry = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  geometry.computeBoundingSphere();
  return geometry;
}

function lathe(profile: number[][], sides = 14) {
  return new T.LatheGeometry(profile.map(point => new T.Vector2(point[0], point[1])), sides);
}

export function roadLampGeometry() {
  const shaft = lathe([[.2,0],[.2,.065],[.171,.1],[.155,.35],[.14,.4],[.14,.45],[.112,.48],
    [.088,5.8],[.107,5.83],[.107,5.94],[.086,5.96],[.085,6.87]]);
  const reach = new T.CatmullRomCurve3([
    new T.Vector3(0,6.78,0),new T.Vector3(0,6.91,-.22),new T.Vector3(0,7.12,-.83),
    new T.Vector3(0,7.16,-1.39),new T.Vector3(0,7.095,-1.68),
  ]);
  const fixings = [];
  for (const dx of [-.119,.119]) for (const dz of [-.119,.119])
    fixings.push(new T.CylinderGeometry(.022,.022,.028,6).translate(dx,.076,dz));
  // Cast cobra-head shell with a separate rolled rim. The refractor dips below
  // the rim and widens towards the road end of the arm.
  const shell = lathe([[.445,-.042],[.47,-.025],[.47,.004],[.42,.038],[.32,.077],[.14,.109],[.001,.115]],20)
    .scale(.5,1,1).translate(0,7.075,-1.76);
  const rim = lathe([[.43,-.041],[.472,-.039],[.48,-.025],[.472,-.018]],20)
    .scale(.51,1,1).translate(0,7.075,-1.76);
  const mount = new T.CylinderGeometry(.071,.082,.24,12).rotateX(Math.PI/2).translate(0,7.074,-1.37);
  const sensor = lathe([[.052,0],[.052,.022],[.041,.032],[.038,.065],[.031,.074]],12).translate(0,7.18,-1.63);
  const access = new T.BoxGeometry(.134,.245,.028).translate(0,.728,.120);
  const fasteners = [.633,.819].map(y =>
    tint(new T.CylinderGeometry(.012,.012,.013,6).rotateX(Math.PI/2).translate(0,y,.14),'#b2b1a4'));
  const foot = merge([tint(shaft,'#657075'),tint(new T.TubeGeometry(reach,12,.056,8,false),'#68767c'),
    tint(shell,'#9ba8a9'),tint(rim,'#55616a'),tint(mount,'#6f7b7e'),tint(sensor,'#323e46'),
    tint(access,'#4e5a5e'),...fasteners,...fixings.map(geo => tint(geo,'#9eaaa9'))]);
  const lens = lathe([[.002,-.076],[.16,-.068],[.28,-.051],[.34,-.039],[.38,-.031],[.415,-.008],[.445,0]],24)
    .scale(.51,1,1).translate(0,7.038,-1.76);
  const lensPos = lens.getAttribute('position');
  const colors = new Float32Array(lensPos.count*3);
  for(let i=0;i<lensPos.count;i++){
    const u = lens.getAttribute('uv').getX(i);
    const prism = .92 + .08*Math.cos(u*Math.PI*24);
    const edge = Math.min(1, Math.abs(lensPos.getZ(i)+1.76)/.44);
    new T.Color(.8*prism,(.80+.08*edge)*prism,(.74+.2*edge)*prism).toArray(colors,i*3);
  }
  lens.setAttribute('color',new T.BufferAttribute(colors,3));
  return { foot,lens,reach:1.75,lensHeight:6.98 };
}

function tint(geometry: T.BufferGeometry, color: string) {
  const tone = new T.Color(color), count = geometry.getAttribute('position').count;
  const colors = new Float32Array(count*3);
  for (let i=0; i<count; i++) tone.toArray(colors,i*3);
  geometry.setAttribute('color',new T.BufferAttribute(colors,3));
  return geometry;
}

// Marina's glazed four-sided lanterns on tapered posts, with a bell-shaped
// socket, sloping cap, finial, and a frame separating the four panes.
export function marinaLanternGeometry() {
  const metal = '#485052';
  const column = tint(lathe([[.2,0],[.2,.085],[.161,.14],[.148,.55],[.132,.6],
    [.115,.72],[.094,3.7],[.085,5.16],[.11,5.19],[.11,5.26],[.07,5.29]]),'#99978c');
  const socket = tint(lathe([[.072,5.23],[.088,5.29],[.127,5.32],[.156,5.39],[.192,5.41]]),metal);
  const square = (radius: number, bottom: number, top: number, width: number) =>
    new T.CylinderGeometry(radius,width,top-bottom,4,1,false,Math.PI/4).translate(0,(top+bottom)/2,0);
  const sill = tint(square(.217,5.39,5.455,.195),metal);
  const cornice = tint(square(.309,5.855,5.91,.309),metal);
  const cap = tint(square(.055,5.91,6.115,.321),metal);
  const spike = tint(lathe([[.055,6.1],[.047,6.15],[.064,6.19],[.033,6.23],[.014,6.28],[0,6.315]],10),metal);
  // Cast pedestal rings, a service door and a stepped drip edge below the cap
  // give the base and head distinct silhouettes in a curb-height view.
  const base = tint(lathe([[.215,0],[.215,.045],[.206,.068],[.181,.082],[.174,.116]],18),'#78786e');
  const collar = tint(lathe([[.141,.54],[.153,.56],[.155,.585],[.14,.601]],18),'#888a7d');
  const service = tint(new T.BoxGeometry(.105,.194,.018).translate(0,.314,.147),'#7e8176');
  const button = tint(new T.CylinderGeometry(.012,.012,.013,6).rotateX(Math.PI/2).translate(0,.382,.16),'#a6a597');
  const lip = tint(square(.326,5.901,5.925,.327),'#707977');
  const bottomRing = tint(square(.221,5.43,5.454,.216),'#58615d');
  const parts = [column,base,collar,service,button,socket,sill,bottomRing,cornice,lip,cap,spike];
  for (const sx of [-1,1]) for (const sz of [-1,1]) {
    const a = new T.Vector3(sx*.147,5.426,sz*.147), b = new T.Vector3(sx*.211,5.881,sz*.211);
    const direction = b.clone().sub(a);
    const bar = new T.CylinderGeometry(.016,.018,direction.length(),7);
    bar.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),direction.normalize()));
    bar.translate((a.x+b.x)/2,(a.y+b.y)/2,(a.z+b.z)/2);
    parts.push(tint(bar,metal));
  }
  for(let face=0;face<4;face++){
    const seam=new T.CylinderGeometry(.009,.013,.310,6);
    const a=new T.Vector3(0,6.11,.038), b=new T.Vector3(0,5.928,.224);
    const axis=b.clone().sub(a);
    seam.scale(1,axis.length()/.310,1);
    seam.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),axis.normalize()));
    seam.translate(0,(a.y+b.y)/2,(a.z+b.z)/2).rotateY(face*Math.PI/2+Math.PI/4);
    parts.push(tint(seam,'#666d67'));
  }
  const foot = merge(parts);
  // Opal glazing catches skylight at the edges, with a brighter translucent
  // core around the bulb. A tiny bow gives each pane a real specular highlight.
  const panels = [];
  for (let face=0; face<4; face++) {
    const panel = new T.PlaneGeometry(1,1,12,8);
    const positions = panel.getAttribute('position');
    const colors = new Float32Array(positions.count*3);
    for (let i=0; i<positions.count; i++) {
      const u = positions.getX(i)*2, v = positions.getY(i)+.5;
      const radius = .137+v*.061;
      const flute=.0014*Math.cos(u*Math.PI*6);
      const bulge = (.009+flute)*(1-u*u)*Math.sin(v*Math.PI);
      positions.setXYZ(i,u*radius,5.441+.419*v,radius+bulge);
      const edge = Math.abs(u)**2, hot = Math.exp(-3*u*u-6*(v-.43)**2);
      colors[3*i] = .47+.48*hot-.15*edge;
      colors[3*i+1] = .52+.38*hot-.13*edge;
      colors[3*i+2] = .55+.24*hot-.09*edge;
    }
    panel.setAttribute('color',new T.BufferAttribute(colors,3));
    panel.computeVertexNormals();
    panels.push(panel.rotateY(face*Math.PI/2));
  }
  const lens = merge(panels);
  return { foot,lens,reach:0,lensHeight:5.65 };
}
