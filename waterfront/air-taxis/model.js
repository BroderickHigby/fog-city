import * as T from 'three';
import { lanes } from './routes.js';

const pearl=0xf8f6eb, navy=0x132c40, silver=0xa4b7bf, seal=0x122332, glass=0x174057;
const tau=2*Math.PI;

// Skin a run of cross sections. Paired rings share normals at the seams,
// while each panel can have its own paint and glazing.
function skin() {
  const positions=[],colors=[],normals=[];
  function strip(sections,steps,vertex,paint,flip=false) {
    const rings=sections.map(s=>Array.from({length:steps},(_,j)=>new T.Vector3(...vertex(s,j*tau/steps))));
    const normal=rings.map((row,i)=>row.map((v,j)=>{
      const along=new T.Vector3().subVectors(rings[Math.min(i+1,rings.length-1)][j],rings[Math.max(0,i-1)][j]);
      return new T.Vector3().subVectors(row[(j+1)%steps],row[(j+steps-1)%steps]).cross(along).normalize().multiplyScalar(flip?-1:1);
    }));
    const color=new T.Color();
    function push(i,j) {
      const p=rings[i][j], n=normal[i][j];
      positions.push(p.x,p.y,p.z);
      normals.push(n.x,n.y,n.z);
      colors.push(color.r,color.g,color.b);
    }
    for(let i=0;i<rings.length-1;i++) for(let j=0;j<steps;j++){
      color.set(paint(i,(j+.5)*tau/steps));
      const u=flip?(j+1)%steps:j, v=flip?j:(j+1)%steps;
      push(i,u);push(i,v);push(i+1,u);
      push(i,v);push(i+1,v);push(i+1,u);
    }
  }
  // Conformal panels use the same cabin curves as the underlying body.
  // The radius in the longitudinal direction rounds off the four corners.
  function panel(side,front,rear,lo,hi,radius,offset,tint) {
    const color=new T.Color(tint);
    function vertex(z,a){
      let k=1;
      while(cabin[k][0]<z) k++;
      const left=cabin[k-1],right=cabin[k],u=(z-left[0])/(right[0]-left[0]);
      const lerp=i=>left[i]+(right[i]-left[i])*u;
      const x=side*Math.cos(a), y=Math.sin(a);
      positions.push(x*(lerp(2)+offset),lerp(1)+y*(lerp(3)+offset),z);
      normals.push(x,y,0);
      colors.push(color.r,color.g,color.b);
    }
    const stations=[front,front+radius*.24,front+radius*.62,front+radius,rear-radius,rear-radius*.62,rear-radius*.24,rear];
    const edge=[1,.35,.08,0,0,.08,.35,1];
    const steps=Math.ceil((hi-lo)/.13);
    for(let i=0;i<stations.length-1;i++) {
      const add=(k,j)=>vertex(stations[k],(lo+hi)*.5+(j/steps-.5)*(hi-lo-2*edge[k]*radius));
      for(let j=0;j<steps;j++){
        const a=side>0?j:j+1,b=side>0?j+1:j;
        add(i,a);add(i,b);add(i+1,a);
        add(i,b);add(i+1,b);add(i+1,a);
      }
    }
  }
  function finish(){
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
    g.setAttribute('normal',new T.Float32BufferAttribute(normals,3));
    g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
    return g;
  }
  return {strip,panel,finish};
}

// Local nose is -Z. The cabin tapers into a high swept tail. Dimensions
// are metres, with a low belly and room for two rows behind the cockpit.
const cabin=[
  // z, centre height, half width, half height
  [-5.16,-.31,.02,.02],[-5.06,-.31,.36,.22],[-4.80,-.28,.61,.39],
  [-4.44,-.22,.79,.58],[-4.28,-.18,.84,.66],[-3.76,-.10,.97,.85],
  [-3.19,-.04,1.07,1.02],[-2.65,0,1.12,1.13],[-2.18,0,1.15,1.18],
  [-1.74,0,1.16,1.20],[-1.56,0,1.16,1.20],[-.73,0,1.16,1.20],
  [-.57,0,1.16,1.20],[.27,0,1.15,1.19],[.43,0,1.14,1.18],
  [1.25,.04,1.05,1.09],[1.47,.06,1,1.04],[2.12,.15,.84,.87],
  [2.92,.28,.58,.61],[3.7,.42,.36,.39],[4.45,.51,.19,.23],[5.09,.59,.015,.02],
];

// Wing sections: station, camber line, centre aft, half chord, thickness.
const wing=[
  [.48,.33,.13,1.93,.48],[1.25,.69,.14,1.45,.3],[1.9,.80,.16,1.01,.16],
  [3.3,.85,.54,.86,.127],[5.4,.98,1.16,.67,.097],[7.25,1.13,1.87,.43,.064],
  [7.66,1.24,2.12,.29,.046],[7.88,1.65,2.34,.17,.017],[7.9,1.68,2.39,.02,.004],
];
const tail=[
  [.12,.39,3.61,1.07,.22],[.52,.7,3.82,.91,.13],[1.94,2.14,4.77,.53,.08],
  [2.32,2.49,5.1,.42,.07],[2.38,2.53,5.16,.26,.02],[2.4,2.56,5.19,.025,.005],
];
// The segmented spinner and collar are coaxial with each motor pod.
const pod=[[-.38,.01],[-.24,.16],[-.09,.2],[0,.205],[.08,.25],[.22,.295],[.35,.3],[.47,.295],[1.34,.23],[2.12,.13],[2.46,.01]];
const motors=[[2.32,.88,-1.18],[4.92,1.03,-.35],[7.07,1.19,.68]];

function shell(accent,detail) {
  const {strip,panel,finish}=skin();
  const body=detail?cabin:cabin.filter((_,i)=>[0,2,4,6,8,10,15,18,21].includes(i));
  strip(body,detail?32:12,([z,y,w,h],a)=>[w*Math.cos(a),y+h*Math.sin(a),z],(i,a)=>{
    const z=body[i][0], height=Math.sin(a);
    if (height<-.81) return z < -3.2 || z>2 ? silver : navy;
    if (height<-.57) return z< -1.56 || z>1.47 ? navy : pearl;
    if (height<-.38) return accent;
    if (height<-.2) return navy;
    if (z>=-4.28 && z< -2.18 && height>-.19) {
      if (detail && Math.abs(Math.cos(a))<.11) return seal;
      return height>.42 ? 0x386780 : height<0 ? seal : glass;
    }
    if (!detail && z>=-2.18 && z<1.47 && height>-.19 && height<.46) return glass;
    return z>2.12 ? accent : pearl;
  });
  for(const side of [-1,1]){
    if(detail) {
      // Recessed boarding door, metallic sill, three curved passenger lights.
      panel(side,-1.87,-.56,-.70,.76,.15,.012,0x526575);
      panel(side,-1.85,-.58,-.68,.74,.13,.018,pearl);
      for(const [a,b] of [[-1.76,-.7],[-.41,.32],[.54,1.28]]) {
        panel(side,a,b,-.14,.55,.19,.025,seal);
        panel(side,a+.044,b-.044,-.10,.51,.15,.032,0x224e68);
      }
      panel(side,-.99,-.7,-.25,-.205,.022,.026,0x374654);
      panel(side,-1.66,-.73,-.61,-.54,.025,.026,accent);
    }
    for(const sections of [wing,tail]) {
      const span=detail?sections:sections.filter((_,i)=>i%2===0 || i===sections.length-1);
      strip(span,detail?12:6,([x,y,z,w,h],a)=>[side*x,y+h*Math.sin(a),z+w*Math.cos(a)],(i,a)=>{
        const x=span[i][0];
        if (sections===tail) return x>=1.94 && x<2.32 ? pearl : accent;
        if (Math.cos(a)<-.8) return navy;
        if (Math.cos(a)>.81) return silver;
        return x>=5.4 || Math.sin(a)>0 && x>=1.9 ? accent : pearl;
      },side>0);
    }
    for(const [x,y,z] of motors) {
      const rings=detail?pod:pod.filter((_,i)=>[0,4,6,10].includes(i));
      strip(rings,detail?12:6,([l,r],a)=>[side*x+r*Math.cos(a),y+r*Math.sin(a),z+l], i=>{
        const l=rings[i][0];
        return l<0 ? navy : l<.22 ? silver : l<.35 ? seal : l<.47 ? accent : pearl;
      });
    }
  }
  return finish();
}

function lamps() {
  const {strip,finish}=skin();
  const light=(x,y,z,r,color)=>strip([-.99,-.64,0,.64,.99],6,(t,a)=>{
    const radius=r*Math.sqrt(1-t*t);
    return [x+radius*Math.cos(a),y+radius*Math.sin(a),z+r*t];
  },()=>color);
  for(const side of [-1,1]){
    light(side*7.8,1.52,2.26,.124,side<0 ? 0xff3224 : 0x26ff93);
    light(side*1.6,.69,-.88,.104,0xffefd4);
  }
  light(0,.56,5.06,.09,0xffffff);
  return finish();
}

// A soft propeller exposure stays legible when a frame spans most of a
// revolution. All six translucent discs share one rotating texture.
function propellers() {
  const n=96, pixels=new Uint8Array(n*n*4),g=new T.BufferGeometry();
  const pos=[],uv=[];
  for(let y=0;y<n;y++) for(let x=0;x<n;x++) {
    const u=(x+.5)*2/n-1, v=(y+.5)*2/n-1, r=Math.hypot(u,v);
    const trace=.5+.5*Math.cos(5*Math.atan2(v,u)+r*r);
    const a=r<.18||r>1 ? 0 : (34+86*trace**4+(r>.93?54:0))*Math.min(1,(1-r)*36);
    const v1=trace>.88 || r>.965 ? 215 : 51;
    pixels.set([v1,v1+12,v1+19,a],4*(y*n+x));
  }
  const map=new T.DataTexture(pixels,n,n);
  map.magFilter=map.minFilter=T.LinearFilter;
  map.colorSpace=T.SRGBColorSpace;map.needsUpdate=true;map.center.set(.5,.5);
  for(const sign of [-1,1]) for(const [x,y,z] of motors) {
    for(const [u,v] of [[0,0],[0,1],[1,0],[0,1],[1,1],[1,0]]){
      pos.push(x*sign+(u-.5)*2.21,y+(v-.5)*2.21,z-.07);uv.push(u,v);
    }
  }
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  return [g,new T.MeshBasicMaterial({map,transparent:true,depthWrite:false,side:T.DoubleSide})];
}

export function buildFleet(low) {
  const root=new T.Group(), batches=[];
  root.name='Electric air taxis';
  const capacity=lanes.reduce((n,l)=>n+l.count,0);
  function batch(geometry,material){
    const mesh=new T.InstancedMesh(geometry,material,capacity);
    mesh.count=0;
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    mesh.frustumCulled=false;
    batches.push(mesh);root.add(mesh);
    return mesh;
  }
  const paint=new T.MeshStandardMaterial({vertexColors:true,roughness:.32,metalness:.19});
  const bodies=detail=>[0x167c82,0xe26730].map(accent=>batch(shell(accent,detail),paint));
  const far=bodies(false),near=low ? far : bodies(true);
  const lights=batch(lamps(),new T.MeshBasicMaterial({vertexColors:true,toneMapped:false}));
  const props=low ? null : batch(...propellers());
  return {
    root,
    begin(seconds){
      for(const m of batches)m.count=0;
      if(props)props.material.map.rotation=seconds*6.8;
    },
    draw(pose,d2,id){
      const close=d2<440**2;
      const body=(close ? near : far)[id%2];
      pose.updateMatrix();
      body.setMatrixAt(body.count++,pose.matrix);
      if(d2<740**2)lights.setMatrixAt(lights.count++,pose.matrix);
      if(close && props)props.setMatrixAt(props.count++,pose.matrix);
    },
    end(){
      for(const m of batches) {
        m.visible=m.count>0;
        if(m.visible)m.instanceMatrix.needsUpdate=true;
      }
    },
  };
}
