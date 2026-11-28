import * as T from 'three';

// A ring of spray, a rising column and a billowing cap, entirely local to the splash.
export function createWaterCrashView(scene) {
  const root=new T.Group(), sphere=new T.IcosahedronGeometry(1,2);
  root.visible=false; root.name='Water impact'; scene.add(root);
  function cloud(color) {
    const mat=new T.MeshBasicMaterial({color,transparent:true,depthWrite:false});
    const mesh=new T.Mesh(sphere,mat);root.add(mesh);return mesh;
  }
  const core=cloud(0xffdf73), stem=cloud(0xf57819);
  const lobes=Array.from({length:10},(_,i)=>cloud(i%2?0xff9b28:0xfd5916));
  const ring=new T.Mesh(new T.TorusGeometry(1,.029,8,64),new T.MeshBasicMaterial({color:0xbbeaff,transparent:true,depthWrite:false}));
  ring.rotation.x=Math.PI/2;root.add(ring);
  const hot=new T.Color(),smoke=new T.Color(0x594a48);
  return function draw({event,age}) {
    root.visible=Boolean(event) && age<1.98;
    if(!root.visible)return;
    root.position.set(event.hit.x,event.hit.y+.16,event.hit.z);
    const t=age, swell=1-Math.exp(-5*t),fade=Math.min(1,Math.max(0,(1.98-t)/.9));
    ring.scale.setScalar(1+8.2*t);ring.material.opacity=Math.max(0,.88-t*.60);
    core.position.y=1+1.2*t;core.scale.setScalar(.65+2.4*swell);core.material.opacity=Math.max(0,1-t/.85);
    stem.position.y=1.3+1.5*t;stem.scale.set(.75+swell,1.1+1.85*t,.75+swell);stem.material.opacity=.88*fade;
    lobes.forEach((mesh,i)=>{
      const a=i*2.39996,r=(i<7?2.35:1.05)*swell;
      mesh.position.set(Math.sin(a)*r,1.4+4.1*t+(i>=7?.65:0)+.3*Math.sin(i*2.1),Math.cos(a)*r);
      mesh.scale.set(1.55*swell+.3,1.18*swell+.28,1.55*swell+.3);
      mesh.material.color.copy(hot.setHex(i%2?0xffaa3e:0xff5d13)).lerp(smoke,Math.min(1,t*.87));
      mesh.material.opacity=.95*fade;
    });
  };
}
