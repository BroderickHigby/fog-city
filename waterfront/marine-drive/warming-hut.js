import * as T from 'three';
import { Builder, rgb } from '../marina-landmarks/geometry.js';
import { hutU, hutPoint, hutLength, hutWidth, shopCounters, hinge } from './west-bluff-site.mjs';

// Front is the east gable facing the promenade. The Presidio's Ryan Curran
// White exterior photograph supplies the recessed entry, upper sash and trim.
export function warmingHut(ground) {
  const length=hutLength,width=hutWidth,half=width*.5,[ux,uz]=hutU;
  const floor=Math.max(...[1,length/2,length-.5].flatMap(u=>[-half+.3,0,half-.3].map(v=>ground(...hutPoint(u,v)))))+.092;
  function p(u,v,h){const [x,z]=hutPoint(u,v);return [x,floor+h,z];}
  const masonry=new Builder(), opening=new Builder(),siding=rgb('#dbdcd2'),line=rgb('#aaa99e'),trim=rgb('#ecece0');
  const roof=rgb('#925f53'),ridge=rgb('#ab8070'),recess=rgb('#34342e'),glass=rgb('#41585c'),sash=rgb('#d4d8cf');
  const eave=5.24,summit=8.05,roofY=v=>summit-(summit-eave)*Math.abs(v)/half;
  // Split the entry wall so visitors see the reveal and shop glazing inside it.
  const face=(at,i,j,h,k,col)=>opening.panel(at(i,h),at(j,h),at(j,k),at(i,k),col);
  const front=(v,h)=>p(0,v,h),back=(v,h)=>p(length,v,h);
  function gable(at,shop) {
    if(shop){
      face(at,-half,-1.60,-.8,2.85,siding);face(at,1.60,half,-.8,2.85,siding);face(at,-half,half,2.85,eave,siding);
    } else face(at,-half,half,-.8,eave,siding);
    const u=shop?0:length,n=shop?-1:1;
    masonry.triFacing(at(-half,eave),at(half,eave),at(0,summit),siding,[ux*n,0,uz*n]);
    const atLine=(v,h)=>p(u+n*.016,v,h);
    for(let h=.13;h<summit-.05;h+=.225){
      const extent=h>eave?half*(summit-h)/(summit-eave):half;
      if(shop&&h<2.85){face(atLine,-extent,-1.60,h,h+.016,line);face(atLine,1.6,extent,h,h+.016,line);}
      else face(atLine,-extent,extent,h,h+.016,line);
    }
    const frame=(v,h)=>p(u+n*.043,v,h);
    function window(cx,lo,w,h) {
      const x=cx-w/2;
      face(frame,x-.09,x+w+.09,lo-.10,lo+h+.10,trim);
      const pane=(s,y)=>p(u+n*.070,s,y),bar=(s,y)=>p(u+n*.084,s,y);
      face(pane,x,x+w,lo,lo+h,glass);
      for(const f of [1/3,2/3])face(bar,x+w*f-.013,x+w*f+.013,lo,lo+h,sash);
      for(const f of [.24,.5,.75])face(bar,x,x+w,lo+h*f-.02,lo+h*f+.02,sash);
    }
    window(0,3.62,.85,1.54);window(3.25,.98,1.03,1.82);
    if(!shop){window(-3.25,.98,1.03,1.82);return;}
    face(frame,-3.96,-3.02,.05,2.35,trim);
    const inner=(v,h)=>p(.68,v,h);
    for(const v of [-1.60,1.60])opening.panel(front(v,0),inner(v,0),inner(v,2.85),front(v,2.85),recess);
    opening.panel(front(-1.6,2.85),inner(-1.6,2.85),inner(1.6,2.85),front(1.6,2.85),recess);
    // The dark fixed side lights frame a real walk-through opening.
    face(inner,-1.60,-hinge.v,0,2.40,glass);face(inner,hinge.v,1.60,0,2.40,glass);
    face(inner,-1.60,1.60,2.4,2.85,recess);
    const mull=(v,h)=>p(.60,v,h);
    for(const v of [-1.54,-hinge.v,hinge.v,1.54])face(mull,v-.025,v+.025,.01,2.43,sash);
    for(const [a,b] of [[-1.56,-hinge.v],[hinge.v,1.56]])face(mull,a,b,.74,.78,sash);
    face(frame,-1.73,1.73,2.83,3.16,trim);
    for(const v of [-1.68,1.68])face(frame,v-.065,v+.065,.025,2.84,trim);
    face(frame,-2.31,-1.96,1.63,1.98,glass);
  }
  gable(front,true);gable(back,false);
  for(const sign of [-1,1]){
    const v=sign*half,at=(s,h,off=.0)=>p(s,v+sign*off,h);
    face(at,0,length,-.8,eave,siding);
    for(let h=.13;h<eave;h+=.225)face((s,y)=>at(s,y,.018),0,length,h,h+.016,line);
    // Framed, single-hung sash along the store side.
    for(const u of [2.8,6.55,10.3,15.1,19,22.8]){
      const x=u-.56,bottom=.94,head=2.76;
      face((s,y)=>at(s,y,.039),x-.09,x+1.21,bottom-.095,head+.1,trim);
      face((s,y)=>at(s,y,.052),x,x+1.12,bottom,head,glass);
      const bar=(s,y)=>at(s,y,.067);
      for(const dv of [1/3,2/3])face(bar,x+1.12*dv-.014,x+1.12*dv+.014,bottom,head,sash);
      for(const dv of [.25,.5,.75])face(bar,x,x+1.12,bottom+dv*(head-bottom)-.016,bottom+dv*(head-bottom)+.016,sash);
    }
    const ov=half+.28;
    masonry.quadFacing(p(-.32,0,summit+.08),p(length+.32,0,summit+.08),p(length+.32,sign*ov,roofY(ov)+.08),p(-.32,sign*ov,roofY(ov)+.08),roof,[0,1,0]);
    masonry.beam(...p(-.35,sign*ov,roofY(ov)-.07),...p(length+.35,sign*ov,roofY(ov)-.07),.13,.16,trim);
    for(const u of [-.32,length+.32])masonry.beam(...p(u,0,summit-.065),...p(u,sign*ov,roofY(ov)-.065),.18,.14,trim);
  }
  masonry.beam(...p(-.36,0,summit+.07),...p(length+.36,0,summit+.07),.16,.06,ridge);
  // Timber shop floor, ceiling joists, merchandise island and the recessed
  // drinks shelving seen in the Presidio's interior photographs.
  function localBox(u0,u1,v0,v1,y0,y1,color){
    const ring=[[u0,v0],[u1,v0],[u1,v1],[u0,v1]].map(([u,v])=>hutPoint(u,v));
    masonry.prism(ring,floor+y0,floor+y1,color,{bottom:true});
  }
  localBox(.22,length-.2,-half+.12,half-.12,-.18,.018,rgb('#a58665'));
  // The short threshold rises from the plaza to the level store floor.
  const toe=v=>{const [x,z]=hutPoint(-1.32,v);return [x,ground(x,z)+.085,z];};
  masonry.quadFacing(toe(-1.55),toe(1.55),p(.24,1.55,.020),p(.24,-1.55,.020),rgb('#b4aca0'),[0,1,0]);
  for(let v=-half+.18;v<half-.12;v+=.22)localBox(.23,length-.21,v,v+.01,.018,.021,rgb('#927758'));
  for(let u=.65;u<length;u+=1.18)localBox(u,u+.12,-half+.08,half-.08,3.65,3.90,trim);
  for(const [a,b,c,d] of shopCounters){
    localBox(a,b,c,d,.02,1.05,rgb('#b3966c'));localBox(a-.04,b+.04,c-.04,d+.04,1.01,1.09,rgb('#cdb88f'));
    const colors=['#b45635','#537963','#ae8a49','#778995','#786659'];
    for(let i=0;i<10;i++){
      const u=a+.23+(b-a-.46)*(i%5)/4,v=c+.16+(d-c-.32)*Math.floor(i/5);
      localBox(u-.11,u+.11,v-.10,v+.10,1.09,1.31+(i%3)*.065,rgb(colors[i%colors.length]));
    }
  }
  localBox(10.36,10.54,-2.1,1.9,1.10,2.62,rgb('#455258'));
  for(let v=-2;v<1.95;v+=.78)localBox(10.34,10.37,v,v+.035,1.14,2.58,sash);
  for(const h of [1.45,1.75,2.07,2.37])localBox(10.31,10.36,-2.08,1.9,h,h+.028,trim);
  // Park-store information board and the guide rails beside the entry.
  localBox(-1.12,-.75,-2.57,-1.92,.04,.10,rgb('#616e67'));
  localBox(-.99,-.86,-2.54,-1.94,.10,.98,rgb('#526b70'));
  localBox(-1.005,-.994,-2.47,-2.0,.63,.87,rgb('#a7b8b4'));
  for(const v of [-1.08,1.17]){
    const base=p(-.59,v,.03),top=p(-.59,v,.96);
    masonry.rod(base,top,.025,rgb('#393d39'),7);
    masonry.cylinder(base[0],base[1],base[2],.115,.027,rgb('#4f524f'),9);
  }
  const leaf=new T.Group();leaf.name='Warming Hut · hinged shop door';leaf.position.fromArray(p(hinge.u,hinge.v,0));
  const closedYaw=Math.atan2(-ux,-uz);
  function leafPart(x,y,z,w,h,depth,material){
    const m=new T.Mesh(new T.BoxGeometry(w,h,depth),material);m.position.set(x,y,z);m.castShadow=true;leaf.add(m);
  }
  const frameMat=new T.MeshStandardMaterial({color:0x56635e,roughness:.56});
  const glazing=new T.MeshStandardMaterial({color:0xafc5c5,transparent:true,opacity:.28,roughness:.22,depthWrite:false});
  const w=hinge.width;
  leafPart(w/2,1.22,0,w-.095,2.28,.016,glazing);
  for(const x of [.032,w-.032])leafPart(x,1.22,0,.064,2.40,.068,frameMat);
  for(const [y,h] of [[.13,.23],[.86,.075],[2.38,.078]])leafPart(w/2,y,0,w,h,.068,frameMat);
  leafPart(w-.18,1.04,.074,.033,.30,.058,frameMat);
  leaf.rotation.y=closedYaw;
  const group=new T.Group();group.name='Warming Hut · Presidio Building 983';
  const material=new T.MeshStandardMaterial({vertexColors:true,roughness:.86});
  for(const builder of [masonry,opening]){
    const mesh=new T.Mesh(builder.geometry(),material);mesh.castShadow=true;mesh.receiveShadow=true;group.add(mesh);
  }
  group.add(leaf);
  if(typeof document!=='undefined'){
    const canvas=document.createElement('canvas');canvas.width=640;canvas.height=72;
    const ctx=canvas.getContext('2d');ctx.fillStyle='#eeeade';ctx.fillRect(0,0,640,72);
    ctx.fillStyle='#242c30';ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='bold 48px Georgia, serif';
    ctx.fillText('W A R M I N G   H U T',320,37,600);
    const tex=new T.CanvasTexture(canvas);tex.colorSpace=T.SRGBColorSpace;
    const sign=new T.Mesh(new T.PlaneGeometry(3.2,.35),new T.MeshStandardMaterial({map:tex,roughness:.84}));
    sign.position.fromArray(p(-.072,0,3.01));sign.rotation.y=Math.atan2(-ux,-uz);
    sign.name='Warming Hut · shop sign';group.add(sign);
  }
  return {group,floor:floor+.018,setDoor:angle=>{leaf.rotation.y=closedYaw+angle;}};
}
