import * as T from 'three';
import { painted } from './craft.js';

// Mullions in a mipmapped pane texture remain legible down the 110 m nave.
// The thin muntins would shimmer badly as thousands of sub-pixel bars.
export function glazing(root) {
  const glass=painted(512,512,(c,w,h)=>{
    c.fillStyle='#263630'; c.fillRect(0,0,w,h);
    for (let i=0;i<6;i++) for (let j=0;j<8;j++) {
      const x=i*w/6, y=j*h/8, tone=Math.sin(17*i+4*j);
      const g=c.createLinearGradient(x,y,x+60,y+60);
      g.addColorStop(0,'rgba(181,197,192,'+(.57+.042*tone)+')');
      g.addColorStop(.6,'rgba(255,242,210,'+(.51+.055*tone)+')');
      g.addColorStop(1,'rgba(245,241,222,.54)');
      c.clearRect(x+1,y+1,w/6-2,h/8-2);
      c.fillStyle=g; c.fillRect(x+1,y+1,w/6-2,h/8-2);
      c.fillStyle='#f6dfa444'; c.fillRect(x+2,y+1,w/6-3,2);
    }
  });
  glass.wrapS=glass.wrapT=T.RepeatWrapping;
  const mat=new T.MeshBasicMaterial({ map:glass, transparent:true, depthWrite:false, side:T.DoubleSide });
  mat.forceSinglePass=true;
  const vertices=[],uv=[],indices=[];
  function panel(a,b,c,d,u,v) {
    const i=vertices.length/3;
    vertices.push(...a,...b,...c,...d);
    uv.push(0,0,u,0,u,v,0,v);
    indices.push(i,i+1,i+2,i,i+2,i+3);
  }
  function finish() {
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
    g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    g.setIndex(indices);
    root.add(new T.Mesh(g,mat));
  }
  return {panel,finish};
}
