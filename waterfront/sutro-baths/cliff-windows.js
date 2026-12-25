import * as T from 'three';
import { injectUniforms } from '../../src/render/materials.ts';
import { painted, workshop } from './craft.js';
import { casing, rooms } from './sash-paint.js';

// The room is behind the muntins, never lit by direct sunlight. Use the
// game's weather sky on the glass, preserving matte wood and exterior shade
// on the surround. Opaque throughout, including from the turned bays.
function windowFinish(low) {
  const material=new T.MeshStandardMaterial({
    map:casing(low),emissiveMap:rooms(low),emissive:0xffffff,roughness:.78,
  });
  material.customProgramCacheKey=()=> 'cliff-house-sash';
  material.onBeforeCompile=shader=>{
    injectUniforms(shader);
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 room; varying vec3 vRoom;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoom=room;');
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRoom; uniform float fcNight;')
      .replace('#include <metalnessmap_fragment>', `
        #include <metalnessmap_fragment>
        float pane=1.-diffuseColor.a;
        roughnessFactor=mix(roughnessFactor,.135,pane);
        metalnessFactor=.38*pane;
        diffuseColor.rgb+=pane*mix(vec3(.24,.33,.41),vec3(.075,.12,.17),fcNight);
        diffuseColor.a=1.;`)
      .replace('#include <emissivemap_fragment>', `
        vec3 up=mat3(viewMatrix)[1];
        vec3 eye=normalize(vViewPosition);
        float facing=max(dot(eye,normal),.0);
        vec2 slope=vec2(dot(eye,cross(up,normal)),dot(eye,up))/max(.48,facing);
        vec2 interior=clamp(vMapUv-slope*vec2(.094,.047),.025,.975);
        vec3 roomLight=texture2D(emissiveMap,vRoom.xy+.25*interior).rgb;
        // Sky glints in the upper lights. In daylight the rooms are
        // much dimmer than the reflected sky, then brighten with the city.
        float interiorLight=mix(.12,1.21,smoothstep(.08,.9,fcNight));
        totalEmissiveRadiance=roomLight*pane*vRoom.z*interiorLight*smoothstep(.0,.68,facing);`)
      .replace('#include <opaque_fragment>', `
        float upper=smoothstep(.26,.86,vMapUv.y);
        outgoingLight+=pane*(.92+3.5*upper)*reflectedLight.indirectSpecular;
        #include <opaque_fragment>`);
  };
  return material;
}

// All floors share one mesh. Sills project out from the cladding, with a
// flat profile for low detail. Coordinates on the sash run top to bottom.
export function windowRows(root,low=false) {
  const positions=[],uv=[],indices=[],interiors=[];
  let seq=0,last=-1;
  function row(x,y,z,angle,w,h,count) {
    const dx=Math.cos(angle),dz=-Math.sin(angle);
    for(let i=0;i<count;i++){
      // Hash stable window indices rather than repeating the same room every
      // few bays. Keep the brighter rooms mostly at street level.
      const id=Math.imul(++seq,0x9e3779b1);
      const seed=Math.imul(id^(id>>>16),0x85ebca6b)>>>0;
      const lit=((seed>>>16)&255)<(y<0 ? 61 : y<8 ? 159 : 130);
      let k=(seed&7)+(lit?0:8);
      if(k===last) k^=3;
      last=k;
      const exposure=(lit ? .58 : .13)+(seed>>>24)/255*(lit ? .61 : .11);
      function vertex(u,v,d) {
        const along=((i+u/256)/count-.5)*w;
        positions.push(x+dx*along-dz*d,y+(1-v/512)*h,z+dz*along+dx*d);
        uv.push(u/256,1-v/512);
        interiors.push((k%4)*.25,.75-Math.floor(k/4)*.25,exposure);
      }
      function quad(a,b,c,d) {
        const j=positions.length/3;
        vertex(...a);vertex(...b);vertex(...c);vertex(...d);
        indices.push(j,j+1,j+2,j,j+2,j+3);
      }
      function panel(l,r,top,bottom,d0=0,d1=d0){
        quad([l,bottom,d1],[r,bottom,d1],[r,top,d0],[l,top,d0]);
      }
      panel(0,256,0,512);
      if(!low&&y>=0&&y<8) {
        panel(14,242,418,421,0,.142);
        panel(14,242,421,433,.142,.142);
        panel(14,242,433,435,.142,0);
        quad([14,435,0],[14,433,.142],[14,421,.142],[14,418,0]);
        quad([242,433,.142],[242,435,0],[242,418,0],[242,421,.142]);
      }
    }
  }
  function finish() {
    const geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));
    geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    geo.setAttribute('room',new T.Float32BufferAttribute(interiors,3));
    geo.setIndex(indices);geo.computeVertexNormals();
    const mesh=new T.Mesh(geo,windowFinish(low));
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
  const paint=new T.MeshStandardMaterial({map,roughness:.32,emissive:0xffd5b6,emissiveMap:map,emissiveIntensity:.15});
  // The two middle leaves are a part of their own: they go when the real
  // ones are there to open (../cliff-inside). Fractions of the front.
  const closed=new T.Group(), leaves=workshop(closed), sill=.28;
  closed.name='Cliff House closed doors';
  house.add(closed);
  function piece(root,s,u0,u1,v0,v1) {
    const w=7.24*(u1-u0),h=3.37*(v1-v0),geo=new T.PlaneGeometry(w,h),{uv}=geo.attributes;
    for(let i=0;i<uv.count;i++) uv.setXY(i,u0+uv.getX(i)*(u1-u0),v0+uv.getY(i)*(v1-v0));
    const face=new T.Mesh(geo,paint);
    face.position.set(s*14.04,3.37*(v0+v1)/2,-s*7.24*((u0+u1)/2-.5));face.rotation.y=s*Math.PI/2;
    root.add(face);
  }
  for(const s of [-1,1]){
    piece(house,s,0,1/3,0,1);piece(house,s,2/3,1,0,1);piece(house,s,1/3,2/3,1-sill+.06,1);
    piece(closed,s,1/3,2/3,0,1-sill+.06);
    for(let i=-3;i<=3;i++) if(i) kit.box(0x754126,s*14.06,1.68,1.208*i,.093,3.36,.085);
    kit.box(0x754126,s*14.06,3,0,.093,.74,.085);
    leaves.box(0x754126,s*14.06,1.31,0,.093,2.62,.085);
    for(const k of [-1,1]) {
      leaves.rod(0xb99455,s*14.19,1.22,k*.133,.03,.45);
      for(const y of [1.03,1.41])leaves.box(0x966739,s*14.11,y,k*.133,.18,.05,.05);
    }
  }
  leaves.finish();
}
