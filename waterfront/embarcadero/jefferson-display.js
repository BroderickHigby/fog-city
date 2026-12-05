import * as T from 'three';
import {agricultureKit} from './agriculture-materials.js';
import {display as s,displayXY,openBays} from './jefferson-display-site.mjs';

function solid(k,ground){
  const [a,b]=s.limits,[left,right]=s.door,head=s.head,mid=s.transom;
  const floor=(u,d)=>ground(...displayXY(u,d))+.012,base=floor((a+b)/2,0);
  const slab=Math.max(base+.035,...[a,(a+b)/2,b].map(u=>floor(u,4.4)+.032));
  // All glass rays enter an enclosed shop. The threshold follows the existing street.
  const footprint=[[a,0],[b,0],[b,1.2],[a,1.2]];
  k.face('stone',0x9e978c,footprint.map(([u,d])=>[u,d>0?slab:floor(u,d),d]));
  k.box('stone',0x9c9287,a,b,base-.14,slab,1.19,4.55);
  k.box('metal',0x34342c,a,b,head-.06,head+.12,0,4.55);
  k.box('paint',0xc39852,a,b,base-.28,head+.03,4.42,4.57);
  k.box('paint',0xe0ae3e,a,a+.07,base-.29,head,.015,4.47);
  k.box('paint',0xb0783b,b-.07,b,base-.29,head,.015,4.47);
  for(const u of s.piers){
    const l=Math.max(a,u-.14),r=Math.min(b,u+.14);
    k.box('stone',0xd8d0bf,l,r,2.60,head,0,.42);
    k.box('stone',0xb7ae9d,l,r,2.60,base+.28,-.011,.43);
  }
  // The shop has three full-height glazed bays and a pair of closed leaves in the middle.
  for(const [i,[l,r]]of openBays.entries()){
    const intervals=i===1?[[l,left,s.glassD],[left,(left+right)/2,s.doorD],[(left+right)/2,right,s.doorD],[right,r,s.glassD]]:
      Array.from({length:3},(_,j)=>[l+(r-l)*j/3,l+(r-l)*(j+1)/3,s.glassD]);
    for(const [x,z,d]of intervals){
      const leaf=d===s.doorD;
      k.panel('glass',0x8ca3a0,x+.027,z-.027,base+.10,mid-.045,d);
      k.panel('glass',0x8ca3a0,x+.027,z-.027,mid+.04,head-.045,s.glassD);
      k.box('metal',0x55615f,x,z,2.60,base+(leaf?.11:.13),d-.008,d+.045);
      k.box('metal',0x828782,x,x+.036,base-.06,head,d-.018,d+.055);
      k.box('metal',0x828782,z-.036,z,base-.06,head,d-.018,d+.055);
      k.box('metal',0x77807c,x,z,mid-.036,mid+.039,s.glassD-.023,s.doorD+.04);
      if(leaf){
        const pull=x===left?z-.115:x+.115;
        k.box('metal',0xc3c0ac,pull-.013,pull+.013,base+.77,base+1.21,d-.075,d-.04);
      }
    }
    for(const u of [l,r])k.box('metal',0x5b6660,u-.018,u+.018,base-.04,head,.012,s.glassD+.035);
  }
  // The photographed upper parking screen is continuous above this tenant's windows.
  k.box('metal',0x414c43,a,b,head-.045,head+.065,0,.30);
  k.panel('metal',0x29342e,a,b,head+.06,s.top,.33);
  k.box('metal',0x48564a,a,b,s.top-.097,s.top,0,.36);
  for(let i=0;i<82;i++){
    const u=a+(b-a)*(i+.5)/82,col=[0x606e62,0x58675d,0x56675b,0x697468][i%4];
    k.box('metal',col,u-.022,u+.022,head+.052,s.top-.088,0,.245);
  }
  // Angled retail shelves, clear aisles and warm end displays remain legible through the two front windows.
  const colors=[0xc6525d,0xdd9742,0xb5ba64,0x69a9ab,0xd68f9f,0xa58caa];
  for(const [i,[x,z]]of [[a+.35,left-.40],[right+.43,b-.30]].entries()){
    const d=i===0?1.36:1.82;
    k.box('paint',0xb18458,x,z,base-.10,base+.54,d,d+.55);
    for(let row=0;row<3;row++){
      const y=base+.53+row*.39,dep=d+row*.19;
      k.box('metal',0xc3a889,x,z,y-.035,y,dep-.028,dep+.47);
      const n=Math.floor((z-x)/.33);
      for(let j=0;j<n;j++){
        const at=x+.068+j*(z-x)/n,w=.18+.055*((j+row)%3);
        k.box('paint',colors[(j+2*row+2*i)%colors.length],at,at+w,y+.009,y+.19+.031*((j+row)%3),dep+.035,dep+.19);
      }
    }
  }
  // A real setback separates the sales counters from the raised back-wall display.
  for(const [x,z]of [[a+.35,a+2.65],[a+4.50,a+6.78],[b-3.08,b-.42]]){
    k.box('paint',0xb97941,x,z,slab+.30,head-.28,4.26,4.42);
    k.panel('warm',0xe9c594,x+.10,z-.11,slab+1.38,head-.46,4.24);
    for(let j=0;j<3;j++){
      const y=slab+1.45+.43*j;
      k.box('metal',0x997251,x+.10,z-.11,y-.035,y,3.99,4.29);
      for(let n=0;n<5;n++){
        const u=x+.15+n*(z-x-.28)/5;
        k.box('paint',colors[(n+j)%6],u,u+.16,y,y+.18,4.02,4.12);
      }
    }
  }
  for(const u of [a+1.6,a+5.85,b-1.85])k.box('warm',0xffecc6,u-.69,u+.68,head-.13,head-.09,1.44,1.66);
  // Raised pale shop lettering crosses the transom in the dated street view.
  // Use a public merchandise description in an original, unbranded outline.
  const glyphs=[
    [[.88,.87],[.69,1],[.25,1],[.06,.80],[.06,.20],[.25,0],[.70,0],[.88,.12]],
    [[0,0],[.38,1],[.58,1],[.96,0],null,[.19,.43],[.76,.43]],
    [[.05,0],[.05,1],[.88,0],[.88,1]],
    [[.05,0],[.05,1],[.58,1],[.86,.79],[.86,.21],[.59,0],[.05,0]],
    [[0,1],[.43,.50],[.88,1],null,[.43,.50],[.43,0]],
  ];
  for(const [i,glyph]of glyphs.entries()){
    let previous=null;
    for(const pt of glyph){
      if(pt&&previous){
        const start=[40.10+i*.77+previous[0]*.73,6.61+previous[1]*.52],end=[40.10+i*.77+pt[0]*.73,6.61+pt[1]*.52];
        const dx=end[0]-start[0],dy=end[1]-start[1],len=Math.hypot(dx,dy),ox=-dy/len*.035,oy=dx/len*.035;
        k.face('paint',0xf2e6d1,[[start[0]+ox,start[1]+oy,.12],[end[0]+ox,end[1]+oy,.12],[end[0]-ox,end[1]-oy,.12],[start[0]-ox,start[1]-oy,.12]]);
      }
      previous=pt;
    }
  }
}
function materials(){
  const make=(label,extra={})=>new T.MeshStandardMaterial({name:'Jefferson display '+label,
    vertexColors:true,side:T.DoubleSide,roughness:.75,...extra});
  const m={stone:make('cream piers and receiving floor'),metal:make('metal fins and aluminum glazing bars',{metalness:.21}),paint:make('merchandise and timber display'),glass:make('recessed glazing',{transparent:true,opacity:.23,metalness:.13,roughness:.18,depthWrite:false,forceSinglePass:true}),warm:make('illuminated retail shelves',{emissive:0xffc689}),far:make('distant display')};
  const textures=[];
  if(typeof document!=='undefined'&&document.createElementNS){
    const loader=new T.TextureLoader();
    // (each URL written out in full, so the build bundles the file: a URL built from parts is left as a
    // path that does not exist on the hosted site; garage-wood has a plain albedo, not an albedo-tint)
    const files={
      stone:[new URL('../marina-houses/textures/cast-stone_albedo.webp',import.meta.url),new URL('../marina-houses/textures/cast-stone_normal.webp',import.meta.url)],
      metal:[new URL('../marina-houses/textures/steel-painted_albedo.webp',import.meta.url),new URL('../marina-houses/textures/steel-painted_normal.webp',import.meta.url)],
      paint:[new URL('../marina-houses/textures/garage-wood_albedo.webp',import.meta.url),new URL('../marina-houses/textures/garage-wood_normal.webp',import.meta.url)],
    };
    for(const key of ['stone','metal','paint']){
      const maps=files[key].map(url=>loader.load(url.href));
      for(const t of maps){t.wrapS=t.wrapT=T.RepeatWrapping;t.anisotropy=4;textures.push(t);}
      maps[0].colorSpace=T.SRGBColorSpace;[m[key].map,m[key].normalMap]=maps;m[key].normalScale.setScalar(key==='paint'?.08:.16);
    }
  }
  return {m,textures};
}
function assemble(k,m){
  const group=new T.Group();
  for(const [id,b]of k.builders){
    const g=b.geometry(),p=g.attributes.position,n=g.attributes.normal,uv=[];
    if(['stone','metal','paint'].includes(id)){
      for(let i=0;i<p.count;i++){
        const flat=Math.abs(n.getY(i))>.7;
        uv.push((flat?p.getX(i):p.getX(i)*n.getZ(i)-p.getZ(i)*n.getX(i))*.75,(flat?p.getZ(i):p.getY(i))*.75);
      }
      g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    }
    const mesh=new T.Mesh(g,m[id]);mesh.name=m[id].name;mesh.receiveShadow=true;group.add(mesh);
  }
  return group;
}
export function createJeffersonDisplay(rawGrade){
  const ground=(x,z)=>{const h=rawGrade?.(x,z);return Number.isFinite(h)?h:3.5;};
  const near=agricultureKit(),far=agricultureKit(),{m,textures}=materials(),[a,b]=s.limits;
  solid(near,ground);
  far.panel('far',0x4a554d,a,b,s.head,s.top,0);
  far.panel('far',0x8e8071,a,b,2.6,s.head,s.glassD);
  for(const u of s.piers)far.panel('far',0xc6bdac,Math.max(a,u-.14),Math.min(b,u+.14),2.6,s.head,0);
  const lod=new T.LOD(),distant=assemble(far,m);distant.visible=false;lod.name='Jefferson candy display';
  lod.addLevel(assemble(near,m),0);lod.addLevel(distant,145,.06);
  lod.position.set(s.north[0],0,s.north[1]);lod.rotation.y=-Math.atan2(s.axis[1],s.axis[0]);lod.scale.z=-1;
  lod.userData.setNight=v=>{m.warm.emissiveIntensity=.03+3.5*v;m.glass.opacity=.23-.08*v;
    m.paint.emissive.setHex(0x5a3424);m.paint.emissiveIntensity=.015+.28*v;};
  lod.userData.dispose=()=>{lod.traverse(o=>o.geometry?.dispose());Object.values(m).forEach(q=>q.dispose());textures.forEach(t=>t.dispose());};
  lod.userData.setNight(0);return lod;
}
