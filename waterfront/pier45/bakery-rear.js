// Boudin north entrance, photographed by BrokenSphere on 11 October 2008.
// The entrance atlas and cropped letters are adaptations under CC BY-SA 4.0.
// https://commons.wikimedia.org/wiki/File:Boudin_Bakery,_Fisherman%27s_Wharf_rear.JPG
import * as T from 'three';
import {rgb} from '../marina-landmarks/geometry.js';

export function addNorthEntrance(group,b,makeMat) {
  const steel=rgb('#435052'),trim=rgb('#6d7673'),concrete=rgb('#b8b5a8'),shadow=rgb('#374446'),silver=rgb('#a8aca3'),red=rgb('#8c383b');
  const vertices=[],uv=[];
  function quad(points,box){
    const [x,y,w,h]=box, l=(x+.65)/1024,r=(x+w-.65)/1024,top=1-(y+.65)/1024,bot=1-(y+h-.65)/1024;
    const tex=[[l,bot],[r,bot],[r,top],[l,top]];
    for(const i of [0,1,2,0,2,3]){vertices.push(...points[i]);uv.push(...tex[i]);}
  }
  // Because the viewer is north of the facade, screen-right follows decreasing
  // local X. Match the physical panes to their exact quadrilaterals in the photo.
  function frontage(a,c,lo,hi,z,box){
    quad([[c,lo,z],[a,lo,z],[a,hi,z],[c,hi,z]],box);
  }
  function beam(a,c,w,h,color){b.beam(...a,...c,w,h,color);}
  function rod(a,c,r,color=steel){b.rod(a,c,r,color,6);}
  const at=(x,lo,z,dx,dy,dz,col)=>b.box(x,lo,z,dz,dx,dy,0,col);
  const z=-19.70,left=27.12,right=39.90,mid=(left+right)/2;
  // Two deep concrete portal piers and a continuous lintel replace the
  // repeating office windows. The upper doors open onto the balcony.
  at(26.72,.04,-19.69,1.15,8.95,.32,concrete);
  at(40.57,.04,-19.69,1.35,8.95,.32,concrete);
  at(mid,3.84,-19.69,right-left,.28,.34,trim);
  at(mid,7.92,-19.73,right-left,.90,.40,concrete);
  frontage(left,right,.08,3.82,z-.12,[0,387,1024,390]);
  frontage(left+.12,right-.09,4.76,7.91,z-.13,[0,127,1024,250]);
  for(const x of [left,left+3.44,left+8.91,right])
    at(x,.06,-19.86,.064,3.79,.085,steel);
  for(const x of [left+.1,left+2.24,left+10.44,right-.10])
    at(x,4.77,-19.85,.075,3.16,.087,steel);
  for(const x of [left,right])at(x,.04,-19.77,.090,8.02,.15,trim);
  for(const x of [26.49,40.60]){
    b.cylinder(x,2.05,-19.98,.13,.16,trim,12);
    frontage(x-.19,x+.19,1.89,2.48,-20.14,[0,957,84,63]);
  }

  // Welded projecting balcony with a chamfered apron, three continuous rails,
  // two side returns, and a slim red enamel sign held inside the rail.
  const a=26.98,c=40.03,edge=-21.76;
  const shape=[[-19.65,3.94],[-21.38,3.94],[edge,4.19],[edge,4.92],[-19.65,4.92]];
  b.extrude(shape,(zz,y,k)=>[a+k*(c-a),y,zz],steel);
  frontage(a+.02,c-.02,4.21,4.89,edge-.018,[0,787,1024,88]);
  at((a+c)/2,4.13,edge+.03,c-a,.075,.14,shadow);
  for(const h of [4.97,5.90,6.13]){
    rod([a,h,edge],[c,h,edge],h>6?.048:.030);
    for(const x of [a,c])rod([x,h,edge],[x,h,-19.74],.033);
  }
  for(let i=0;i<=25;i++){
    const x=a+(c-a)*i/25;
    rod([x,4.91,edge],[x,6.13,edge],i%5===0?.042:.020);
  }
  for(const x of [a,c])for(const z of [-21.2,-20.59,-19.91])rod([x,4.92,z],[x,6.12,z],.024);
  at((a+c)/2,4.99,edge-.042,c-a-.13,.58,.081,red);
  frontage(a+.08,c-.08,5.01,5.55,edge-.090,[0,0,1024,115]);
  for(const h of [4.98,5.58])at((a+c)/2,h,edge-.066,c-a-.12,.037,.052,trim);

  // Shallow street-facing steel canopy; the darker underside is visible above
  // the balcony in the reference. The aisle remains clear below the cantilever.
  const lo=26.26,hi=41.12,front=-21.96,back=-19.54;
  b.extrude([[back,8.48],[front,8.16],[front,8.34],[back,8.65]],(zz,y,k)=>[lo+k*(hi-lo),y,zz],trim);
  quad([[hi,8.151,front],[lo,8.151,front],[lo,8.472,back],[hi,8.472,back]],[0,885,1024,65]);
  at((lo+hi)/2,8.18,front-.015,hi-lo+.14,.135,.14,silver);
  for(const x of [lo+.43,hi-.43]){
    beam([x,7.67,back-.07],[x,8.18,front+.28],.10,.09,steel);
    beam([x,8.47,back],[x,8.19,front],.08,.075,steel);
  }

  // Continuous north clerestory & individual mounting feet behind the sign.
  // The thin top cap follows the raised strip visible in the 2025 aerial.
  at(44.5,11.54,-12.13,36.6,1.24,.19,steel);
  for(let i=0;i<40;i++)at(26.4+i*.92,11.65,-12.24,.049,.92,.037,trim);
  at(44.5,12.65,-11.81,36.91,.14,.94,trim);
  for(const x of [27.8,30.7,33.4,36.15,39.08]){
    const base=10.76;
    at(x,base,-15.17,.42,.105,.63,trim);
    beam([x,base+.1,-15.11],[x,12.94,-14.98],.13,.14,steel);
    beam([x,base,-14.00],[x,11.66,-15.02],.085,.095,steel);
  }
  for(const h of [11.78,12.95])at(33.53,h,-15.07,12.72,.106,.135,steel);
  // The reference already includes north-side daylight shading. Restore its
  // exposure in linear space before the renderer applies the scene lighting.
  const letterPaint=makeMat(new URL('./bakery-letters.png',import.meta.url).href,{
    transparent:true,depthWrite:false,color:new T.Color(2.55,2.5,2.45)
  });
  const letters=new T.Mesh(new T.PlaneGeometry(13.06,2.74),letterPaint);
  letters.name='Bakery rooftop letters';letters.position.set(33.52,12.25,-15.24);letters.rotation.y=Math.PI;group.add(letters);

  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(vertices,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.computeVertexNormals();
  const glazing=makeMat(new URL('./bakery-rear.webp',import.meta.url).href,{color:new T.Color(3.10,3.04,2.98)});
  const faces=new T.Mesh(g,glazing);faces.name='North entrance, balcony and restaurant fascia';faces.receiveShadow=true;group.add(faces);
}
