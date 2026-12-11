// The ground-floor arcade and restored galleries seen in BCV's photographs.
// https://bcvarch.com/projects/commercial-community/marketplaces/the-ferry-building-marketplace/
// The bay rhythm and stall depths are approximations, not survey measurements.
import * as T from 'three';
import { fcUniforms } from '../../src/render/materials.ts';
import { Builder } from './models.js';
import { center, floor, near, end, pitch, lastBay } from './ferry-hall-plan.mjs';

const cream = [.84,.707,.52], brick = [.59,.44,.295], steel = [.082,.058,.047];
const concrete = [.207,.193,.183];
const wood = [.236,.09,.033], umber = [.11,.043,.021], opal = [3.25,2.2,1.1];
const tint = (rgb, k) => rgb.map(v => v*k);

// Spatially varying bounce light, mortar, floor joints and reflections. All of
// the sampled distances are in metres, even on a repeated section of the nave.
function light(shader) {
  shader.uniforms.fcNight = fcUniforms.fcNight;
  shader.vertexShader = 'varying vec3 nave, faceDir, eyeRay;\n' + shader.vertexShader.replace(
    '#include <begin_vertex>', `#include <begin_vertex>
    nave = position;
    #ifdef USE_INSTANCING
      nave = (instanceMatrix * vec4(nave,1.)).xyz;
    #endif
    faceDir = abs(normal);
    eyeRay = (vec4(cameraPosition - (modelMatrix * vec4(nave,1.)).xyz, 0.) * modelMatrix).xyz;`);
  shader.fragmentShader = `varying vec3 nave, faceDir, eyeRay;
    uniform float fcNight;
    float jitter(vec2 uv) {
      vec3 a = fract(uv.xyx * vec3(.1031,.103,.0973));
      a += dot(a,a.yzx+33.33);
      return fract((a.x+a.y)*a.z);
    }
    float joints(vec2 st, float width) {
      vec2 aa = max(fwidth(st),vec2(.0001));
      vec2 edge = .5-abs(fract(st)-.5);
      vec2 joint = (1.-smoothstep(width-aa*.5,width+aa*.5,edge))*(1.-smoothstep(.25,1.,aa));
      return max(joint.x,joint.y);
    }
    ` + shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
    vec3 p=nave;
    float daylight=1.-fcNight;
    float side=abs(p.z-27.), bay=abs(mod(p.x+4.,8.)-4.);
    float grain=jitter(floor(p.xz*620.+p.y*429.));
    vec3 rgb=diffuseColor.rgb;
    if(p.y<.19 && faceDir.y>.9) {
      vec2 uv=p.xz/vec2(.8,1.);
      float contact=min(4.-side,99.6-abs(p.x));
      if(p.z<24. && abs(p.x)<2.65) contact=2.65-abs(p.x);
      float tile=.92+.07*jitter(floor(uv))-.38*joints(uv,.004);
      float border=abs(side-2.88);
      if (p.z<23.5) border=abs(abs(p.x)-2.1);
      tile*=.42+.58*smoothstep(.035,.045,border);
      float lightwell=(1.-smoothstep(2.2,3.7,side))*smoothstep(21.,24.,p.z);
      float bridge=abs(abs(p.x)-36.);
      float pool=exp(-pow(abs(bay-1.5)*.96,2.)-pow(abs(side-3.6)*1.9,2.));
      if (p.z<23.) pool=.60*exp(-pow(abs(abs(p.x)-1.43),2.)-pow(abs(mod(p.z+.5,3.)-1.5),2.));
      // Pendant pools and warm spill remain when the sun goes down.
      vec3 illumination = mix(vec3(.28,.18,.105),vec3(.47,.395,.32),daylight)
        +.68*daylight*lightwell*smoothstep(.9,3.3,bridge)+vec3(.65,.4,.18)*pool;
      // Spill from the last lobby pendant crosses the tile joint at 10.18 m.
      illumination += fcNight * vec3(.46,.50,.53) * (1.-smoothstep(10.18,14.,p.z));
      vec3 v=normalize(eyeRay);
      float sky=abs(p.z-27.-v.z*15./max(v.y,.06));
      rgb *= tile*illumination*(.28+.72*smoothstep(.0,1.1,contact));
      rgb += daylight*vec3(.18,.201,.235)*(1.-smoothstep(.45,9.,sky+grain*2.5))*(1.-v.y);
    } else {
      // Only the skylight and end glazing have blue > 1.5. The amber
      // fixtures stay lit and the bounce fades up the walls.
      bool masonry = faceDir.z>.9 && abs(rgb.r-.59)<.001;
      if (rgb.b>1.5) {
        rgb=mix(rgb,vec3(.016,.033,.067),fcNight);
      } else {
        float rise=smoothstep(3.1,11.5,p.y);
        vec3 bounce=mix(vec3(1.),vec3(.08,.071,.068),rise);
        rgb*=mix(vec3(1.),bounce,fcNight);
      }
      float shadow=.50+.50*smoothstep(.18,.82,p.y);
      if(masonry) {
        vec2 uv=p.xy*vec2(4.6,12.5);
        uv.x+=.5*mod(floor(uv.y),2.);
        rgb *= .80+.26*jitter(floor(uv))+.36*joints(uv,.048);
        shadow *= 1.-.37*smoothstep(4.05,5.1,p.y)*(1.-step(5.2,p.y));
      }
      // Diffuse skylight reaches the balcony fascia. Its underside and the
      // inside corners above the brick arches are naturally much darker.
      if (p.y>4.5 && p.y<5.45) {
        float recess=smoothstep(3.25,4.13,side);
        float rib=abs(mod(p.x+1.,2.)-1.);
        float soffit=.17+.28*(1.-recess)*smoothstep(.02,.34,rib);
        shadow *= mix(.78,soffit,faceDir.y);
      }
      if(side>3.7 && p.y<4.3) {
        float lamp=exp(-pow(abs(bay-1.5)*.95,2.)-pow(abs(p.y-2.65)*.86,2.));
        rgb*=vec3(.71,.64,.56)+lamp*vec3(1.18,.88,.52);
        // The worktop is shaded beneath each tray. Derive the occupied
        // positions from the same regular spacing and gaps as the models.
        if (abs(p.y-1.131)<.002 && side<5.1 && faceDir.y>.9) {
          float x=mod(p.x+4.,8.)-4.;
          float station=floor(x/.89+.5);
          float id=floor((p.x+4.)/8.)+12.+25.*step(27.,p.z);
          if (abs(station)>=1. && abs(station)<=3. && mod(station+id,5.)>0.) {
            vec2 edge=abs(vec2(x-station*.89,side-4.44))-vec2(.36,.28);
            shadow *= .24+.76*smoothstep(0.,.14,length(max(vec2(0.),edge)));
          }
          shadow *= .83+.12*jitter(floor(p.xz*93.))+.05*grain;
        }
        if (!masonry && p.y<1.1 && side<4.3) {
          shadow*=.53+.47*smoothstep(.0,.22,1.1-p.y);
          shadow*=.86+.14*jitter(floor(p.xy*vec2(74.,4.)));
        }
        if (side>5.8) shadow*=.56+.37*smoothstep(.0,1.1,3.4-bay);
        if (side>3.95 && side<5.2 && faceDir.y>.9 && p.y<1.16) {
          // A soft highlight travels with the eye over a polished worktop.
          vec3 view=normalize(eyeRay);
          vec2 reflection=vec2(bay,side) - sign(p.xz-vec2(8.*floor((p.x+4.)/8.),27.))*view.xz*1.7/max(.12,view.y);
          vec2 delta=reflection-vec2(1.5,4.74);
          rgb+=vec3(.28,.18,.08)/(1.+24.*dot(delta,delta));
        }
      }
      rgb*=shadow*(.84+.16*faceDir.y-.20*faceDir.x);
    }
    diffuseColor.rgb=rgb*(.965+.07*grain);`);
}

function material() {
  const mat = new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide});
  mat.onBeforeCompile = light;
  return mat;
}

// One module for both sides of the avenue, repeated under the monitor.
// Segmental brick arches at street level, round fanlights high in the gallery.
function section() {
  const b = new Builder();
  const box = (x,y,z,w,h,d,c) => b.box(x,y,z,w,h,d,0,c);
  for (const s of [-1,1]) {
    const z = t => center+s*t;
    const arch = (start, radius, rise, depth, top, upper) => {
      const at = (i,r,t=depth) => [-Math.cos(i*Math.PI/20)*(radius+r),start+Math.sin(i*Math.PI/20)*(rise+r),z(t)];
      for(let i=0;i<20;i++) {
        const a=at(i,0), d=at(i+1,0);
        b.quad(a,d,at(i+1,0,depth+.45),at(i,0,depth+.45),tint(brick,.45));
        b.quad(a,d,[d[0],top,d[2]],[a[0],top,a[2]],brick);
        b.quad(at(i,0,depth-.013),at(i+1,0,depth-.013),at(i+1,.29,depth-.013),at(i,.29,depth-.013),tint(cream,.67+.14*Math.sin(i*11)));
        if (upper) {
          b.tri(at(i,0,depth+.46),at(i+1,0,depth+.46),[0,start,z(depth+.46)],[.31,.32,.305]);
          if(i%2===1) b.beam([0,start,z(depth+.37)],at(i,0,depth+.37),.046,.069,cream);
          b.beam(at(i,-.91,depth+.33),at(i+1,-.91,depth+.33),.055,.09,cream);
        }
      }
      for(const sign of [-1,1]) {
        box(sign*(4+radius)/2,upper?6.1:floor,z(depth+.225),4-radius,top-(upper?6.1:floor),.45,brick);
        box(sign*(radius+.11),start-.12,z(depth+.12),.35,.12,.38,cream);
      }
    };
    arch(3.18,3.42,1.07,4.08,5.05,false);
    // Mezzanine apron, balustrade and wall behind it.
    box(0,5.04,z(4.79),8,.33,3.0,[.49,.37,.25]);
    box(0,5.04,z(3.30),8,.079,.104,steel);
    box(0,5.32,z(3.30),8,.068,.132,steel);
    box(0,6.28,z(3.32),8,.069,.094,steel);
    box(0,5.46,z(3.32),8,.032,.046,steel);
    for(let i=0;i<16;i++) box(-4+i*.5,5.32,z(3.32),.034,1,.036,steel);
    for(let i=-4;i<4;i+=2) {
      box(i,4.91,z(3.72),.108,.14,.86,steel);
      box(i,4.84,z(4.02),.16,.11,.22,steel);
    }
    box(0,5.31,z(6.1),8,3.7,.24,brick);
    for(const x of [-2.38,2.38]) {
      box(x,5.35,z(5.93),1.16,2.36,.15,wood);
      box(x,5.39,z(5.84),.96,2.24,.06,umber);
    }
    box(0,8.78,z(6),8,.18,.48,cream);
    arch(9,3.45,3.25,6,12.95,true);
    box(0,12.75,z(6),8,.24,.65,cream);
    // Ribbed steel roof frames with a diffusing central skylight.
    const roof = d => 15.8-d*.45;
    for (const [a,d,col] of [[0,2.1,[2,2.25,2.5]],[2.1,6.5,[.54,.422,.298]]]) {
      b.quad([-4,roof(a),z(a)],[4,roof(a),z(a)],[4,roof(d),z(d)],[-4,roof(d),z(d)],col);
      for (let i=0;i<8;i++) b.beam([i-4,roof(a)-.08,z(a)],[i-4,roof(d)-.08,z(d)],.05,.08,steel);
    }
    for (const d of [0,1,2.1,4,5.9]) box(0,roof(d)-.11,z(d),8,.09,.086,steel);
    const rib = t => [-4,8.8+6.3*Math.sin(t),z(5.8*Math.cos(t))];
    for (let j=0;j<14;j++) {
      const a=rib(j*Math.PI/28), c=rib((j+1)*Math.PI/28);
      b.beam(a,c,.11,.13,steel);
      if(j<7) b.beam(c,[-4,roof(3+j*.46)-.18,z(3+j*.46)],.055,.063,steel);
    }
    b.beam([-4,12.82,z(6)],[-4,15.58,center],.14,.14,steel);
    // Four suspended lights and their stems.
    for(const x of [-1.5,1.5]) {
      b.column(x,z(4.74),2.97,5.09,.016,.016,6,steel);
      b.column(x,z(4.74),2.91,3.18,.22,.09,12,wood);
      b.column(x,z(4.74),2.81,2.92,.14,.21,10,opal);
    }
  }
  return b.geometry();
}

// Signs and merchant order adapted from https://www.ferrybuildingmarketplace.com/map/.
// Wider shops also have a second bay identified by its wares.
const east = ['Fog City Flea Trading Post','Book Passage','Books & Gifts','South Passage','Lunette Cambodia','Nopa Fish','Village Market','Imperial Tea Court','Tea & Dim Sum','Wine Bar','Ferry Plaza Wine Merchant','Delica','Ferry Plaza','A16 La Pala','Pizza al Taglio','Acme Bread Company','Fatted Calf','Epicurean Trader','Blue Bottle Coffee','Parachute','North Passage','Arquet','Oysters','Hog Island Oyster Company','Seafood'];
const west = ['Benedetta','Bath & Body','Trading Post','South Plaza','Far West Fungi','Mariposa Baking Company','Recchiutti Confections','Stonehouse California Olive Oil','Bernal Cutlery','Nash Bakes','Tickets','Bay Crossings',null,'El Porteño Empanadas','Obour Foods','Tsar Nicoulai Caviar','Dandelion Chocolate','Heath Ceramics','Miette Patisserie','Humphry Slocombe','The Frenchy Gourmet','Ocean Malasada','Gott’s Roadside','Burgers & Fries','Milkshakes'];
const palette = ['#235554','#652f21','#17516c','#a04828','#26543c','#312c39','#623346'];

// Illustrative specials for the game, without real-world pricing.
const menus = [
  [/Bread|Baking/,'HOUSE LOAF','SOURDOUGH','FOCACCIA','BAGUETTE'],
  [/Delica/,'BENTO','RICE BOWL','MISO SOUP','ONIGIRI'],
  [/Coffee|Parachute/,'ESPRESSO','MACCHIATO','CAPPUCCINO','LATTE'],
  [/A16|Pizza/,'MARGHERITA','FUNGHI','MARINARA','BIANCA'],
  [/Porteño/,'EMPANADAS','CARNE','POLLO','QUESO'],
  [/Fish|Oyster|Seafood/,'LOCAL CATCH','SHELLFISH','CRAB','CHOWDER'],
  [/Tea|Dim Sum/,'OOLONG','PU-ERH','JASMINE','SENCHA'],
  [/Burgers|Roadside/,'BURGER','FRIES','SHAKE','SALAD'],
  [/Bakes|Malasada|Miette/,'CAKES','COOKIES','TARTS','PASTRIES'],
  [/Lunette/,'NOODLES','CURRY','RICE','SOUP'],
  [/Slocombe|Milkshakes/,'VANILLA','COFFEE','CHOCOLATE','MINT'],
];

// A single atlas contains the shop names and merchandise behind the counters.
// No additional image downloads, lights or draw calls per stall.
function lettering() {
  const sheet = document.createElement('canvas');
  sheet.width=2048; sheet.height=2048;
  const ctx=sheet.getContext('2d'), vertices=[], uv=[];
  function plane(id, x,y,z,w,h,axis) {
    for (const [u,v] of [[0,0],[1,0],[1,1],[0,0],[1,1],[0,1]]) {
      const d=w*(u-.5);
      vertices.push(x+d*axis[0],y+v*h,z+d*axis[1]);
      uv.push(((id%4)*512+3+u*506)/2048,1-(Math.floor(id/4)*96+3+(1-v)*90)/2048);
    }
  }
  function label(id, title, x,y,z, width, s) {
    ctx.save();
    ctx.translate(id%4*512,Math.floor(id/4)*96);
    ctx.fillStyle=palette[(id*3)%palette.length]; ctx.fillRect(0,0,512,96);
    ctx.strokeStyle='#f5d592'; ctx.lineWidth=2; ctx.strokeRect(9,8,494,80);
    ctx.fillStyle='#fff7de'; ctx.textAlign='center';
    ctx.font=id%2?'bold 52px Georgia, serif':'bold 43px sans-serif';
    ctx.fillText(id%2 ? title : title.toUpperCase(),256,63,463);
    ctx.restore();
    plane(id,x,y,z,width,width*.18,[-s,0]);
    if (id<50) {
      // Perpendicular blade signs remain legible looking down either aisle.
      const col=id%32, row=Math.floor(id/32);
      ctx.save();
      ctx.translate(col*64+32,1952+row*64);
      ctx.beginPath(); ctx.arc(0,0,30,0,Math.PI*2);
      const accent=palette[(id*3)%palette.length];
      ctx.fillStyle=id%2?accent:'#f9edd8';ctx.fill();
      ctx.strokeStyle='#b48c52';ctx.lineWidth=2;ctx.stroke();
      ctx.font='bold 27px Georgia';ctx.textAlign='center';
      ctx.fillStyle=id%2?'#fffae9':accent;
      const monogram=title.split(' ').slice(0,2).map(word=>word.charAt(0)).join('');
      ctx.fillText(monogram,0,9,43);
      ctx.restore();
      for(const dir of [-1,1]) {
        for(const [u,v] of [[0,0],[1,0],[1,1],[0,0],[1,1],[0,1]]) {
          vertices.push(x+s*3.65+dir*.059,2.49+v*.82,z-s*1.07-dir*(u-.5)*.82);
          uv.push((col+u)/32,(1-row+v)/32);
        }
      }
    }
  }
  function shelf(id, x,y,z,w,h,axis) {
    const row=64+id%16;
    plane(row,x,y,z,w,h,axis);
  }
  for (let id=64;id<80;id++) {
    ctx.save();
    ctx.translate(id%4*512,Math.floor(id/4)*96);
    ctx.fillStyle='#281b15';ctx.fillRect(0,0,512,96);
    const colors=['#ce933d','#9c441f','#ecd7a4','#d1b797','#f8ebcf','#bd8061','#8f9e7d','#a28a4b'];
    const family=Math.floor((id-64)/4);
    // Mixed heights and occasional gaps keep groups of products readable.
    for(let i=0;i<20;i++) {
      const group=(Math.floor(i/4)+id*3)%7;
      if ((id*7+i)%11<2 || (group===3 && i%4===1)) continue;
      const x=i*25+8, h=34+39*Math.abs(Math.sin(i*1.97+id));
      const shade=colors[(Math.floor(i/3)+i%2+id)%8];
      const g=ctx.createLinearGradient(x,0,x+22,0);
      g.addColorStop(0,'#2e180cbd');g.addColorStop(.38,'#fff1bd45');g.addColorStop(1,'#231a19b8');
      if (family===1 || family===2) {
        const fruit=family===2;
        const palette = fruit ? ['#932b22','#977e29','#758034','#bd7321','#80402e','#b17329'] : ['#be8f59','#ad703e','#874513'];
        const color=palette[(id+Math.floor(i/8))%palette.length];
        ctx.fillStyle=color;
        ctx.beginPath();
        ctx.ellipse(x+11,fruit?56+6*Math.sin(id+i):52,fruit?15:12,fruit?16:h*.48,fruit ? .2 : .27,0,Math.PI*2);
        ctx.fill();
        ctx.fillStyle=g;ctx.fill();
        ctx.fillStyle='#f5bf6999';
        for(let k=0;k<(fruit?1:3);k++) ctx.fillRect(x+10-k*2,39+9*k,9,3);
        ctx.fillStyle='#996431';ctx.fillRect(x-5,67,31,14);
        continue;
      }
      if(group===0 || group===2 || group===6) {
        // Stacked tea tins and broad packages interrupt the bottle silhouettes.
        const rows=group===2 ? 3 : 2;
        if(i%4===1 || i%4===3) continue;
        for (let j=0;j<rows;j++) {
          const y=84-23*(j+1);
          ctx.fillStyle=colors[(j+group+id)%8];ctx.fillRect(x,y,43,21);
          ctx.fillStyle='#472514';ctx.fillRect(x+4,y+5,35,10);
          ctx.fillStyle='#ecd396';ctx.fillRect(x+13,y+8,17,3);
        }
        continue;
      }
      ctx.fillStyle=family===0?'#33503a':shade;
      if (family===0) ctx.fillRect(x+7,58-h,8,27);
      const w=family===0 ? 19 : 24;
      ctx.fillRect(x,84-h,w,h);
      ctx.fillStyle=id%2?'#422113':'#e5d0a4'; ctx.fillRect(x+2,93-h,w-4,h*.43);
      ctx.fillStyle=shade; ctx.fillRect(x+4,97-h,w-8,4);
      ctx.fillStyle=g;ctx.fillRect(x,84-h,w,h);
      ctx.fillStyle='#fff0cea3';ctx.fillRect(x+3,88-h,2,8);
    }
    const shading=ctx.createLinearGradient(0,0,0,96);
    shading.addColorStop(0,'#110c09df');shading.addColorStop(.6,'#130b0822');
    shading.addColorStop(1,'#20120ecc');
    ctx.fillStyle=shading;ctx.fillRect(0,0,512,96);
    ctx.fillStyle='#835131';ctx.fillRect(0,84,512,7);
    ctx.restore();
  }
  function menu(x,z,s,items) {
    const id=53+items;
    ctx.save();
    ctx.translate(id%4*512,Math.floor(id/4)*96);
    ctx.fillStyle='#182320';ctx.fillRect(0,0,512,96);
    ctx.textAlign='center';ctx.font='bold 17px Georgia';
    const [, ...names]=menus[items];
    for(let i=0;i<4;i++) {
      ctx.fillStyle='#efe1c0';ctx.fillText(names[i],64+i*128,41,110);
      ctx.fillStyle='#d4b386'; ctx.fillText('✦',64+i*128,69);
    }
    ctx.restore();
    plane(id,x,1.61,z,4.68,.91,[-s,0]);
  }
  function finish() {
    const labels=new T.BufferGeometry();
    labels.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
    labels.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    const map=new T.CanvasTexture(sheet);
    map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
    return new T.Mesh(labels,new T.MeshBasicMaterial({map,alphaTest:.5}));
  }
  return {label,shelf,menu,finish};
}

export function addNave(hall) {
  const span = new T.InstancedMesh(section(),material(),lastBay*2+1);
  const b = new Builder(), ink = typeof document !== 'undefined' ? lettering() : null;
  const box = (x,y,z,w,h,d,c) => b.box(x,y,z,w,h,d,0,c);
  // Slab and clerestory windows across the ends of the nave.
  box(0,0,center,200,floor,11,concrete);
  for (const s of [-1,1]) {
    box(s*(end+.09),.15,center,.18,15.9,13,brick);
    box(s*(end-.01),.3,center,.06,11.65,7.2,[1.42,1.56,1.75]);
    for(let i=-3;i<=3;i++) box(s*(end-.04),.3,center+i, .13,11.65,.08,steel);
    for(let i=0;i<7;i++) box(s*(end-.04),.3+i*1.92,center,.13,.11,7.2,steel);
    for(const x of [-36,36]) {
      if (s===1) box(x,5.03,center,2.52,.36,6.68,brick);
      box(x+s*1.23,6.3,center,.08,.08,6.68,steel);
      for(let z=-3;z<=3;z+=.5) box(x+s*1.23,5.3,center+z,.05,1,.045,steel);
    }
  }
  for(let i=0;i<2*lastBay+1;i++) {
    const x=(i-lastBay)*pitch;
    span.setMatrixAt(i,new T.Matrix4().makeTranslation(x,0,0));
    for (const s of [-1,1]) {
      const name = (s===1 ? east : west)[i];
      if (!name) continue;
      const id=i+(s===1 ? 25 : 0), z=d=>center+s*d;
      const market = /Ferry Plaza$|Trader|Village|Fungi|Foods/.test(name);
      const menu = menus.findIndex(v=>v[0].test(name));
      const stock = market ? 8 : /Wine|Stonehouse/.test(name) ? 0 : 12;
      const finish = [umber,wood,[.055,.115,.116],[.22,.097,.04],[.45,.347,.225]][id%5];
      // Recessed shelving and dark folded grille against each brick reveal.
      box(x,.17,z(6.45),8,5,.18,umber);
      box(x,.17,z(5.39),8,.04,3,wood);
      box(x,4.51,z(5.46),7,.08,2.28,finish);
      for (const side of [-1,1]) {
        box(x+side*3.51,.17,z(5.46),.18,4.5,2.15,steel);
        for(let f=0;f<4;f++) box(x+side*(3.33-.051*f),floor,z(4.47),.04,2.99,.31,steel);
      }
      if(menu>=0) {
        box(x,1.54,z(6.14),4.8,1.04,.15,wood);
        ink?.menu(x,z(6.055),s,menu);
        box(x,1.07,z(6.02),6,.26,.54,finish);
      } else for(let row=0;row<4;row++) {
        const y=1.04+row*.435;
        box(x,y,z(6.04),6.22,.047,.57,wood);
        for (const a of [-1,1]) ink?.shelf(stock+(id+row+(a+1))%4,x+a*1.54,y+.047,z(5.95),3.04,.388,[-s,0]);
      }
      if(menu<0) for(let j=-2;j<=2;j++) box(x+j*1.55,1,z(6.08),.059,1.83,.62,finish);
      box(x,2.85,z(6.18),6.27,.045,.34,opal);
      for (let n=-2;n<=2;n++) box(x+n*1.23,2.84,z(5.92),.095,.058,.12,opal);
      const w = Math.min(5.45,Math.max(2.55,name.length*.235));
      box(x,3.13,z(4.52),w+.06,w*.18+.06,.085,steel);
      ink?.label(id,name,x,3.16,z(4.465),w,s);
      box(x+s*3.65,3.43,z(3.58),.067,.062,1.19,steel);
      box(x+s*3.65,3.26,z(3.395),.065,.18,.065,steel);
      // Front counter is flush with the walking boundary.
      box(x,floor,z(4.54),6.56,.868,.9,finish);
      box(x,1.048,z(4.51),6.61,.083,1.02,id%3?cream:wood);
      box(x,.22,z(4.08),6.59,.105,.051,steel);
      for(let j=-3;j<=3;j++) {
        box(x+j*.89,.41,z(4.068),.81,.48,.067,tint(finish,1.2));
        if (!j || (j+id)%5===0) continue;
        const u=x+j*.89;
        if(market) {
          box(u,1.13,z(4.44),.84,.094,.65,umber);
          for(const side of [-1,1]) box(u+.411*side,1.18,z(4.44),.028,.13,.65,wood);
          for(const edge of [-1,1]) box(u,1.22,z(4.44+.31*edge),.84,.092,.025,[.34,.199,.086]);
          for(let k=-1;k<=1;k++) for(let row=-1;row<=1;row++) {
            const base = [[.343,.034,.016],[.182,.208,.045],[.52,.188,.028]][Math.abs(j)%3];
            const phase = Math.sin(k*4.1+row*9.4+j*2.25);
            const r=.091+.012*phase;
            const fx=u+k*.22+.016*phase, fz=z(4.44+row*.195);
            const col=tint(base,.85+.15*phase);
            // Warm light on the crown, dark occlusion at contact with the tray.
            b.column(fx,fz,1.219,1.219+r,.037,r,7,tint(col,.38),false);
            b.column(fx,fz,1.219+r,1.219+1.64*r,r,.77*r,7,col,false);
            b.column(fx,fz,1.219+1.64*r,1.219+1.9*r,.77*r,.034,7,tint(col,1.23));
          }
        } else if (menu===3) {
          box(u,1.13,z(4.44),.79,.042,.63,wood);
          b.column(u,z(4.42),1.17,1.214,.247,.265,16,[.61,.284,.10]);
          b.column(u,z(4.42),1.214,1.219,.233,.233,16,[.64,.10,.045]);
          for(let k=0;k<6;k++) {
            b.column(u+.16*Math.sin(k),z(4.42+.16*Math.cos(k)),1.219,1.227,.055,.05,5,cream);
          }
        } else if (menu===2 || menu===6) {
          box(u,1.13,z(4.44),.59,.31,.46,steel);
          b.column(u,z(4.42),1.44,1.70,.115,.15,10,cream);
        } else if (menu>=0) {
          const baked = menu===0 || menu===4 || menu===8;
          box(u,1.13,z(4.44),.79,.056,.6,wood);
          for(let k=-1;k<=1;k++) {
            const col = baked ? [.67,.305,.074] : cream;
            b.column(u+k*.235,z(4.42),1.18,1.30,.079,.11,9,col);
            b.column(u+k*.235,z(4.42),1.30,1.36,.11,.061,9,baked?col:steel);
          }
        } else {
          box(u,1.13,z(4.44),.79,.056,.6,wood);
          ink?.shelf(stock+(j+4)%4,u,1.186,z(4.30),.79,.27,[-s,0]);
        }
      }
    }
  }
  // Extend the cross-aisle under the tower. Both sides have timber shelving.
  const start = 10.18, stop = near - 1.5;
  box(0,0,(start+stop)/2,5.48,floor,stop-start,concrete);
  box(0,5.05,16.62,6.88,.21,12.76,cream);
  for(const s of [-1,1]) {
    box(s*3.68,.17,9.7,2.06,5,.18,brick);
    box(s*3.23,.17,16.32,.17,5,13.4,brick);
    box(s*2.95,.17,16.31,.60,1.01,13.45,wood);
    box(s*2.96,1.18,16.31,.62,.069,13.45,cream);
    box(s*2.98,3.1,16.31,.66,1.99,13.45,brick);
    for(let i=0;i<4;i++) {
      const z=11.3+i*3.27;
      for(let row=0;row<4;row++) {
        const y=1.25+.46*row;
        box(s*2.98,y,z,.56,.039,3.3,wood);
        ink?.shelf(4*((i+s+1+(row===2?1:0))%4)+row,s*2.89,y+.04,z,3.26,.42,[0,s]);
      }
      box(s*2.97,1.17,z-1.64,.61,2.08,.084,steel);
      box(s*2.83,2.99,z,.035,.037,3.2,opal);
    }
  }
  // The wayfinding is visible in both directions, above head level.
  box(0,3.38,18.15,5.3,.91,.16,steel);
  ink?.label(50,'← NORTH   •   MARKET   •   SOUTH →',0,3.40,18.06,4.8,1);
  ink?.label(51,'The Embarcadero',0,3.4,18.24,4.8,-1);
  ink?.label(52,'Marketplace',0,3.25,23.59,3.65,-1);
  box(0,3.20,23.52,3.77,.76,.11,steel);
  ink?.label(52,'Marketplace',0,3.25,23.45,3.65,1);
  // The full market sits inside an opaque shell. Retain the produce lobby
  // through the doorway at street distance, but drop the hidden aisle beyond
  // the farthest corner of the walkable rooms. One LOD, no per-bay updates.
  const aisle = new T.Group(), lod = new T.LOD();
  aisle.add(span,new T.Mesh(b.geometry(),material()));
  if (ink) aisle.add(ink.finish());
  lod.name='Market arcade';
  lod.addLevel(aisle,0);
  lod.addLevel(new T.Group(),126);
  hall.add(lod);
}
