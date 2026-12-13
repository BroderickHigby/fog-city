import * as T from 'three';
import { painted } from './craft.js';

// A row of recessed, round-headed sashes. The six panes of the atlas vary
// curtains and light independently so a whole floor doesn't light up at once.
function sashes() {
  return painted(1536,512,c=>{
    for(let i=0;i<6;i++) {
      c.save();
      c.translate(i*256,0);
      const rect=(color,x,y,w,h)=>{c.fillStyle=color;c.fillRect(x,y,w,h);};
      rect('#eadfc7',0,0,256,512);
      for(let j=12;j<512;j+=15) {
        rect('#c8baa4',0,j,256,2);rect('#fff8e3',0,j+2,256,2);
      }
      function arch(r,color) {
        c.fillStyle=color;c.beginPath();c.arc(128,155,r,Math.PI,2*Math.PI);
        c.lineTo(128+r,425);c.lineTo(128-r,425);c.closePath();c.fill();
      }
      arch(105,'#96826a');arch(101,'#fff8df');arch(87,'#9f8c75');arch(82,'#443b37');
      const glass=c.createLinearGradient(0,80,0,415);
      const warm=i===0||i===2||i===5;
      glass.addColorStop(0,warm?'#7e5543':'#5d7384');
      glass.addColorStop(.36,warm?'#ffcf84':'#779098');
      glass.addColorStop(1,warm?'#8b4833':'#172532');
      arch(74,glass);
      c.save();c.clip();
      rect('#0b152d53',50,155,17,280);
      for(let j=0;j<3;j++) rect('#fef2cd22',70+j*46,155,9,272);
      if (warm) {
        rect('#382e22',126,160,4,75+i*7);
        c.fillStyle='#fff1b3';c.beginPath();c.arc(128,235+i*7,15,0,2*Math.PI);c.fill();
      }
      for(const side of [-1,1]) {
        c.save();c.translate(128,0);c.scale(side,1);
        c.beginPath();c.moveTo(80,155);c.lineTo(24+i*6,155);
        c.quadraticCurveTo(14,220,63,325);c.lineTo(41,426);c.lineTo(84,426);
        c.fillStyle=warm?'#7e342d':'#bfafa385';c.fill();c.restore();
      }
      c.restore();
      c.strokeStyle='#e2cfaa';c.lineWidth=5;
      for(let j=1;j<6;j++) {
        c.beginPath();c.moveTo(128,155);c.lineTo(128+74*Math.cos(j*Math.PI/6),155-74*Math.sin(j*Math.PI/6));c.stroke();
      }
      for(const y of [151,285]) rect('#f9eac8',47,y,162,8);
      rect('#f3e3c7',125,155,6,270);
      rect('#988571',17,429,222,14);rect('#fff6e4',15,418,226,12);
      rect('#ac977d',27,463,202,33);rect('#f7eddb',30,465,196,28);
      rect('#cfbea4',40,471,176,18);
      c.restore();
    }
  });
}

// Accumulate every sash into a single local mesh, including the turned bays.
export function windowRows(root) {
  const positions=[],uv=[],indices=[];
  let seq=0;
  function row(x,y,z,angle,w,h,count) {
    const dx=Math.cos(angle)*w, dz=-Math.sin(angle)*w;
    for(let i=0;i<count;i++){
      const j=positions.length/3,a=i/count-.5,b=(i+1)/count-.5;
      const k=(seq+Math.floor((seq+1)/7))%6;
      seq++;
      positions.push(x+a*dx,y,z+a*dz, x+b*dx,y,z+b*dz, x+b*dx,y+h,z+b*dz, x+a*dx,y+h,z+a*dz);
      const l=(k+.01)/6,r=(k+.99)/6;
      uv.push(l,0,r,0,r,1,l,1);
      indices.push(j,j+1,j+2,j,j+2,j+3);
    }
  }
  function finish() {
    const geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));
    geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    geo.setIndex(indices);geo.computeVertexNormals();
    const map=sashes();
    const mesh=new T.Mesh(geo,new T.MeshStandardMaterial({map,roughness:.5,
      emissive:0xffc79c,emissiveMap:map,emissiveIntensity:.17}));
    mesh.receiveShadow=true;
    root.add(mesh);
  }
  return {row,finish};
}

// Inlaid street and ocean doors. The rails, handles and lintels cast real
// shadows, with the glass and gold leaf combined into one painted surface.
export function entryDoors(house,kit) {
  const map=painted(1536,768,(c,W,H)=>{
    c.fillStyle='#2e1913';c.fillRect(0,0,W,H);
    for(let j=0;j<6;j++) {
      c.save();c.translate(j*256,0);
      const panel=(x,y,w,h,glass)=>{
        const grad=c.createLinearGradient(x,y,x,y+h);
        grad.addColorStop(0,glass?'#3e4240':'#59301c');
        grad.addColorStop(.55,glass?'#817362':'#98532b');
        grad.addColorStop(1,glass?'#14232a':'#4d2316');
        c.fillStyle=grad;c.fillRect(x,y,w,h);
        for(const [width,tone] of [[14,'#160f0d'],[8,'#8a522f'],[2,'#e7bd72']]){
          c.strokeStyle=tone;c.lineWidth=width;c.strokeRect(x,y,w,h);
        }
      };
      panel(15,19,226,172,true);
      for(const x of [15,132])panel(x,222,109,302,true);
      panel(15,558,226,176,false);
      c.fillStyle='#e8ccb0';c.textAlign='center';c.font='42px Georgia, serif';
      c.fillText(j===2||j===3?'1896':'✦',128,121);
      c.restore();
    }
  });
  const panel=new T.PlaneGeometry(7.24,3.37);
  const paint=new T.MeshStandardMaterial({map,roughness:.32,emissive:0xffd5b6,emissiveMap:map,emissiveIntensity:.15});
  for(const s of [-1,1]){
    const face=new T.Mesh(panel,paint);
    face.position.set(s*14.04,1.685,0);face.rotation.y=s*Math.PI/2;
    house.add(face);
    for(let i=-3;i<=3;i++) kit.box(0x754126,s*14.06,1.68,1.208*i,.093,3.36,.085);
    for(const k of [-1,1]) {
      kit.rod(0xb99455,s*14.19,1.22,k*.133,.03,.45);
      for(const y of [1.03,1.41])kit.box(0x966739,s*14.11,y,k*.133,.18,.05,.05);
    }
  }
}
