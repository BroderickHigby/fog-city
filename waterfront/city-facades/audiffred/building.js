import * as THREE from 'three';
import { roleAnisotropy } from '../../look/texture-roles.mjs';
const elevationURL = new URL('./elevations.webp', import.meta.url).href;

// Surveyed 1 Mission Street parcel. The city uses these original elevations
// only to remove its generic standing-in mesh. Vehicle collision stays surveyed.
export const audiffredParcel = {
  id: '201006.0006070',
  footprint: [[92.7,220.56],[63,250.25],[72.4,259.65],[102.02,229.87]],
  baseY: 2.99, topY: 22.53,
};
export const boulevardRegistration = 'sf-d43a2b526d14';

const width = 13.174, depth = 42;
const frieze = 4.61, eaves = 8.30, slateTop = 11.85, ridge = 13.38;
const steel = 0x313333, cream = 0xc6bdb0, zinc = 0x9caaab;
const flat = [2006,1434,2008,1436], shop = [5,5,1538,538], upper = [5,552,1538,979];
const glass = [1553,274,1686,526], slate = [1552,546,1803,797];
const shopBay = [1094,6,1521,537], singleBay = [378,551,749,980];
const pairedBay = [7,551,384,980], sign = [1550,8,1950,248];

export function audiffredGeometry() {
  const vertices = [], colors = [], uvs = [], indices = [];
  const color = new THREE.Color();
  const [rightFront,rightBack,leftBack,leftFront] = audiffredParcel.footprint;
  function vertex([x,y,z], u, v, tint) {
    const across = x/width, along = -z/depth;
    for (const axis of [0,1]) {
      const front = THREE.MathUtils.lerp(leftFront[axis],rightFront[axis],across);
      const back = THREE.MathUtils.lerp(leftBack[axis],rightBack[axis],across);
      vertices.push(THREE.MathUtils.lerp(front,back,along));
      if (axis===0) vertices.push(audiffredParcel.baseY+y);
    }
    colors.push(tint.r,tint.g,tint.b);
    uvs.push(u/2048,1-v/1536);
  }
  function quad(points, rect=flat, tone=0xffffff) {
    const base = vertices.length/3, [l,t,r,b] = rect;
    color.setHex(tone);
    vertex(points[0],l,b,color); vertex(points[1],r,b,color);
    vertex(points[2],r,t,color); vertex(points[3],l,t,color);
    indices.push(base,base+1,base+2, base,base+2,base+3);
  }
  const faces = [
    {length:width, point:(s,y,d)=>[s,y,d]},
    {length:depth, point:(s,y,d)=>[width+d,y,-s]},
    {length:width, point:(s,y,d)=>[width-s,y,-depth-d]},
    {length:depth, point:(s,y,d)=>[-d,y,s-depth]},
  ];
  function ring(inset,y) {
    return [[inset,y,-inset],[width-inset,y,-inset],[width-inset,y,-depth+inset],[inset,y,-depth+inset]];
  }
  function belt(inset0,y0,inset1,y1,material) {
    const lower=ring(inset0,y0),upperRing=ring(inset1,y1);
    for(let i=0;i<4;i++) {
      const j=(i+1)%4;
      quad([lower[i],lower[j],upperRing[j],upperRing[i]],flat,material);
    }
  }
  function slopeTiles(inset0,y0,inset1,y1) {
    const low=ring(inset0,y0),high=ring(inset1,y1);
    const mix=(p,q,t)=>p.map((value,i)=>THREE.MathUtils.lerp(value,q[i],t));
    faces.forEach(({length},i)=>{
      const j=(i+1)%4, count=Math.round(length/2.4);
      for(let s=0;s<count;s++){
        const a=mix(low[i],low[j],s/count), b=mix(low[i],low[j],(s+1)/count);
        const c=mix(high[i],high[j],(s+1)/count), d=mix(high[i],high[j],s/count);
        for(let h=0;h<2;h++)quad([mix(a,d,h/2),mix(b,c,h/2),mix(b,c,(h+1)/2),mix(a,d,(h+1)/2)],slate);
      }
    });
  }

  // Each elevation is a plane in metres. The named Embarcadero restaurant
  // texture occupies the short front once. The blade hangs at its Mission end.
  faces.forEach(({point:P,length},face)=>{
    function panel(a,b,bottom,top,offset,rect,tone) {
      quad([P(a,bottom,offset),P(b,bottom,offset),P(b,top,offset),P(a,top,offset)],rect,tone);
    }
    function lip(a,b,y,d0,d1,tone) {
      quad([P(a,y,d0),P(b,y,d0),P(b,y,d1),P(a,y,d1)],flat,tone);
    }
    function rail(a,b,y,h,d,tone) {
      panel(a,b,y,y+h,d,flat,tone);
      lip(a,b,y+h,0,d,tone);
      lip(a,b,y,0,d,tone);
    }

    if(face===0) {
      // Keep the rectified shop photograph registered across actual recesses.
      // The 2023 view clearly distinguishes the iron piers, glazing and plinth.
      const widths=[0,.035,.049,.115,.149,.293,.319,.437,.461,.574,.598,.713,.737,.845,.865,.973,1];
      const heights=[-.12,1.04,3.36,3.55,frieze];
      function windowDepth(col,row) {
        if(row===3) return .035;
        if(col===0 || col%2===1) return .076;
        return row===1 ? -.145 : -.042;
      }
      for(let col=0;col<widths.length-1;col++){
        const a=widths[col],b=widths[col+1];
        for(let row=0;row<heights.length-1;row++){
          const y0=heights[row],y1=heights[row+1],dep=windowDepth(col,row);
          const imageY=y=>THREE.MathUtils.lerp(shop[3],shop[1],(y+.12)/(frieze+.12));
          const imageX=u=>THREE.MathUtils.lerp(shop[0],shop[2],u);
          const rect=[imageX(a),imageY(y1),imageX(b),imageY(y0)];
          panel(a*length,b*length,y0,y1,dep,rect,row===1&&col>0&&col%2===0?0xfff3df:0xfff9ee);
          if(col>0){
            const prev=windowDepth(col-1,row);
            if(prev!==dep) quad([P(a*length,y0,dep),P(a*length,y0,prev),P(a*length,y1,prev),P(a*length,y1,dep)],flat,0x525354);
          }
          if(row>0 && windowDepth(col,row-1)!==dep) lip(a*length,b*length,y0,dep,windowDepth(col,row-1),0x716e67);
        }
      }
      panel(0,length,frieze,eaves,0,upper,0xfff8ed);
    } else {
      const bays=face===2 ? 4 : 10;
      for(let bay=0;bay<bays;bay++){
        const a=length*bay/bays,b=length*(bay+1)/bays;
        panel(a,b,-.12,frieze,0,shopBay,0xfff7e8);
        panel(a,b,frieze,eaves,0,bay%3===0?pairedBay:singleBay);
        if(face===1){
          quad([P(a+.11,3.23,1.05),P(b-.11,3.23,1.05),P(b-.11,3.70,.04),P(a+.11,3.70,.04)],flat,0x252d31);
          panel(a+.11,b-.11,3.02,3.23,1.05,flat,0x222a2d);
          quad([P(a+.11,3.23,1.05),P(a+.11,3.23,.04),P(a+.11,3.70,.04),P(a+.11,3.70,.04)],flat,0x30363a);
        }
      }
    }
    rail(0,length,frieze-.075,.085,.13,cream);
    for(let s=.2;s<length;s+=.24)panel(s,s+.11,eaves-.13,eaves,.12,flat,cream);
    const centers=face%2===0 ? [.14,.38,.57,.86] : [.065,.15,.27,.35,.47,.55,.67,.75,.86,.94];
    for(const pos of centers) {
      const middle=pos*length, half=.51, sill=eaves+.23, head=slateTop-.55;
      panel(middle-half,middle+half,sill,head,-.04,flat,0xd0c8bb);
      panel(middle-half+.105,middle+half-.105,sill+.14,head-.12,-.016,glass,0xf5f7f4);
      panel(middle-half+.09,middle+half-.09,sill+1.22,sill+1.30,-.002,flat,steel);
      panel(middle-half-.13,middle+half+.13,sill-.06,sill+.08,.03,flat,cream);
      for(const side of [-1,1]){
        const edge=middle+half*side;
        quad([P(edge,sill,-.04),P(edge,sill,-.12),P(edge,head,-.83),P(edge,head,-.04)],flat,0x56595a);
      }
      const left=P(middle-half-.16,head-.02,.03), right=P(middle+half+.16,head-.02,.03), peak=P(middle,head+.36,.03);
      quad([left,right,peak,peak],flat,0xddd4c1);
      quad([left,peak,P(middle,head+.36,-.78),P(middle-half-.16,head-.02,-.78)],flat,0x646766);
      quad([peak,right,P(middle+half+.16,head-.02,-.78),P(middle,head+.36,-.78)],flat,0x646766);
    }
    const chimneys=face%2===0 ? [.285,.71] : [.205,.41,.61,.81];
    for(const pos of chimneys){
      const center=pos*length,hw=.31;
      panel(center-hw,center+hw,eaves+.08,slateTop+.04,-.03,flat,0x78584a);
      for(let y=eaves+.35;y<slateTop;y+=.19)
        panel(center-hw,center+hw,y,y+.022,-.022,flat,0x886855);
      panel(center-hw-.04,center+hw+.04,slateTop-.08,slateTop-.03,-.019,flat,0xae9e8c);
      panel(center-hw-.04,center+hw+.04,slateTop+.03,slateTop+.23,-.015,flat,0xaaa69b);
      lip(center-hw-.04,center+hw+.04,slateTop+.23,-.67,-.015,0xaaa69b);
      for(const side of [-1,1]) {
        const edge=center+side*hw;
        quad([P(edge,eaves+.12,-.06),P(edge,eaves+.12,-.16),P(edge,slateTop+.05,-.69),P(edge,slateTop+.05,-.03)],flat,0x64493e);
      }
    }
  });
  belt(0,eaves-.05,-.16,eaves+.05,cream);
  belt(-.16,eaves+.05,-.13,eaves+.18,0x514c44);
  slopeTiles(-.13,eaves+.18,.85,slateTop);
  belt(.85,slateTop,.78,slateTop+.11,cream);
  belt(.78,slateTop+.11,1.24,12.88,zinc);
  belt(1.24,12.88,1.85,ridge,0xaeb9b7);
  // Standing seams on the shallow zinc upper pitch catch separate highlights.
  const breakRing=ring(.78,slateTop+.115), bendRing=ring(1.24,12.886), ridgeRing=ring(1.85,ridge+.006);
  faces.forEach(({length},face)=>{
    const next=(face+1)%4;
    const P=(r,s)=>r[face].map((a,i)=>THREE.MathUtils.lerp(a,r[next][i],s));
    const seams=Math.round(length/1.4);
    for(let i=1;i<seams;i++){
      const t=i/seams, h=.02/length;
      quad([P(breakRing,t-h),P(breakRing,t+h),P(bendRing,t+h),P(bendRing,t-h)],flat,0xbfc9c5);
      quad([P(bendRing,t-h),P(bendRing,t+h),P(ridgeRing,t+h),P(ridgeRing,t-h)],flat,0xcad1cd);
    }
  });
  belt(1.85,ridge,1.87,ridge+.085,0xc8c9bd);
  quad(ring(1.87,ridge+.085),flat,0x878a85);

  // Oval double-sided iron blade. Its scroll, the hanging points, and the
  // return face remain real silhouettes as the driver rounds the corner.
  function blade(u,v,d=0) {
    return [width+.58+u*.94+d*.34,frieze-.73+v,.36+u*.34-d*.94];
  }
  function scroll(x0,y0,x1,y1,r=.027) {
    const length=Math.hypot(x1-x0,y1-y0);
    const du=-(y1-y0)*r/length,dv=(x1-x0)*r/length;
    quad([blade(x0-du,y0-dv),blade(x1-du,y1-dv),blade(x1+du,y1+dv),blade(x0+du,y0+dv)],flat,steel);
  }
  scroll(-.67,.51,-.67,1.25);scroll(-.68,1.17,.58,1.17);
  scroll(-.55,.56,.28,1.17);scroll(-.34,.60,-.34,.97,.017);scroll(.38,.60,.38,1.17,.017);
  for(let i=0;i<22;i++){
    const a=i*.235,b=(i+1)*.235;
    scroll(.12+.28*Math.cos(a),.94+.20*Math.sin(a),.12+.28*Math.cos(b),.94+.20*Math.sin(b),.018);
  }
  for(const side of [-1,1]) {
    const [l,t,r,b]=sign;
    const mid=vertices.length/3;
    color.setHex(0xffffff);vertex(blade(0,0,side*.035),(l+r)/2,(t+b)/2,color);
    for(let i=0;i<=40;i++){
      const a=2*Math.PI*i/40,cs=Math.cos(a),sn=Math.sin(a);
      vertex(blade(.85*cs,.54*sn,side*.035),(l+r)/2-side*(r-l)*.465*cs,(t+b)/2-(b-t)*.465*sn,color);
      if(i>0)indices.push(mid,mid+i,mid+i+1);
    }
  }
  for(let i=0;i<40;i++){
    const a=2*Math.PI*i/40,b=2*Math.PI*(i+1)/40;
    const A=(angle,d)=>blade(.85*Math.cos(angle),.54*Math.sin(angle),d);
    quad([A(a,-.038),A(b,-.038),A(b,.038),A(a,.038)],flat,steel);
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));
  g.setIndex(indices);g.computeVertexNormals();g.computeBoundingSphere();
  return g;
}

export function addAudiffred(parent) {
  const texture = new THREE.TextureLoader().load(elevationURL);
  texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=roleAnisotropy('facade',8);
  const material = new THREE.MeshStandardMaterial({map:texture,vertexColors:true,roughness:.82,side:THREE.DoubleSide});
  const mesh = new THREE.Mesh(audiffredGeometry(),material);
  mesh.name='Audiffred Building · 1 Mission Street';
  mesh.userData.source='201006.0006070';
  mesh.castShadow=true; mesh.receiveShadow=true; parent.add(mesh);
  return { dispose() { mesh.removeFromParent();mesh.geometry.dispose();material.dispose();texture.dispose(); } };
}
