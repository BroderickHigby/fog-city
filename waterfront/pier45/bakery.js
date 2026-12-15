// EHDD's two-storey flagship at 160 Jefferson. Local X follows the surveyed
// street wall from the west terrace to the flour silo at the eastern gable.
import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import {Builder,rgb} from '../marina-landmarks/geometry.js';
import {addNorthEntrance} from './bakery-rear.js';

const id='201006.0001962';
export function addWharfBakery(scene,world) {
  const source=world.tiles.flatMap(t=>t.buildings).find(b=>b.id===id);
  if(!source)return {replacedBuildings:[]};
  const group=new T.Group();group.name='Boudin Bakery at the Wharf';
  group.position.set(-1899.53,source.baseY,-1430.09);group.rotation.y=.1648;scene.add(group);
  const b=new Builder(),vertices=[],uv=[],concrete=rgb('#beb9aa'),roof=rgb('#666c6c'),iron=rgb('#384347'), red=rgb('#a04143');
  const point=(x,h,z)=>[x,h,z];
  const bar=(a,c,r,color)=>b.rod(a,c,r,color,6);
  function panel(corners,cell) {
    // Atlas cells contain opaque neutral materials. Each pane has its own UV range.
    const u=(cell%4)*.25,v=cell<4?.5:0;
    const coords=[[u+.002,v+.006],[u+.248,v+.006],[u+.248,v+.494],[u+.002,v+.494]];
    for(const i of [0,1,2,0,2,3]){vertices.push(...corners[i]);uv.push(...coords[i]);}
  }
  const long=(a,c,lo,hi,z,cell)=>panel([[a,lo,z],[c,lo,z],[c,hi,z],[a,hi,z]],cell);
  const end=(x,a,c,lo,h1,h2,cell)=>panel([[x,lo,a],[x,lo,c],[x,h2,c],[x,h1,a]],cell);
  const width=70.34,depth=19.54,eave=9.00,ridge=12.93;
  const top=z=>eave+(ridge-eave)*(1-Math.abs(2*z/depth+1));
  const section=[[-depth,0],[0,0],[0,eave],[-depth/2,ridge],[-depth,eave]];
  b.extrude(section,(z,h,k)=>point(k*width,h,z),concrete,{sideColor:i=>i===2||i===3?roof:concrete});
  for(const [front,side] of [[0,1],[-depth,-1]]){
    const z=front+side*.055;
    const bays=12,span=width/bays;
    for(let i=0;i<bays;i++){
      const a=i*span+.15;
      let c=(i+1)*span-.15;
      if(side===-1){
        if(a>=26.15 && a<41.14)continue;
        if(a<26.15)c=Math.min(c,26.15);
      }
      long(a,c,.23,8.75,z,0);
      for(const [lo,hi,cell] of [[.5,3.58,2],[5.48,8.56,1]]){
        long(a+.19,c-.19,lo,hi,z+side*.05,i%5===1||i%5===3?cell+4:cell);
        for(let j=0;j<=3;j++){
          const x=a+.18+(c-a-.36)*j/3;
          b.box(x,lo,z+side*.086,.09,.075,hi-lo,0,iron);
        }
        for(const h of [lo,lo+(hi-lo)*.57,hi])b.box((a+c)/2,h,z+side*.09,.1,c-a-.3,.073,0,iron);
      }
      if(side===1 && (i<6||i===8||i===9)){
        b.panel([a,4.44,.12],[c,4.44,.12],[c,3.96,1.34],[a,3.96,1.34],red);
        long(a,c,3.78,3.96,1.34,3);
        b.box((a+c)/2,3.76,1.37,.07,c-a,.2,0,red);
      }
    }
    b.box(width/2,eave-.17,z,.29,width+.72,.33,0,iron);
  }
  for(const [x,side] of [[0,-1],[width,1]]){
    const f=x+.043*side;
    for(let i=0;i<8;i++){
      const a=-depth+i*depth/8,c=a+depth/8;
      end(f,a,c,0,top(a)-.15,top(c)-.15,0);
      const glassEnd=side<0 || i===1||i===3||i===4||i===6;
      if(glassEnd){
        const z1=a+.075,z2=c-.075;
        end(f+side*.04,z1,z2,5.04,top(z1)-.8,top(z2)-.8,1);
        bar([f+side*.09,5.05,z1],[f+side*.09,top(z1)-.79,z1],.055,iron);
        bar([f+side*.09,7.15,z1],[f+side*.09,7.15,z2],.05,iron);
      }
      end(f+side*.04,a+.06,c-.06,.27,3.97,3.97,1);
    }
    for(const [a,c] of [[-depth,-depth/2],[-depth/2,0]])bar([f,top(a),a],[f,top(c),c],.12,iron);
  }
  // Seen from above, three roof enclosures flank the ridge and the rear sign.
  for(const [x,z,w,l,h] of [[15.4,-14,6.8,5.8,1.3],[18.5,-4.4,5.7,4,.9],[53,-15.4,12.8,3.6,.9]]){
    b.box(x,top(z)-.45,z,l,w,h+.45,0,roof);
    for(const i of [-1,1])b.cylinder(x+i*w*.21,top(z)+h,z,1,.19,iron,14);
  }
  // West entrance pergola.
  for(const z of [-19,-10,-1])b.cylinder(-6.1,0,z,.12,5.08,iron,8);
  for(let z=-19;z<=.1;z+=.76)bar([-6.18,5.04,z],[0,5.42,z],.075,iron);
  // Photographed cylindrical flour silo, with the painted badge facing the street junction.
  const sx=75.47,sz=-7.86,sr=1.97;const white=rgb('#e1dfd6');
  b.cylinder(sx,0,sz,sr,12.15,white,40);
  for(let i=0;i<36;i++){
    const a=i*Math.PI/18,c=(i+1)*Math.PI/18;
    const pt=(ang,h)=>[sx+Math.cos(ang)*sr,h,sz+Math.sin(ang)*sr];
    bar(pt(a,12.91),pt(c,12.91),.038,silverColour);
    if(i%4===0)bar(pt(a,12.15),pt(a,12.91),.035,silverColour);
  }
  // Use a curved strip so the logo foreshortens naturally towards the sides.
  for(let i=0;i<16;i++){
    const ang=1.04-i*2.08/16,next=ang-2.08/16;
    const p=(a,h)=>[sx+Math.cos(a)*(sr+.022),h,sz+Math.sin(a)*(sr+.022)];
    const c=[p(ang,4.21),p(next,4.21),p(next,11.2),p(ang,11.2)];
    const ua=.002+i*.246/16,ub=ua+.246/16,cs=[[ua,.006],[ub,.006],[ub,.494],[ua,.494]];
    for(const j of [0,1,2,0,2,3]){vertices.push(...c[j]);uv.push(...cs[j]);}
  }
  const makeMat=(url,options={})=>{
    const m=new T.MeshStandardMaterial({roughness:.79,side:T.DoubleSide,...options});
    if(typeof document!=='undefined')new T.TextureLoader().load(url,t=>{
      t.colorSpace=T.SRGBColorSpace;t.anisotropy=roleAnisotropy('facade',8);m.map=t;m.needsUpdate=true;
    });
    return m;
  };
  addNorthEntrance(group,b,makeMat);
  const walls=new T.Mesh(b.geometry(),new T.MeshStandardMaterial({vertexColors:true,roughness:.82}));walls.receiveShadow=walls.castShadow=true;group.add(walls);
  const geom=new T.BufferGeometry();geom.setAttribute('position',new T.Float32BufferAttribute(vertices,3));geom.setAttribute('uv',new T.Float32BufferAttribute(uv,2));geom.computeVertexNormals();
  const panels=new T.Mesh(geom,makeMat(new URL('./bakery-materials.webp',import.meta.url).href));panels.receiveShadow=true;group.add(panels);
  return {replacedBuildings:[source],group};
}
const silverColour=rgb('#a8aaaa');
