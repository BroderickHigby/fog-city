import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import {agricultureKit} from './agriculture-materials.js';
import {applyPierNineStoneCoating,pierNineStoneMaps} from './pier-nine-south.js';
import {gate,doors,crest,shoulder,gateGrade} from './pier-fifteen-gate-site.mjs';

const {center:c,length:L,spring,radius:R,bodyDepth}=gate;
const ivory=0xeae7de,light=0xf2efe6,shaded=0xc5c0b4,bronze=0x4c4a42;
const arc=(angle,r,d,origin=spring)=>[c+r*Math.cos(angle),origin+r*Math.sin(angle),d];

function pavilion(kit){
  const {face,panel,box}=kit;
  function elevation(a,b,lo,hi,d,col){face('stone',col,[[a,lo(a),d],[b,lo(b),d],[b,hi(b),d],[a,hi(a),d]]);}
  // The municipal returns own the two end skins below the shed roof. At the
  // arch, the continuous curved reveal owns the vertical jamb as well. Draw
  // the front courses up to those boundaries without a second coincident cap.
  function pierBox(color,a,b,low,high,near,far){
    panel('stone',color,a,b,low,high,near);
    face('stone',color,[[a,low,far],[b,low,far],[b,high,far],[a,high,far]]);
    face('stone',color,[[a,high,near],[a,high,far],[b,high,far],[b,high,near]]);
    face('stone',color,[[a,low,far],[a,low,near],[b,low,near],[b,low,far]]);
    for(const u of [a,b]){
      const outer=u===0||u===L, jamb=u===c-R||u===c+R;
      if(jamb)continue;
      const end=outer?Math.min(0,far):far;
      if(end>near)face('stone',color,[[u,low,near],[u,low,end],[u,high,end],[u,high,near]]);
    }
  }
  // The two tapered end piers each contain a pedestrian door. A separate opening
  // lies between them, below the hollow archivolt and the gabled entablature.
  for(const [left,right] of [[0,c-R],[c+R,L]]){
    const [l,r]=doors[left===0?0:2];
    for(const [a,b] of [[left,l],[r,right]])pierBox(ivory,a,b,2.89,6.13,0,.30);
    pierBox(ivory,left,right,6.13,14.80,0,.30);
    for(const [a,b] of [[left,l],[r,right]]){
      pierBox(0xd6d1c5,a,b,2.85,4.31,-.070,.08);
      pierBox(0xe6e1d6,a,b,4.31,4.38,-.078,.09);
      pierBox(ivory,a,b,4.38,5.28,-.036,.09);
      pierBox(0xd7d3c8,a,b,5.28,5.37,-.065,.08);
    }
    const shift=left===0?1:-1,pivot=left===0?shoulder:L-shoulder;
    for(const [w,col,d] of [[.14,shaded,-.052],[.067,light,-.105]]){
      face('stone',col,[[pivot-shift*.20,5.28,d],[pivot+shift*(.15+w),5.28,d],
        [pivot+shift*w,14.86,d],[pivot,14.86,d]]);
    }
  }
  const ringRadius=R+1.06;
  const cuts=[0,shoulder,c-R,c,c+R,L-shoulder,L].sort((a,b)=>a-b);
  for(let i=1;i<cuts.length;i++){
    const a=cuts[i-1],b=cuts[i];
    if(b<=a)continue;
    if(a<c-R||a>=c+R)elevation(a,b,()=>14.78,u=>crest(u),0,ivory);
  }
  const count=56;
  for(let i=0;i<count;i++){
    const t0=i*Math.PI/count,t1=(i+1)*Math.PI/count;
    const a=arc(t0,R,0),b=arc(t1,R,0);
    face('stone',ivory,[a,b,[b[0],crest(b[0]),0],[a[0],crest(a[0]),0]]);
  }
  // Rolled outer bead, recessed fillet, rounded arch trim and the deep shadow
  // of the inner soffit. The reveals descend all the way to the entrance floor.
  const bands=[[ringRadius,0],[ringRadius-.075,-.14],[ringRadius-.17,-.15],[ringRadius-.23,-.052],
    [R+.49,-.073],[R+.43,-.128],[R+.29,-.136],[R+.225,-.175],[R+.12,-.188],[R,-.097],[R,.23],[R-.115,.58],[R-.19,gate.leaf]];
  for(let j=1;j<bands.length;j++){
    const [r0,d0]=bands[j-1],[r1,d1]=bands[j];
    const color=j>=10?[0xb3ada1,0x9b978f,0x8c8c86][j-10]:[ivory,light,shaded,ivory][j%4];
    for(let i=0;i<count;i++){
      const a=i*Math.PI/count,b=(i+1)*Math.PI/count;
      face('stone',color,[arc(a,r0,d0),arc(b,r0,d0),arc(b,r1,d1),arc(a,r1,d1)]);
    }
    for(const sign of [-1,1])face('stone',color,[[c+sign*r0,3.18,d0],[c+sign*r1,3.18,d1],[c+sign*r1,spring,d1],[c+sign*r0,spring,d0]]);
  }
  face('stone',light,[[c-.33,spring+R+.39,-.20],[c+.33,spring+R+.39,-.20],[c+.48,spring+ringRadius+.14,-.14],[c-.48,spring+ringRadius+.14,-.14]]);
  // Four lengths of cornice turn with the gable, including their shadow beds,
  // top, ends and ridge. The back of the raised pavilion meets the shed roof.
  const nodes=[0,shoulder,c,L-shoulder,L],courses=[[-.82,.015],[-.73,-.10],[-.64,-.12],[-.58,-.23],[-.47,-.34],[-.36,-.34],[-.31,-.16],[-.08,-.17],[0,-.19]];
  for(let i=0;i<nodes.length-1;i++){
    const a=nodes[i],b=nodes[i+1],ha=crest(a),hb=crest(b);
    for(let j=1;j<courses.length;j++){
      const [x,z]=courses[j-1],[y,w]=courses[j];
      face('stone',j===3?shaded:j%3===0?ivory:light,[[a,ha+x,z],[b,hb+x,z],[b,hb+y,w],[a,ha+y,w]]);
    }
    face('roof',0x97978a,[[a,ha,-.19],[b,hb,-.19],[b,hb,bodyDepth],[a,ha,bodyDepth]]);
    face('stone',0xcecabe,[[a,gate.roof-.02,bodyDepth],[b,gate.roof-.02,bodyDepth],[b,hb,bodyDepth],[a,ha,bodyDepth]]);
  }
  for(const u of [0,L]){
    face('stone',ivory,[[u,gate.roof,0],[u,crest(u),0],[u,crest(u),bodyDepth],[u,gate.roof,bodyDepth]]);
    for(let j=1;j<courses.length;j++){
      const [a,z]=courses[j-1],[b,w]=courses[j];face('stone',shaded,[[u,crest(u)+a,z],[u,crest(u)+b,w],[u,crest(u)+b,bodyDepth],[u,crest(u)+a,bodyDepth]]);
    }
  }
}

function entrance({face,box,panel}){
  const base=gate.grade,leaf=gate.leaf,rm=R-.19;
  for(const j of [0,2]){
    const [l,r,d]=doors[j];
    for(const [u,v] of [[l-.067,l+.026],[r-.026,r+.067]])box('stone',light,u,v,base-.22,6.15,-.076,d+.05);
    box('stone',light,l-.07,r+.07,6.05,6.16,-.078,d+.06);
    // Concealed downlight below the side-door lintel; the warm undersurface
    // remains visible on the approach but is shaded from the street.
    box('frame',0x6c685c,l+.19,r-.19,6.031,6.053,-.048,.115);
    box('fixture',0xe1d8b5,l+.215,r-.215,6.022,6.032,-.033,.105);
    box('frame',0x79796e,l+.016,r-.016,base-.16,4.37,d-.05,d+.105);
    box('frame',0x79796e,l+.016,r-.016,5.85,6.067,d-.05,d+.105);
    for(const [a,b] of [[l+.016,l+.11],[r-.11,r-.016]])box('frame',0x79796e,a,b,4.37,5.85,d-.05,d+.105);
    const x=(l+r)*.5;
    panel('glass',0x86928d,l+.11,r-.11,4.37,5.85,d-.061);
    box('frame',0x84877b,x-.026,x+.026,4.37,5.85,d-.074,d-.052);
    box('frame',0x84877b,l+.11,r-.11,5.12,5.17,d-.075,d-.052);
    box('frame',0xb5b4a4,r-.20,r-.14,4.29,4.43,d-.111,d-.071);
    for(let h=3.75;h<4.18;h+=.079)box('frame',0x565950,l+.19,r-.19,h,h+.026,d-.072,d-.045);
    box('room',0x2e3936,l+.01,r-.01,base,6.12,d+.22,d+.25);
  }
  const l=c-rm,r=c+rm,doorL=l+.58,doorR=r-.58;
  // Two flush grazers on the inside of the archivolt illuminate its jambs.
  for(const x of [l-.12,r+.12]){
    box('frame',0x45483e,x-.13,x+.13,base+.004,base+.030,.01,.24);
    box('fixture',0xddc9a5,x-.095,x+.095,base+.030,base+.038,.04,.214);
  }
  panel('room',0x303631,l,r,base-.18,spring+.02,3.13);
  // The nearby glazing shows the steel of a deeper entry and interior wall
  // returns. Their offset makes the two vestibule wings read independently.
  for(const [a,b,d] of [[l+1.0,l+2.46,2.61],[r-2.20,r-.91,2.41]]){
    for(const x of [a,b-.046])box('frame',0x2e3833,x,x+.046,base+.025,spring-.48,d,d+.055);
    box('frame',0x3b4135,a,b,spring-.56,spring-.47,d,d+.07);
    face('room',0x4d5142,[[a,base+.015,d],[a,base+.015,3.14],[a,spring-.43,3.14],[a,spring-.43,d]]);
  }
  box('room',0x7a7869,l,r,base-.05,base+.012,leaf+.02,3.16);
  box('room',0xa29c88,l,r,spring-.05,spring+.012,leaf+.015,3.16);
  for(const x of [l,r-.04])box('room',0x797d71,x,x+.04,base,spring,leaf+.025,3.14);
  for(let i=0;i<6;i++){
    const a=doorL+(doorR-doorL)*i/6,b=doorL+(doorR-doorL)*(i+1)/6;
    panel('glass',0x80918d,a+.035,b-.035,base+.075,spring-.15,leaf);
    box('frame',bronze,a+.006,a+.083,base-.02,spring-.06,leaf-.05,leaf+.07);
    box('frame',bronze,b-.083,b-.006,base-.02,spring-.06,leaf-.05,leaf+.07);
    box('frame',bronze,a,b,base-.02,base+.20,leaf-.05,leaf+.07);
    box('frame',bronze,a,b,spring-.34,spring-.16,leaf-.05,leaf+.07);
    const x=i%2===0?b-.19:a+.19;
    box('frame',0xb6b29a,x-.015,x+.015,4.43,4.86,leaf-.133,leaf-.05);
    box('room',i%2?0x46544e:0x5b6053,a+.23,a+.29,base+.12,spring-.39,2.42,2.50);
    if(i===1||i===4)box('fixture',0xffe4bb,a+.13,b-.13,spring-.09,spring-.056,1.79,1.91);
  }
  for(const [a,b] of [[l,doorL],[doorR,r]]){
    panel('glass',0x657b78,a,b,base+.03,spring-.15,leaf);
    for(const x of [a,b-.052])box('frame',bronze,x,x+.052,base-.03,spring-.10,leaf-.05,leaf+.09);
  }
  box('frame',0x4b4a43,l,r,spring-.18,spring+.065,leaf-.06,leaf+.075);
  // The photographic color study shows a translucent fluid-pattern half round.
  // Six door leaves and two narrow sidelights close beneath its metal transom.
  for(let i=0;i<56;i++){
    const a=i*Math.PI/56,b=(i+1)*Math.PI/56;
    face('mural',0xf7efdf,[[c,spring,leaf+.02],arc(a,rm,leaf+.02),arc(b,rm,leaf+.02)]);
  }
  for(const h of [spring+.075,spring+2.05]){
    const w=Math.sqrt(rm*rm-(h-spring)**2);box('frame',0x535853,c-w,c+w,h-.02,h+.02,leaf-.015,leaf+.047);
  }
}

function ornament(kit){
  const {face,box}=kit;
  function stroke(x,y,X,Y,width,d,color,name='inscription'){
    const dx=X-x,dy=Y-y,n=Math.hypot(dx,dy)||1,vx=-dy*width/(2*n),vy=dx*width/(2*n);
    const q=[[x+vx,y+vy,d],[X+vx,Y+vy,d],[X-vx,Y-vy,d],[x-vx,y-vy,d]];face(name,color,q);
    for(let j=0;j<4;j++){const a=q[j],b=q[(j+1)%4];face(name,color,[a,b,[b[0],b[1],d+.031],[a[0],a[1],d+.031]]);}
  }
  // Cast Roman capitals with foot and cap serifs. The rosettes and small
  // separators are architectural punctuation on the historic pier number.
  const letters={
    N:[[[.10,0],[.10,1],[.70,0],[.70,1]]],
    T:[[[.02,.97],[.72,.97]],[[.37,1],[.37,0]]],
    A:[[[.02,0],[.36,1],[.72,0]],[[.17,.39],[.58,.39]]],
    C:[[[.70,.85],[.55,.98],[.26,.98],[.09,.77],[.09,.26],[.24,.055],[.52,.015],[.72,.17]]],
    P:[[[.12,0],[.12,1]],[[.12,.97],[.48,.97],[.69,.82],[.68,.65],[.50,.53],[.12,.53]]],
    I:[[[.25,0],[.25,1]]],
    E:[[[.12,0],[.12,1]],[[.12,.97],[.66,.97],[.69,.87]],[[.12,.51],[.53,.51]],[[.12,.04],[.70,.04],[.72,.15]]],
    R:[[[.12,0],[.12,1]],[[.12,.97],[.47,.97],[.66,.82],[.64,.65],[.45,.54],[.13,.54]],[[.38,.52],[.72,0]]],
    1:[[[.04,.77],[.29,.98],[.29,.03]],[[.09,.03],[.48,.03]]],
    5:[[[.64,.96],[.14,.96],[.11,.56],[.45,.60],[.65,.45],[.66,.23],[.50,.065],[.23,.025],[.06,.13]]]
  };
  const starts=[-2.03,-1.28,-.78,-.05,.97,1.53],label='PIER15',y=13.90,size=.66;
  for(let i=0;i<label.length;i++){
    const x=c+starts[i],ch=label[i];
    for(const chain of letters[ch])for(let j=1;j<chain.length;j++){
      const [a,b]=chain[j-1],[v,w]=chain[j];stroke(x+a*size,y+b*size,x+v*size,y+w*size,b===w?.036:.046,-.068,0x49483e);
    }
    if('PIER'.includes(ch))for(const h of [0,1]){
      const stem=ch==='I'?.25:.12;stroke(x+(stem-.12)*size,y+h*size,x+(stem+.13)*size,y+h*size,.031,-.068,0x49483e);
    }
  }
  for(const x of [c-2.39,c+.67,c+2.33]){const y=14.17;face('inscription',0x555346,[[x-.074,y,-.066],[x,y+.088,-.066],[x+.074,y,-.066],[x,y-.088,-.066]]);}
  for(const x of [1.62,L-1.62]){
    const d=-.34;
    for(const y of [6.66,10.88])box('frame',0x5c5a51,x-.41,x+.41,y,y+.047,d-.032,.005);
    box('cloth',0x353b36,x-.345,x+.345,6.74,10.78,d,d+.03);
    // Generic optics motif on the pair of banners, echoed by the artwork.
    for(let i=0;i<34;i++){
      const t=i*2*Math.PI/34,T=(i+1)*2*Math.PI/34;
      stroke(x+.225*Math.cos(t),8.87+.36*Math.sin(t),x+.225*Math.cos(T),8.87+.36*Math.sin(T),.031,d-.012,0xd6d4bb,'cloth');
    }
    box('frame',0xa6a298,x-.67,x+.67,6.26,6.56,-.105,.008);
    box('frame',0x434c47,x-.61,x+.61,6.30,6.51,-.12,-.106);
    // The dated photographs and Port inventory identify the two small historic
    // signs separately from the Roman inscription above the arch.
    const text=x<c?'ENTRANCE':'PIER 15',scale=.152,advance=.146,start=x-((text.length-1)*advance+.11)/2;
    for(let i=0;i<text.length;i++){
      const glyph=letters[text[i]];
      if(!glyph)continue;
      for(const pts of glyph)for(let j=1;j<pts.length;j++){
        const [a,b]=pts[j-1],[u,v]=pts[j],left=start+i*advance;
        stroke(left+a*scale,6.326+b*scale,left+u*scale,6.326+v*scale,.019,-.132,0xe2dfc8,'frame');
      }
    }

  }
  const z=.48;
  box('frame',0xcccbc1,c-.025,c+.025,17.12,20.52,z,z+.053);
  for(let i=0;i<12;i++){
    const a=i/12,b=(i+1)/12,point=(t,h)=>[c+1.13*t,h-.19*t+.055*Math.sin(6*t),z+.04+.13*Math.sin(7*t)];
    face('cloth',i<4?0x8f6857:0xaca295,[point(a,20.42),point(b,20.42),point(b,19.87),point(a,19.87)]);
  }
}
function materials(){
  const mat=(name,opts={})=>new T.MeshStandardMaterial({name:'Pier 15 gate '+name,vertexColors:true,roughness:.81,side:T.DoubleSide,...opts});
  const night={value:0},maps=[];
  const mats={stone:mat('sculpted mineral plaster'),roof:mat('gable roof coping'),inscription:mat('cast PIER 15 lettering',{metalness:.38,roughness:.57}),
    frame:mat('door and banner metal',{metalness:.28,roughness:.50}),room:mat('vestibule and thresholds'),pavement:mat('forecourt paving'),
    fixture:mat('vestibule ceiling practicals',{emissive:0xffdca5,emissiveIntensity:0}),cloth:mat('woven banners'),
    glass:mat('entrance glazing',{transparent:true,opacity:.47,depthWrite:false,metalness:.18,roughness:.13}),
    mural:mat('marbled lunette')};
  applyPierNineStoneCoating(mats.stone);
  const decorate=(material,key,fragment)=>{
    material.onBeforeCompile=s=>{
      s.uniforms.uPierNight=night;
      s.vertexShader=s.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vPavilion;')
        .replace('#include <begin_vertex>','#include <begin_vertex>\nvPavilion=position;');
      s.fragmentShader=s.fragmentShader.replace('#include <common>','#include <common>\nuniform float uPierNight; varying vec3 vPavilion;');
      fragment(s);
    };
    material.customProgramCacheKey=()=>key;
  };
  decorate(mats.mural,'pier15-lunette',s=>{
    s.fragmentShader=s.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      vec2 p=vec2((vPavilion.x-9.129)/4.32,(vPavilion.y-7.17)/4.32);
      vec2 q=p;
      q+=.18*vec2(sin(5.7*p.y+1.8*p.x),sin(4.5*p.x-2.8*p.y));
      q+=.078*vec2(sin(11.5*q.y-3.1*q.x),sin(9.7*q.x+3.2*q.y));
      // Local vortices shear the colored film in different directions. Finer
      // closed contours collect around the vortices without tiling the window.
      vec2 h=q-vec2(-.38,.49);float spin=3.6*exp(-14.*dot(h,h));
      q=vec2(-.38,.49)+mat2(cos(spin),sin(spin),-sin(spin),cos(spin))*h;
      h=q-vec2(.34,.43);spin=-3.15*exp(-20.*dot(h,h));
      q=vec2(.34,.43)+mat2(cos(spin),sin(spin),-sin(spin),cos(spin))*h;
      h=q-vec2(-.01,.76);spin=2.95*exp(-49.*dot(h,h));
      q=vec2(-.01,.76)+mat2(cos(spin),sin(spin),-sin(spin),cos(spin))*h;
      q+=.025*vec2(sin(23.*q.y+6.*q.x),cos(25.*q.x-4.*q.y));
      float bands=sin(12.2*q.x+3.3*q.y+2.3*sin(6.4*q.y+2.4*q.x));
      float filaments=sin(34.*q.x+4.2*sin(7.5*q.y)+3.6*q.y);
      float amber=clamp(.35+.31*p.x+.32*p.y+.23*bands,0.,1.);
      vec3 color=mix(vec3(.085,.38,.26),vec3(.95,.48,.012),smoothstep(.02,.46,amber));
      color=mix(color,vec3(.76,.045,.083),smoothstep(.44,.83,amber+.19*bands));
      color=mix(color,vec3(.33,.055,.35),smoothstep(.48,.97,p.y+.24*p.x+.19*bands)*.90);
      color=mix(color,vec3(.99,.64,.067),smoothstep(.33,.94,bands)*.81);
      color=mix(color,vec3(.018,.13,.23),smoothstep(.64,.96,filaments)*smoothstep(-.4,.8,bands)*.86);
      color=mix(color,vec3(.86,.21,.19),smoothstep(.52,.96,-filaments)*.55);
      float fine=sin(69.*q.x+8.*sin(11.*q.y+q.x)+5.*q.y);
      color*=1.-.29*smoothstep(.78,.98,fine)*smoothstep(-.4,.7,filaments);
      diffuseColor.rgb=color;
    `).replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\ntotalEmissiveRadiance+=diffuseColor.rgb*.022*uPierNight;').replace('#include <opaque_fragment>','#ifndef FLAT_SHADED\n outgoingLight=mix(outgoingLight,diffuseColor.rgb*.76,.50*(1.-uPierNight));\n#endif\n#include <opaque_fragment>');
  });
  decorate(mats.room,'pier15-occupied-vestibule',s=>{
    s.fragmentShader=s.fragmentShader.replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
      vec3 da=(vPavilion-vec3(7.05,5.96,2.50))*vec3(.81,.76,.59);
      vec3 db=(vPavilion-vec3(11.55,6.18,2.68))*vec3(1.06,.85,.61);
      totalEmissiveRadiance+=vec3(1.0,.77,.49)*(1.55*exp(-dot(da,da))+.90*exp(-dot(db,db)))*uPierNight;`).replace('#include <opaque_fragment>','outgoingLight=mix(outgoingLight*.27,outgoingLight,uPierNight);\n#include <opaque_fragment>');
  });
  decorate(mats.glass,'pier15-glazed-entry',s=>{
    s.fragmentShader=s.fragmentShader.replace('#include <opaque_fragment>',`vec3 eye=normalize(vViewPosition);
      float grazing=1.-abs(dot(eye,normal));
      vec3 ray=transformDirectionByInverseViewMatrix(reflect(-eye,normal),viewMatrix);
      vec3 reflection=mix(vec3(.008,.014,.014),vec3(.035,.058,.076),smoothstep(.03,.46,ray.y));
      #ifdef USE_ENVMAP
        reflection+=min(getIBLRadiance(eye,normal,.13)*.095,vec3(.045));
      #endif
      outgoingLight=reflection*(1.-.80*uPierNight);
      diffuseColor.a=mix(.62+.25*grazing,.18+.19*grazing,uPierNight);
      #include <opaque_fragment>`);
  });
  const spill=`
    float entrySpill(vec3 p) {
      float sideU=min(abs(p.x-1.62),abs(p.x-16.638));
      float drop=max(0.,6.17-p.y);
      float side=exp(-pow(sideU/(.59+.23*drop),2.)-.30*drop-.60*p.z*p.z);
      side*=(1.-smoothstep(6.11,6.23,p.y));
      float jambU=abs(length(vec2(p.x-9.129,max(0.,p.y-7.17)))-4.49);
      float rise=max(0.,p.y-3.58);
      float lampDepth=p.z-.10;
      float jamb=exp(-pow(jambU/(.39+.04*rise),2.)-.29*rise-.48*lampDepth*lampDepth);
      jamb*=1.-smoothstep(8.54,11.48,p.y);
      float wall= smoothstep(-.34,-.08,p.z);
      return wall*(1.02*side+1.22*jamb);
    }`;
  for(const key of ['stone','frame','room','pavement']){
    const mat=mats[key],previous=mat.onBeforeCompile,previousKey=mat.customProgramCacheKey();
    mat.onBeforeCompile=shader=>{
      previous.call(mat,shader);
      shader.uniforms.uEntrySpill=night;
      shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vEntrySpill;')
        .replace('#include <begin_vertex>','#include <begin_vertex>\nvEntrySpill=position;');
      shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nuniform float uEntrySpill; varying vec3 vEntrySpill;\n'+spill)
        .replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
          totalEmissiveRadiance+=vec3(1.,.72,.42)*entrySpill(vEntrySpill)*uEntrySpill*
            ${key==='frame'?'(.07+.41*vColor.rgb)':key==='pavement'?'(.08+.43*vColor.rgb)':'(.20+.84*vColor.rgb)'};`);
    };
    mat.customProgramCacheKey=()=>previousKey+'-pavilion-lights-'+key;
  }
  if(typeof document!=='undefined'&&document.createElementNS){
    const loader=new T.TextureLoader(),pavement=[new URL('../deck-surfaces/marine-concrete_albedo.webp',import.meta.url),new URL('../deck-surfaces/marine-concrete_normal.webp',import.meta.url)];
    for(const [material,urls] of [[mats.stone,pierNineStoneMaps],[mats.pavement,pavement]]){
      [material.map,material.normalMap]=urls.map(u=>loader.load(u.href));
      material.map.colorSpace=T.SRGBColorSpace;material.normalScale.setScalar(material===mats.stone?.36:.32);
      for(const t of [material.map,material.normalMap]){t.wrapS=t.wrapT=T.RepeatWrapping;t.anisotropy=roleAnisotropy(material===mats.pavement?'ground':'facade',8);maps.push(t);}
    }
  }
  return {mats,maps,night};
}

export function createPierFifteenGate(ground=()=>3.4){
  const group=new T.Group(),kit=agricultureKit(),{mats,maps,night}=materials();
  group.name='Pier 15 central entrance pavilion';
  group.position.set(gate.north[0],0,gate.north[1]);group.rotation.y=-Math.atan2(gate.axis[1],gate.axis[0]);group.scale.z=-1;
  pavilion(kit);entrance(kit);ornament(kit);
  const pt=(u,o)=>[u,gateGrade(u,o,ground),-o],N=32,across=[-gate.leaf-.021,0,.75,1.5,2.25,3,3.65];
  for(let i=0;i<N;i++)for(let j=1;j<across.length;j++){
    const a=L*i/N,b=L*(i+1)/N,lo=across[j-1],hi=across[j];
    kit.face('pavement',0xbab6a9,[pt(a,lo),pt(b,lo),pt(b,hi),pt(a,hi)]);
  }
  for(const [name,builder] of kit.builders){
    const g=builder.geometry(),{position:p,normal:n}=g.attributes;
    if(name==='stone'||name==='pavement'){
      const uv=[];for(let i=0;i<p.count;i++){
        const h=Math.abs(n.getY(i))>.67,x=p.getX(i),z=p.getZ(i),nx=n.getX(i),nz=n.getZ(i);
        uv.push(h?x:(x*nz-z*nx)/(Math.hypot(nx,nz)||1),h?z:p.getY(i));
      }
      g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    }
    g.computeBoundingSphere();const m=new T.Mesh(g,mats[name]);m.name=m.material.name;
    m.castShadow=name!=='glass'&&name!=='pavement';m.receiveShadow=true;group.add(m);
  }
  group.userData.setNight=v=>{night.value=T.MathUtils.clamp(v,0,1);mats.fixture.emissiveIntensity=3*night.value;};
  group.userData.dispose=()=>{for(const m of group.children)m.geometry.dispose();for(const m of Object.values(mats))m.dispose();for(const t of maps)t.dispose();};
  return group;
}
