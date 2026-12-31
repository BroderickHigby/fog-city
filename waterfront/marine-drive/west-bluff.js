import * as T from 'three';
import {Builder,rgb,triangulate} from '../marina-landmarks/geometry.js';
import {ageConcrete,YARD_ASPHALT} from './aged-concrete.mjs';
import {warmingHut} from './warming-hut.js';
import {createRiprap} from '../golden-gate-set/riprap.js';
import {shopVisitor} from './shop-visitor.js';
import {runSteps} from '../air-perf/steps.mjs';
import {insideWharf,wharf,eastShore,storeShore,driveShore,hutPoint,hutLocal,hutLength,hutWidth} from './west-bluff-site.mjs';

const salt=rgb('#aaa79a'),concrete=rgb('#a5a093'),pavement=rgb('#97948a'),joint=rgb('#5f5e57');
const timber=rgb('#756e5c'),endGrain=rgb('#968a70'),pile=rgb('#4d4c42'),steel=rgb('#a4a9a7'),caps=rgb('#c1c7c4');
const seaRock=['#77766c','#62655e','#89867c','#515954','#74786b'].map(rgb);

// Reuse a cell for exact triangle support and the small colliders around the observer.
function grid() {
  const cells=new Map(),key=(x,z)=>Math.floor(x/8)*4096+Math.floor(z/8);
  function put(x,z,value){const k=key(x,z);if(!cells.has(k))cells.set(k,[]);cells.get(k).push(value);}
  return {put,get:(x,z)=>cells.get(key(x,z))??[]};
}

function subdivide(line,spacing) {
  const out=[];
  for(let i=1;i<line.length;i++){
    const [ax,az]=line[i-1],[bx,bz]=line[i];const n=Math.ceil(Math.hypot(bx-ax,bz-az)/spacing);
    for(let j=0;j<n;j++)out.push([ax+(bx-ax)*j/n,az+(bz-az)*j/n]);
  }
  out.push(line.at(-1));return out;
}

export const createWestBluff=(...given)=>runSteps(westBluffSteps(...given));
/** The same in steps (air-perf/steps.mjs): only the start at the Golden Gate Bridge stands near it; the others build it on the drive there. */
export function* westBluffSteps(scene,ground) {
  const built=new Builder(),piers=new Builder(),rocks=new Builder(),riprap=createRiprap(),floors=grid(),obstacles=grid();
  const group=new T.Group();group.name='West Bluff · Warming Hut, Torpedo Wharf and Fort Point shore';
  const deckY=ground(-6781.2,-1440)+.04;
  // Keep the neck flush with the existing apron. The platform remains level offshore.
  const wharfFloor=(x,z)=>deckY-.0025*Math.max(0,Math.min(105,(x+6777)*.475-(z+1445)*.88));
  const shopHeight=ground(-6771,-1426);
  const storeGrade=(x,z)=>Math.min(shopHeight+.08,Math.max(deckY,shopHeight+(z+1426)*.017));
  const fortGrade=(x,z)=>Math.min(5.27,Math.max(4.63,5.12+(z+1650)*.003));
  const putObstacle=(x,z,r)=>obstacles.put(x,z,{x,z,r});
  function barrier(line){
    for(const [x,z] of subdivide(line,.42))putObstacle(x,z,.22);
  }
  function supportTri(a,b,c,color=pavement) {
    built.triFacing(a,b,c,color,[0,1,0]);
    const [ax,ay,az]=a,bx=b[0]-ax,bz=b[2]-az,cx=c[0]-ax,cz=c[2]-az;
    const determinant=bx*cz-bz*cx;
    if(Math.abs(determinant)<.0001)return;
    const contains=(x,z)=>{
      const u=((x-ax)*cz-(z-az)*cx)/determinant,v=(bx*(z-az)-bz*(x-ax))/determinant;
      if(u>=-.00001&&v>=-.00001&&u+v<=1.00001)return ay+u*(b[1]-ay)+v*(c[1]-ay);
    };
    const xs=[ax,b[0],c[0]],zs=[az,b[2],c[2]];
    for(let i=Math.floor(Math.min(...xs)/8);i<=Math.floor(Math.max(...xs)/8);i++)
      for(let j=Math.floor(Math.min(...zs)/8);j<=Math.floor(Math.max(...zs)/8);j++)floors.put(i*8,j*8,contains);
  }

  function* promenade(line,kind){
    const rail=kind==='aluminum',points=subdivide(line,rail?2.45:2.7);
    const cross=points.map(([x,z],i)=>{
      const p=points[Math.max(0,i-1)],q=points[Math.min(i+1,points.length-1)];
      const length=Math.hypot(q[0]-p[0],q[1]-p[1]),nx=(q[1]-p[1])/length,nz=(p[0]-q[0])/length;
      const width=rail?2.05:4.0,inner=[x+nx*width,z+nz*width];
      const localFloor=(x,z)=>Math.max(ground(x,z)+(x<-7269?.17:.055),kind==='concrete'?storeGrade(x,z):x<-7269?fortGrade(x,z)+.03:-100);
      const yIn=localFloor(...inner),raw=Math.max(localFloor(x,z),Math.min(6.1,yIn+.015));
      const distance=Math.min(Math.hypot(x-wharf[0][0],z-wharf[0][1]),Math.hypot(x-wharf.at(-1)[0],z-wharf.at(-1)[1]));
      const t=Math.min(1,distance/8),y=raw*t+wharfFloor(x,z)*(1-t);
      return {x,z,y,nx,nz,inner:[inner[0],yIn,inner[1]],outer:[x,y,z]};
    });
    yield;
    for(let i=0;i<cross.length;i++) {
      if(i%24===23)yield;
      const p=cross[i];
      if(rail) {
        built.box(p.x,p.y,p.z,.17,.15,.045,0,steel);
        built.rod(p.outer,[p.x,p.y+.915,p.z],.026,steel,7);
      }
      if(!i)continue;
      const a=cross[i-1], b=p;
      supportTri(a.inner,a.outer,b.outer);supportTri(b.outer,b.inner,a.inner);
      // The saw cut between two slabs.
      built.beam(b.x,b.y+.003,b.z,b.inner[0],b.inner[1]+.003,b.inner[2],.028,.004,joint);
      built.quadFacing(a.outer,b.outer,[b.x,-1,b.z],[a.x,-1,a.z],salt,[-a.nx,0,-a.nz]);
      built.beam(a.x,a.y-.035,a.z,b.x,b.y-.035,b.z,rail?.35:.47,rail?.12:.38,concrete);
      if(rail){
        for(const y of [.455,.915])built.rod([a.x,a.y+y,a.z],[b.x,b.y+y,b.z],y>.5?.026:.02,caps,8);
      }
      // Rock armour sits below the public path, on its seaward side.
      const shoulder=p=>[p.x-p.nx*.7,p.y-.66,p.z-p.nz*.7];
      const toe=p=>[p.x-p.nx*4.5,-.6,p.z-p.nz*4.5];
      rocks.quadFacing(shoulder(a),shoulder(b),toe(b),toe(a),seaRock[(i>>2)%seaRock.length],[0,1,0]);
      const dist=1.0+.5*Math.sin(i*4.23);
      const x=(a.x+b.x)*.5-a.nx*dist,z=(a.z+b.z)*.5-a.nz*dist;
      // Granite armour stone in mixed sizes down the slope, and the surf at its foot (golden-gate-set).
      const tx=b.x-a.x,tz=b.z-a.z,seed=i*1.618+(kind==='aluminum'?.3:0);
      riprap.add(x,Math.max(-.2,(a.y+b.y)*.5-1.45),z,.95+.3*Math.sin(i*2.1),seed);
      riprap.add(x-a.nx*1.7+tx*.3,.25+.2*Math.sin(i),z-a.nz*1.7+tz*.3,.9+.3*Math.sin(i*3.23),seed+.11);
      riprap.add(x-a.nx*3.2-tx*.25,-.15+.15*Math.sin(i*1.7),z-a.nz*3.2-tz*.25,.75+.3*Math.sin(i*5.1),seed+.23);
      if(i%2)riprap.add(x-a.nx*.6+tx*.45,(a.y+b.y)*.5-.95,z-a.nz*.6+tz*.45,.55+.15*Math.sin(i*7.3),seed+.37);
      riprap.shore((a.x+b.x)*.5-a.nx*3.9,(a.z+b.z)*.5-a.nz*3.9,-a.nx,-a.nz);
    }
    barrier(line);
  }

  // Fill the two real paved aprons between their inland pavement and the hard
  // seawall. The coarse DEM otherwise draws a wedge of grass down to the water.
  function* hardscape(outline,grade,color,clearance=.06){
    const top=([x,z])=>[x,Math.max(ground(x,z)+clearance,grade(x,z)),z];
    function fill(a,b,c){
      const d=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1]);
      const ab=d(a,b),bc=d(b,c),ca=d(c,a),max=Math.max(ab,bc,ca);
      if(max<=2.4){supportTri(top(a),top(b),top(c),color);return;}
      const mid=(p,q)=>[(p[0]+q[0])/2,(p[1]+q[1])/2];
      if(ab===max){const m=mid(a,b);fill(a,m,c);fill(m,b,c);}
      else if(bc===max){const m=mid(b,c);fill(a,b,m);fill(a,m,c);}
      else{const m=mid(c,a);fill(a,b,m);fill(m,b,c);}
    }
    for(const triangle of triangulate(outline)){fill(...triangle);yield;}
  }
  const storeApron=[...eastShore,...storeShore,[-6857,-1463],[-6850,-1449],[-6830,-1442],[-6818,-1435],[-6806,-1421],[-6794,-1400],[-6772,-1406],[-6763,-1412],[-6723,-1378]];
  yield* hardscape(storeApron,storeGrade,rgb('#a29d90'));
  // Saw cuts across the concrete slabs of the shop's pedestrian frontage.
  for(let u=-1.9;u>=-14;u-=3.1){
    const a=hutPoint(u,-3.85),b=hutPoint(u,5.5);
    const y=([x,z])=>Math.max(ground(x,z)+.086,storeGrade(x,z)+.012);
    built.beam(a[0],y(a),a[1],b[0],y(b),b[1],.025,.005,joint);
  }
  const lotOuter=driveShore.slice(driveShore.findIndex(p=>p[0]===-7268.4),driveShore.findIndex(p=>p[0]===-7294.5));
  yield* hardscape([...lotOuter,[-7308,-1695],[-7304,-1672],[-7320.4,-1657.3],[-7322.0,-1644.9],[-7319.6,-1635.8],[-7296.2,-1617.7],[-7283,-1614.3],[-7281.7,-1601.5]],fortGrade,rgb(YARD_ASPHALT),.145);
  // Parking bays occupy the long quay wall, with the open drive aisle inland.
  const stalls=subdivide(lotOuter.slice(1,5),2.8);
  for(let i=1;i<stalls.length;i++){
    const [ax,az]=stalls[i-1],[x,z]=stalls[i],span=Math.hypot(x-ax,z-az),nx=(z-az)/span,nz=(ax-x)/span;
    const line=(d)=>{const sx=x+nx*d,sz=z+nz*d;return [sx,Math.max(ground(sx,sz)+.17,fortGrade(sx,sz)+.055),sz];};
    built.beam(...line(2.25),...line(6.7),.09,.015,rgb('#dedbca'));
  }
  for(const [line,kind] of [[eastShore,'concrete'],[storeShore,'concrete'],[driveShore,'aluminum']]){yield* promenade(line,kind);yield;}
  // The 2025 aerial shows an asphalt/concrete surface and a timber perimeter
  // on piles. The platform is wider than the straight pier neck.
  piers.prism(wharf,(x,z)=>wharfFloor(x,z)-.49,wharfFloor,salt,{top:rgb('#afa99a'),bottom:true});
  const supports=subdivide(wharf,4.2);
  for(let i=0;i<supports.length;i++){
    const [x,z]=supports[i],y=wharfFloor(x,z);
    piers.cylinder(x,-1.1,z,.22,y+1.12,pile,8);
    piers.box(x,y,z,.19,.19,.57,0,timber);
    if(i){
      const [ax,az]=supports[i-1],ay=wharfFloor(ax,az);
      piers.beam(ax,ay+.39,az,x,y+.39,z,.18,.16,endGrain);
      piers.beam(ax,ay-.37,az,x,y-.37,z,.23,.25,timber);
    }
  }
  barrier(wharf);
  yield;
  // Regular transverse joint spacing gives depth and scale along the long neck.
  const start=[-6776.25,-1445.9],end=[-6727.3,-1537.2],lx=end[0]-start[0],lz=end[1]-start[1],l=Math.hypot(lx,lz);
  for(let s=4.1;s<l-3;s+=4.2){
    const x=start[0]+lx*s/l,z=start[1]+lz*s/l,dx=-lz/l*2.83,dz=lx/l*2.83;
    piers.beam(x-dx,wharfFloor(x-dx,z-dz)+.003,z-dz,x+dx,wharfFloor(x+dx,z+dz)+.003,z+dz,.016,.004,joint);
  }
  // A shallow apron blends into the real ground before a walker reaches the deck.
  const A=wharf[0],B=wharf.at(-1),ashore=([x,z])=>[x-2.1,ground(x-2.1,z+3.9)+.055,z+3.9];
  const onDeck=([x,z])=>[x,wharfFloor(x,z),z];
  supportTri(ashore(A),onDeck(A),onDeck(B));supportTri(onDeck(B),ashore(B),ashore(A));

  const material=ageConcrete(new T.MeshStandardMaterial({vertexColors:true,roughness:.85}));
  for(const [name,builder] of [['maritime seawall and rail',built],['Torpedo Wharf fishing deck',piers],['shoreline riprap',rocks]]){
    const m=new T.Mesh(builder.geometry(),material);m.name=name;m.receiveShadow=true;m.castShadow=name!=='shoreline riprap';group.add(m);
    yield;
  }
  const armour=riprap.build();group.add(armour.rocks,armour.foam);
  yield;
  const hut=warmingHut(ground);group.add(hut.group);scene.add(group);
  const shop=shopVisitor((x,z)=>deckAt(x,z)??ground(x,z),hut.setDoor);
  function deckAt(x,z){
    if(x< -7412||x> -6665||z< -1735||z> -1387)return undefined;
    if(insideWharf(x,z))return wharfFloor(x,z);
    if(x>=-6797&&x<=-6767&&z>=-1434&&z<=-1411){
      const [u,v]=hutLocal(x,z);
      if(u>=.24&&u<=hutLength&&Math.abs(v)<=hutWidth/2)return hut.floor;
      if(u>=-1.32&&u<.24&&Math.abs(v)<=1.55){
        const t=(u+1.32)/1.56,toe=ground(...hutPoint(-1.32,v))+.085;
        return toe+(hut.floor-toe)*t;
      }
    }
    let highest=-Infinity;
    for(const triangle of floors.get(x,z)){
      const y=triangle(x,z);if(y!==undefined)highest=Math.max(highest,y);
    }
    return Number.isFinite(highest)?highest:undefined;
  }
  function nearby({x,z}){
    if(x< -7415||x> -6660||z< -1741||z> -1382)return [];
    const close=shop.nearby({x,z});
    for(let i=Math.floor((x-5)/8);i<=Math.floor((x+5)/8);i++)
      for(let j=Math.floor((z-5)/8);j<=Math.floor((z+5)/8);j++)
        for(const obstacle of obstacles.get(i*8,j*8))
          if(Math.abs(x-obstacle.x)<5&&Math.abs(z-obstacle.z)<5)close.push(obstacle);
    return close;
  }
  function update(camera){group.visible=camera.x < -5350 && camera.x> -8710 && camera.z < -110 && camera.z> -3250;}
  return {group,deckAt,nearby,update,tick:shop.step,shopInfo:shop.info};
}
