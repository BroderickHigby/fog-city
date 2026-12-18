import * as T from 'three';
import {Builder,rgb} from '../marina-landmarks/geometry.js';
import {frontage,shopPoint} from './shop-entrance.mjs';

const cream=rgb('#eae3d1'), oak=rgb('#8d694a'), dark=rgb('#3b322c'), brass=rgb('#ae9572');
const merchandise=['#a84a38','#455c71','#d9c794','#e2d3c0','#445548','#776b7d'].map(rgb);
function box(kit,x,y,z,w,h,d,color) {
  kit.box(x,y,z,d,w,h,0,color,{bottom:true});
}
function doorPanel(frames,panes,center,width,handleSide) {
  const h=frontage.doorHeight;
  for(const x of [center-width/2+.034,center+width/2-.034]) box(frames,x,0,0,.068,h,.074,cream);
  for(const [y,thickness] of [[0,.27],[.5,.07],[h-.40,.075],[h-.085,.085]]) box(frames,center,y,0,width,thickness,.078,cream);
  box(frames,center,.27,0,.034,h-.34,.055,cream);
  const left=center-width/2+.05,right=center+width/2-.05;
  panes.quad([left,.24,0],[right,.24,0],[right,h-.06,0],[left,h-.06,0],[1,1,1]);
  if(handleSide) {
    const x=center+handleSide*(width/2-.11);
    box(frames,x,.85,.042,.075,.25,.032,brass);
    frames.rod([x,.88,.095],[x,1.08,.095],.014,brass,8);
  }
}

function add(parent,kit,material,cast=true) {
  const mesh=new T.Mesh(kit.geometry(),material);
  mesh.receiveShadow=true;mesh.castShadow=cast;parent.add(mesh);
}

export function addGiftShopRoom(parent) {
  const {width:w,depth,leaf,centres,doorHeight:h}=frontage;
  const room=new T.Group(),[x,z]=shopPoint(0,0);
  room.name='Only in San Francisco · shop floor';
  room.position.set(x,frontage.floor,z);room.rotation.y=frontage.rotation;parent.add(room);
  const solids=new T.MeshStandardMaterial({vertexColors:true,roughness:.8});
  const glass=new T.MeshStandardMaterial({color:0x99b1b0,roughness:.2,metalness:.1,
    transparent:true,opacity:.17,side:T.DoubleSide,depthWrite:false});
  const structure=new Builder(),sidelights=new Builder();
  // Floor datum follows the measured pavement at the two thresholds.
  box(structure,w/2,-.045,-depth/2,w,.045,depth,oak);
  box(structure,w/2,2.79,-depth/2,w,.15,depth+.2,cream);
  box(structure,w/2,0,-depth-.48,w,2.8,.12,rgb('#71604e'));
  for(const s of [.20,w-.20]) box(structure,s,0,-depth/2,.12,2.8,depth+.9,oak);
  box(structure,w/2,h,0,w,2.83-h,.14,cream);
  let edge=0;
  const hinges=[];
  for(const [bank,c] of centres.entries()) {
    const start=c-2*leaf;
    box(structure,(edge+start)/2,0,0,start-edge,h,.15,oak);
    for(const side of [-1,1]) {
      doorPanel(structure,sidelights,c+side*1.5*leaf,leaf,0);
      const pivot=new T.Group();pivot.name='Hinged glazed door';pivot.position.x=c+side*leaf;room.add(pivot);
      const frame=new Builder(),pane=new Builder();
      doorPanel(frame,pane,-side*leaf/2,leaf,-side);
      add(pivot,frame,solids);add(pivot,pane,glass,false);
      hinges.push({bank,side,pivot});
    }
    edge=c+2*leaf;
  }
  box(structure,(edge+w)/2,0,0,w-edge,h,.15,oak);
  add(room,structure,solids);add(room,sidelights,glass,false);
  // Stock the room before it is visible through the glass. The floor and
  // hinges stay in place even when the camera leaves during a door swing.
  const [cx,cz]=shopPoint(w/2,0);
  let stock;
  return {
    setDoor(bank,angle) {
      for(const leaf of hinges) if(leaf.bank===bank) leaf.pivot.rotation.y=-leaf.side*angle;
    },
    update(eye) {
      const distanceSq=(eye.x-cx)**2+(eye.z-cz)**2;
      if(!stock && distanceSq<36**2) {
        stock=shopDisplays(solids);
        room.add(stock);
      } else if(stock && distanceSq>54**2) {
        stock.removeFromParent();
        for(const mesh of stock.children) {
          mesh.geometry.dispose();
          mesh.material.dispose();
        }
        stock=undefined;
      }
    },
  };
}

function shopDisplays(solids) {
  const stock=new T.Group(),lights=new Builder(),displays=new Builder(),{depth}=frontage;
  stock.name='Pier 39 souvenir displays';
  // Shallow souvenir shelving gives the glazed bays depth from both sidewalks.
  for(let bay=0;bay<7;bay++) {
    const x=.92+bay*1.55;
    if(bay===1 || bay===5) {
      displays.rod([x-.71,2.13,-depth],[x+.71,2.13,-depth],.019,brass,6);
      for(let garment=0;garment<3;garment++) {
        const cx=x+(garment-1)*.46,z=-depth+(garment%2)*.047,shade=merchandise[(bay+garment)%merchandise.length];
        displays.rod([cx,2.13,z],[cx,2.03,z],.012,brass,5);
        const shirt=[[-.11,2.03],[-.22,1.96],[-.29,1.78],[-.19,1.73],[-.15,1.81],[-.15,1.50],[.15,1.50],[.15,1.81],[.19,1.73],[.29,1.78],[.22,1.96],[.11,2.03],[0,1.96]];
        for(const tri of T.ShapeUtils.triangulateShape(shirt.map(([a,b])=>new T.Vector2(a,b)),[])) {
          displays.triFacing(...tri.map(i=>[cx+shirt[i][0],shirt[i][1],z]),shade,[0,0,1]);
        }
      }
    }
    for(let row=0;row<4;row++) {
      if((bay===1 || bay===5) && row>=2) continue;
      const y=.18+row*.47;
      box(displays,x,y,-depth-.12,1.41,.044,.52,dark);
      for(let item=0;item<6;item++) {
        const s=x-.54+item*.22, shade=merchandise[(bay*3+row*2+item)%merchandise.length];
        if(bay%3===1) {
          box(displays,s,y+.046,-depth-.015,.152,.215,.105,shade);
          box(displays,s,y+.10,-depth+.041,.108,.068,.012,cream);
        } else {
          const stack=2+(bay+row+item)%3;
          for(let k=0;k<stack;k++) box(displays,s,y+.047+k*.043,-depth-.018,.206,.037,.198,shade);
        }
      }
    }
    if(bay%2===0) box(lights,x,2.768,-2.15,.86,.025,.11,[1,1,1]);
  }
  // The four practical lights reach the shelves behind the glazing after dark.
  const shelfMaterial=solids.clone();
  shelfMaterial.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.20 * vec3(1.0,0.85,0.65);');
  };
  add(stock,displays,shelfMaterial);
  add(stock,lights,new T.MeshBasicMaterial({color:0xffe1ae}),false);
  return stock;
}
