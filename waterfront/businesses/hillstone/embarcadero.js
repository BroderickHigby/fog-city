// The long northeast return is separate from the signed southwest dining court.
import { Color, MeshStandardMaterial, RepeatWrapping, SRGBColorSpace, TextureLoader, Vector2 } from 'three';
import { roleAnisotropy } from '../../look/texture-roles.mjs';
const color = value => new Color(value).toArray();
const frame = color(0x454e47), bronze = color(0x6c6658), brick = color(0xc6b6ad);
const walnut = color(0x947051), woodEdge = color(0x71553e), ceiling = color(0x75634d);
const mottledFoot = color(0x918274), sill = color(0xa69984);
const upholstery = color(0x963e35), shadowRed = color(0x65372f), linen = color(0xd5c6ac);
const metalUrls = [
  new URL('../../marina-houses/textures/steel-painted_albedo.webp', import.meta.url),
  new URL('../../marina-houses/textures/steel-painted_normal.webp', import.meta.url),
  new URL('../../marina-houses/textures/steel-painted_orm.webp', import.meta.url),
];
const woodUrls = [
  new URL('../../marina-houses/textures/trim-painted-wood_albedo.webp', import.meta.url),
  new URL('../../marina-houses/textures/trim-painted-wood_normal.webp', import.meta.url),
  new URL('../../marina-houses/textures/trim-painted-wood_orm.webp', import.meta.url),
];

export function diningFinish(kind) {
  const metal = kind === 'metal';
  const maps = (metal ? metalUrls : woodUrls).map(url => new TextureLoader().load(url.href));
  maps[0].colorSpace = SRGBColorSpace;
  for (const map of maps) {
    map.wrapS = map.wrapT = RepeatWrapping;
    map.repeat.setScalar(metal ? .96 : .8);
    map.anisotropy = roleAnisotropy('facade',8);
  }
  return new MeshStandardMaterial({
    name: metal ? 'restaurant:painted window frames' : 'restaurant:joinery',
    vertexColors:true, map:maps[0], normalMap:maps[1], roughnessMap:maps[2], metalnessMap:maps[2],
    normalScale:new Vector2(.52,.52), roughness:1, metalness:metal ? .72 : .02,
  });
}

export function addEmbarcaderoRoom({ a, b, floor, masonry, metal, wood, solid, glazing, shades, lamps }) {
  const dx=b[0]-a[0], dz=b[1]-a[1], length=Math.hypot(dx,dz), angle=Math.atan2(dz,dx);
  const toWorld=(u,y,v)=>[a[0]+(u*dx-v*dz)/length,floor+y,a[1]+(u*dz+v*dx)/length];
  const box=(batch,u,y,v,w,h,d,col) => {
    const [x,base,z]=toWorld(u,y,v);
    batch.box(x,base,z,w,h,d,angle,col);
  };
  const face=(batch,u0,u1,y0,y1,v,col)=>batch.quad(
    toWorld(u0,y0,v),toWorld(u1,y0,v),toWorld(u1,y1,v),toWorld(u0,y1,v),col);
  const column=(batch,u,v,y0,y1,rb,rt,col,sides=12) => {
    const [x,y,z]=toWorld(u,y0,v); batch.column(x,z,y,floor+y1,rb,rt,sides,col);
  };
  const center=length/2, span=length/4;
  // Four structural bays follow the piers visible along the 2024 aerial roof edge.
  // A lower, darker splash course and a sloped cap follow the base of the glazing.
  for (let bay=0; bay<4; bay++)
    box(masonry,span*(bay+.5),-.68,.02,span,.92,.40,mottledFoot);
  box(masonry,center,.24,.02,length, .38,.40,brick);
  box(metal,center,.60,.055,length,.065,.46,sill);
  box(metal,center,2.91,.025,length,.23,.40,frame);
  box(metal,center,3.12,.11,length,.085,.54,bronze);
  box(wood,center,2.76,-1.58,length-.20,.11,2.95,ceiling);
  box(wood,center,.04,-1.70,length-.26,.095,3.03,woodEdge);
  // Brightest wood and brick still sit in shade behind the window glass.
  box(wood,center,.12,-3.24,length-.32,2.64,.11,woodEdge);
  for (let i=0;i<=4;i++) {
    const width=i===0 || i===4 ? .55 : .65;
    const u=i===0 ? width/2 : i===4 ? length-width/2 : span*i;
    box(masonry,u,-.58,.055,width,3.66,.48,brick);
    box(masonry,u,-.32,.08,width+.045,.63,.49,mottledFoot);
    box(metal,u,3.04,.105,width+.1,.10,.62,bronze);
  }
  for (let bay=0; bay<4; bay++) {
    const first=bay*span+(bay===0 ? .55 : .325), last=(bay+1)*span-(bay===3 ? .55 : .325);
    const width=last-first, mid=(first+last)/2;
    box(wood,mid,.11,-3.15,width-.10,1.11,.12,walnut);
    // Slim stiles and inset panels catch the shaded wall wash at different depths.
    for (let j=0; j<3; j++) {
      const pu=first+(j+.5)*width/3;
      box(wood,pu,1.23,-3.15,width/3-.055,1.20,.08,
        color([0x93775f,0xa0856c,0x8a7059][(bay+j)%3]));
      box(wood,pu-width/6,1.22,-3.08,.038,1.28,.072,woodEdge);
    }
    // Horizontal timber wainscot rails, bookmatched rear panels and wood slat ceiling.
    for (const y of [.61,1.2,2.48]) box(wood,mid,y,-3.05,width-.16,.055,.12,walnut);
    for (let slat=0;slat<6;slat++)
      box(wood,mid,2.67,-.44-.43*slat,width,.12,.09,woodEdge);
    for (let j=0;j<3;j++) {
      const x0=first+j*width/3, x1=x0+width/3, x=(x0+x1)/2;
      face(glazing,x0,x1,.65,2.92,-.115,color(0xa9c1ba));
      box(metal,x0+.034,.64,-.017,.066,2.31,.14,frame);
      box(metal,x,2.39,-.015,x1-x0,.06,.115,frame);
      box(metal,x,.655,-.025,x1-x0,.06,.165,bronze);
      // Partially lowered wood blinds interrupt the long bays. Their actual slats
      // leave sightlines into the dining room at street height.
      const count=[9,6,3,4,8,5,3,6,9,7,4,6][bay*3+j];
      for (let k=0;k<count;k++) {
        const y=2.89-k*.071;
        wood.quad(toWorld(x0+.07,y,-.25),toWorld(x1-.04,y,-.25),
          toWorld(x1-.04,y+.035,-.30),toWorld(x0+.07,y+.035,-.30),walnut);
      }
    }
    box(metal,last-.026,.64,-.017,.056,2.31,.14,frame);
    // Red booths, timber tabletops and lamps are visible in the restaurant's dining-room photos.
    // Exact seating positions along this elevation are inferred from the bay spacing.
    box(solid,mid,.20,-2.77,width-.66,.43,.62,shadowRed);
    box(solid,mid,.56,-2.99,width-.66,.49,.18,upholstery);
    box(solid,mid,.61,-2.74,width-.65,.12,.55,upholstery);
    for (const f of [.28,.73]) {
      const u=first+f*width;
      box(wood,u,.86,-1.98,1.38,.095,.78,walnut);
      box(metal,u,.15,-1.99,.11,.71,.11,bronze);
      box(wood,u,.18,-1.24,.58,.43,.47,woodEdge);
      box(solid,u,.58,-1.23,.59,.10,.48,shadowRed);
      box(wood,u,.66,-1.01,.55,.32,.065,walnut);
      box(solid,u-.37,.963,-1.92,.27,.018,.16,linen);
      if ((f<.5 || bay===2) && bay!==1) {
        column(metal,u+.29,-2.03,.955,1.16,.031,.025,bronze);
        column(shades,u+.29,-2.03,1.14,1.42,.16,.112,color(0xffd5a1),16);
        lamps.push({u:u+.29,h:1.17,d:2.03,radius:1.14,vertical:.77,reach:1.13,power:1.02});
      }
    }
    // A ribbed brick rear pier and modest shaded wall sconces break up the back wall.
    box(masonry,first+.18,.13,-3.05,.42,2.61,.29,brick);
    if (bay!==1) {
      box(metal,mid,1.67,-3.04,.24,.41,.085,bronze);
      box(shades,mid,1.70,-2.98,.18,.31,.055,color(0xffd7a8));
      lamps.push({u:mid,h:1.82,d:3.03,radius:1.23,vertical:.95,reach:1.13,power:.80});
    }
  }
}
