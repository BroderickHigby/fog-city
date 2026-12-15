import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import {shopWindows} from '../../src/render/storefront-lettering.ts';
import sites from './sites.json' with {type:'json'};

function fascia(site) {
  const canvas=document.createElement('canvas');
  const h=.78, width=site.width;
  canvas.width=1024;canvas.height=Math.round(1024*h/width);
  const ctx=canvas.getContext('2d'), [base,ink]=site.colors, H=canvas.height;
  const rh=site.id==='rh-san-francisco';
  ctx.fillStyle=base;ctx.fillRect(0,0,1024,H);
  ctx.fillStyle=ink;ctx.textBaseline='middle';ctx.textAlign='center';
  const title=rh?'RH':site.name, center=512;
  ctx.font=(rh?'500 ':'bold ')+Math.round(H*(rh?.90:.57))+'px '+(rh || site.id==='green-apple-books' || site.id==='dandelion-chocolate'?'Georgia':'Arial');
  ctx.fillText(title,center,H*.53,1024-58);
  const texture=new T.CanvasTexture(canvas);texture.colorSpace=T.SRGBColorSpace;texture.anisotropy=roleAnisotropy('sign',8);
  const fixture=new T.Group(), back=new T.Mesh(new T.BoxGeometry(width,h,.13),new T.MeshStandardMaterial({color:base,roughness:.73}));
  fixture.add(back);
  const face=new T.Mesh(new T.PlaneGeometry(width,h),new T.MeshStandardMaterial({map:texture,roughness:.77,emissiveMap:texture,emissive:0xffffff,emissiveIntensity:.14}));
  face.position.z=.069;fixture.add(face);
  // Clear the existing entrance canopy on Heath's wide facade.
  if(site.id==='heath-ceramics'){
    back.position.y=.77;
    face.position.y=.77;
  }
  // The asset team can replace this dressed entrance independently of the survey anchor.
  // Brass pulls, recessed glazing and a shallow lintel give the doorway depth at cab height.
  const metal=new T.MeshStandardMaterial({color:rh?0x6b5c45:0x373839,roughness:.44,metalness:.58});
  const glass=new T.MeshStandardMaterial({color:rh?0x485959:0x344950,roughness:.23,metalness:.36});
  const stone=new T.MeshStandardMaterial({color:rh?0xccbba4:0x555250,roughness:.84});
  function piece(x,y,z,w,h,d,material) {
    const mesh=new T.Mesh(new T.BoxGeometry(w,h,d),material);mesh.position.set(x,y,z);fixture.add(mesh);
  }
  const bay=Math.min(width-.2,4.5), height=2.72, bottom=-3.13;
  piece(0,bottom+height/2,-.008,bay,height,.085,glass);
  const category = {
    'corgi-cafe':'cafe', 'capital-one-cafe':'cafe', 'dandelion-chocolate':'specialty-food',
    'bi-rite-market':'grocery'
  }[site.id] ?? 'shop';
  const display=shopWindows([{id:site.id,name:site.name,category,heading:Math.PI,x:0,z:0}],()=>0);
  if(display) {
    display.scale.set((bay-.13)/4.08,(height-.08)/3.16,1);
    display.position.set(0,bottom,.042);
    fixture.add(display);
  }
  for(const side of [-1,1]) {
    piece(side*bay/2,bottom+height/2,.038,.12,height,.18,stone);
    piece(side*.54,bottom+1.19,.06,.055,2.38,.075,metal);
  }
  piece(0,bottom+2.37,.06,bay,.07,.085,metal);
  piece(.36,bottom+1.08,.14,.028,.42,.06,metal);
  if(['corgi-cafe','bi-rite-market','dandelion-chocolate','green-apple-books'].includes(site.id)) {
    const awning=new T.MeshStandardMaterial({color:base,roughness:.91});
    piece(0,-.43,.32,width+.12,.085,.78,awning);
    piece(0,-.52,.69,width+.12,.13,.04,awning);
  }
  fixture.position.fromArray(site.center);fixture.rotation.y=Math.atan2(...site.normal);
  fixture.name=site.name;return fixture;
}

export function createBusinessFronts(scene) {
  const signs=sites.filter(site=>!site.landmark).map(site=>({site,mesh:null}));
  return function update(viewer) {
    for(const sign of signs) {
      const [x,,z]=sign.site.center, close=(viewer.x-x)**2+(viewer.z-z)**2<200**2;
      if(close && !sign.mesh){sign.mesh=fascia(sign.site);scene.add(sign.mesh);}
      if(sign.mesh)sign.mesh.visible=close;
    }
  };
}
