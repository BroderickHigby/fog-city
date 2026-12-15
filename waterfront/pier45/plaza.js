import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import {Builder, rgb} from '../marina-landmarks/geometry.js';
import {skyStarTreeWells} from './skystar-planes.js';
import {PIER45_PLAZA_TREES} from './plaza-site.mjs';

const lampX = -1932.83, lampZ = -1421.92;

function addPlazaLamp(parent, x, base, z) {
  const lamp = new Builder();
  const silver = rgb('#898e90'), rim = rgb('#515c61'), blue = rgb('#36586d');
  for (const [y,r,h,color] of [[0,.18,.35,rim],[.35,.123,5.50,silver],[3.48,.15,.075,rim],[5.83,.145,.12,rim],[5.95,.145,.17,blue]]) {
    lamp.cylinder(x,base+y,z,r,h,color,12);
  }
  lamp.ball(x,base+6.27,z,.193,rgb('#e1e2d9'),1.44,1);
  lamp.cylinder(x,base+6.48,z,.156,.065,silver,12);
  lamp.cylinder(x,base+6.54,z,.075,.09,rim,10);
  const point=(span,y)=>[x+span*.165,base+y,z+span*.986];
  lamp.rod(point(0,4.69),point(1.02,4.69),.019,silver,6);
  const scroll=[[.06,3.74],[.22,3.86],[.26,4.05],[.44,4.18],[.49,4.37],[.58,4.50],[.78,4.52],[.88,4.60],[.86,4.69]];
  for(let i=1;i<scroll.length;i++)lamp.rod(point(...scroll[i-1]),point(...scroll[i]),.017,silver,5);
  const mesh = new T.Mesh(lamp.geometry(),new T.MeshStandardMaterial({vertexColors:true,roughness:.72}));
  mesh.name='Jefferson plaza globe and cast bracket';
  mesh.receiveShadow=mesh.castShadow=true; parent.add(mesh);
  const face = new T.MeshStandardMaterial({color:0xffffff,roughness:.83,side:T.DoubleSide,alphaTest:.49,visible:false});
  if (typeof document !== 'undefined') new T.TextureLoader().load(new URL('./plaza-wayfinding.webp',import.meta.url).href,texture=>{
    texture.colorSpace=T.SRGBColorSpace;texture.anisotropy=roleAnisotropy('sign',4);
    face.map=texture;face.visible=true;face.needsUpdate=true;
  });
  const signs = new T.Mesh(new T.PlaneGeometry(.57,.99),face);
  signs.rotation.y=-1.405; signs.position.set(x-.155,base+2.93,z+.026);
  signs.name='Photographed evacuation-route plaques'; parent.add(signs);
}

// The plaza is paved right up to the trunks; the aerial and pedestrian photographs
// show flush openings between the curb, cafe and tram platform. Heights follow the paving.
export function addPier45Plaza(scene, ground) {
  const b = new Builder();
  const edge = rgb('#9c9386'), grate = rgb('#59584c'), soil = rgb('#645944');
  const originX = -1915, originZ = -1435, angle = -0.164;
  const c = Math.cos(angle), s = Math.sin(angle);
  for (const [, x, z, species] of PIER45_PLAZA_TREES) {
    const palm = species === 2;
    const radius = palm ? .96 : .77;
    const vertex = (u, v) => {
      const X = x + u*c - v*s, Z = z + u*s + v*c;
      return [X - originX, ground(X, Z) + .037, Z - originZ];
    };
    const corners = r => [vertex(-r,-r),vertex(r,-r),vertex(r,r),vertex(-r,r)];
    const outside = corners(radius), inside = corners(radius - .085);
    for (let i = 0; i < 4; ++i) {
      const j = (i + 1) % 4;
      b.quadFacing(outside[i], outside[j], inside[j], inside[i], edge, [0,1,0]);
    }
    b.quadFacing(...inside, palm ? grate : soil, [0,1,0]);
  }
  const m = new T.Mesh(b.geometry(), new T.MeshStandardMaterial({vertexColors:true, roughness:.96, polygonOffset:true, polygonOffsetFactor:-2, polygonOffsetUnits:-2}));
  m.position.set(originX, 0, originZ);
  m.name = 'Jefferson plaza and bakery sidewalk tree wells';
  m.receiveShadow = true;
  addPlazaLamp(m, lampX-originX, ground(lampX,lampZ), lampZ-originZ);
  scene.add(m, skyStarTreeWells(ground));
  return m;
}
