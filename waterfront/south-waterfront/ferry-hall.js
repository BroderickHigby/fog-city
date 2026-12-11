// The west portico has five bays. Trade the centre bay's forced-perspective
// interior (assets/blender/lib/ferry_west_portico.py) for a full-size market.
// Coordinates are metres in the authored, tower-centred glTF frame.
import * as T from 'three';
import { addNave } from './ferry-hall-nave.js';
import { Builder } from './models.js';

export function openCentralBay(mesh) {
  const geometry = mesh.geometry, index = geometry.index, p = geometry.attributes.position;
  if (!index) return;
  // Only the insert and the centre stile/pulls lie entirely within these boxes.
  // Keep both side jambs, the flanking doors, the transom and its cross bar.
  function inside(i) {
    const x = Math.abs(p.getX(i)), y = p.getY(i), z = p.getZ(i);
    return x < 4.1 && z >= 1.675 && z <= 8.89 && y < 4.55 ||
      x < .26 && z >= 1.43 && z < 1.65 && y < 4.39;
  }
  const kept = [];
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i), b = index.getX(i + 1), c = index.getX(i + 2);
    if (!(inside(a) && inside(b) && inside(c))) kept.push(a, b, c);
  }
  if (kept.length === index.count) return;
  // Registry instances share their buffers. Substitute only this instance's index.
  const local = new T.BufferGeometry();
  for (const [key, attr] of Object.entries(geometry.attributes)) local.setAttribute(key, attr);
  local.setIndex(kept);
  mesh.geometry = local;
}

// Daylight scattered back through the office glazing. The authored palette
// also holds the market bottles and skylights, so isolate vertical upper panes.
function officeGlass(mesh) {
  const material = mesh.material.clone();
  material.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 ferryLocal;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nferryLocal = position;');
    shader.fragmentShader = 'varying vec3 ferryLocal;\n' + shader.fragmentShader.replace(
      '#include <opaque_fragment>', `
        #ifdef RE_IndirectDiffuse
        if (ferryLocal.y < 16.0 && ((ferryLocal.y > 5.0 && ferryLocal.z < 6.0) || ferryLocal.x < -99.0)) {
          float bay = floor(((ferryLocal.x < -99.0 ? ferryLocal.z : abs(ferryLocal.x)) - 22.52) / 5.922);
          float variation = fract(sin(bay * 16.7) * 12.35);
          float sky = smoothstep(6.8, 15.5, ferryLocal.y);
          outgoingLight += vec3(.072, .119, .157) * (.28 + .72 * sky + .24 * variation) * min(1., .11 + length(irradiance));
        }
        #endif
        #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => 'fc-ferry-office-glass-v2';
  mesh.material = material;
}

// Each fixture illuminates its own section. This uses the authored metre
// coordinates and keeps the outdoor light count independent of the hall.
function interiorLight(shader) {
  shader.vertexShader = 'varying vec3 hallPoint;\n' + shader.vertexShader.replace(
    '#include <begin_vertex>', '#include <begin_vertex>\nhallPoint = position;');
  shader.fragmentShader = 'varying vec3 hallPoint;\n' + shader.fragmentShader.replace(
    '#include <color_fragment>', `#include <color_fragment>
    vec3 p = vec3(abs(hallPoint.x), hallPoint.y, hallPoint.z);
    float lamp = clamp(floor((p.z - 2.5) / 3.),0.,6.) * 3. + 4.;
    vec3 delta = p - vec3(1.43, 3.22, lamp);
    float bounce = 1. / (1. + dot(delta,delta));
    float contact = abs(p.y-.18);
    float shade = mix(.62,1.,smoothstep(0.,.38,contact));
    if(p.y<.2) {
      vec2 d = max(vec2(2.75-p.x,abs(p.z-6.85)-2.7),0.);
      shade = .44 + .56 * smoothstep(0.,.65,length(d));
    }
    if (p.x>4.1 && p.y>1.5 && p.y<3.2)
      shade *= .48 + .52 * smoothstep(.0,.17,mod(p.y - 1.575,.55));
    diffuseColor.rgb *= shade * (vec3(.54,.53,.5) + vec3(2.36,1.92,1.45) * bounce);
    `);
}

export function marketHall() {
  const b = new Builder();
  const wood = [.27,.116,.047], dark = [.037,.059,.056], brass = [.60,.39,.145];
  const stone = [.65,.55,.40], cream = [.94,.82,.60], green = [.05,.18,.16];
  const box = (x,y,z,w,h,d,c) => b.box(x,y,z,w,h,d,0,c);
  // Enclosure. The existing side reveals end at 3.03 and the sill is 18 cm up.
  box(0,.05,6.68,9.12,.116,10, dark);
  box(0,5.14,6.68,9.4,.2,10, stone);

  const cards = [];
  const produce = [
    ['Lemons', '2.25', [.95,.71,.03]], ['Pears', '3.25', [.45,.63,.05]],
    ['Oranges', '2.75', [.95,.21,.008]], ['Limes', '1.75', [.19,.48,.03]],
    ['Apples', '3.50', [.72,.036,.018]], ['Plums', '4.25', [.28,.02,.10]],
    ['Peaches','3.95', [.96,.29,.10]], ['Tomatoes','2.95',[.96,.055,.012]],
  ];
  for (const side of [-1,1]) {
    box(side*4.65,.16,7.36,.2,5,8.7,stone);
    box(side*2.30,.18,1.575,1.45,2.93,.03,[.07,.125,.16]);
    box(side*2.30,.18,1.55,1.45,.29,.08,dark);
    for (const y of [1.11,2.62]) box(side*2.30,y,1.55,1.45,.06,.08,brass);
    // Suspended beams, wainscot, deep skirting.
    box(side*4.44,.18,7.36,.22,1.27,8.7,green);
    box(side*4.41,1.44,7.36,.28,.05,8.7,brass);
    box(side*4.40,.18,7.36,.3,.14,8.7,dark);
    box(side*2.64,4.9,7.36,.17,.24,8.7,dark);
    // Two oak market counters, inset panels, marble tops and brass kick rails.
    box(side*3.62,.18,6.85,1.7,.93,5.36,wood);
    box(side*3.6,1.11,6.85,1.9,.11,5.5,cream);
    box(side*2.74,.22,6.85,.08,.11,5.36,brass);
    for (let i=0; i<7; i++) {
      const z = 4.56 + i*.76;
      box(side*2.75,.37,z,.06,.64,.70,[.135,.054,.022]);
      box(side*2.73,.42,z,.05,.54,.6,wood);
    }
    // Produce bins, one stall for citrus, the other for apples.
    for (let row=0; row<4; row++) {
      const z = 4.98 + row*1.24;
      box(side*3.4,1.22,z,1.05,.09,1.08,wood);
      for (const edge of [-1,1]) {
        box(side*3.4,1.3,z+edge*.51,1.05,.135,.045,stone);
        box(side*3.4+edge*.50,1.3,z,.05,.135,.99,stone);
      }
      const id = row + (side < 0 ? 4 : 0);
      cards.push({side,z,id});
      box(side*2.865,1.33,z,.028,.18,.36,dark);
      for (let j=0;j<16;j++) {
        if ((id*7+j*11)%13===2) continue;
        const x = side*3.4 + (j%4-1.5)*.222;
        const depth = z + (Math.floor(j/4)-1.5)*.222;
        const r = .085 + .014*Math.sin(j*5+row);
        const fruit = produce[id][2].map(v=>v*(.83+.17*Math.sin(j*3.8+row)));
        b.column(x,depth,1.31,1.405,.06,r,7,fruit,false);
        b.column(x,depth,1.405,id===1?1.53:1.47,r,.038,7,fruit);
        if (id===4 || id===1) b.column(x,depth,1.46,id===1?1.56:1.5,.008,.005,4,wood);
      }
    }
    // Recessed shelves in the wall behind each counter.
    box(side*4.49,1.5,6.85,.15,1.7,5.5,dark);
    for (let row=0;row<3;row++) {
      const y=1.52+row*.55;
      box(side*4.34,y,6.85,.39,.055,5.5,wood);
      for (let i=0;i<21;i++) {
        const display=(row+side+Math.floor(i/4)+2)%5;
        const z=4.36+i*.248, x=side*4.29;
        if (display===0 || display===2) {
          // A stack of boxes and a paper packet between the preserves.
          if(i%4===3) continue;
          const count=1+(i+row)%3;
          for(let k=0;k<count;k++) {
            const top=y+.055+k*.125;
            box(x,top,z,.214,.118,.218,display ? stone : green);
            box(x-side*.11,top+.017,z,.007,.08,.112,display ? green : cream);
          }
          continue;
        }
        if (display===4 && i%4===2) continue;
        const height=.32+.055*Math.sin(row*8+i*1.5+side);
        const jar = (i+row)%5 < 2 ? green : [.4,.18,.055];
        b.column(x,z,y+.055,y+height,.086,.086,6,jar);
        b.column(x,z,y+.13,y+.25,.089,.089,6,(i+row)%3 ? cream : brass,false);
        b.column(x,z,y+height,y+height+.04,.082,.082,6,brass);
      }
    }
  }
  // Porcelain floor, dark border inlay and softer pools beneath the pendants.
  for (let i=0;i<18;i++) for (let j=0;j<17;j++) {
    const x=(i-8.5)*.506,z=1.93+j*.5;
    const gain = .61 + .13*Math.cos((z-4)*2.1) + .035*Math.sin(i*9+j*7) - .04*Math.abs(x);
    const tile = Math.abs(x)>1.8 && Math.abs(x)<2.35 ? green : [.285,.275,.249];
    b.quad([x-.25,.18,z-.247],[x-.25,.18,z+.247],[x+.25,.18,z+.247],[x+.25,.18,z-.247],tile.map(c=>c*gain));
  }
  for (const z of [4,7,10,13,16,19,22]) {
    box(0,4.72,z,9.1,.31,.20,dark);
    box(0,4.72,z,9.1,.045,.23,brass);
    for (const x of [-1.43,1.43]) {
      b.column(x,z,3.61,4.72,.016,.016,8,brass);
      b.column(x,z,3.62,3.79,.091,.07,12,brass);
      for (let j=0;j<8;j++) {
        const a = j*Math.PI/8, b1 = (j+1)*Math.PI/8;
        b.column(x,z,3.42-.23*Math.cos(a),3.42-.23*Math.cos(b1),
          .23*Math.sin(a),.23*Math.sin(b1),14,[3.9,3.57,2.97],false);
      }
    }
  }
  box(0,3.24,1.4,4.1,1.08,.12,brass);

  // Bake directional falloff into the warm ambient light in the room. One
  // opaque draw even on devices without a shadow map or environment texture.
  for(let i=0;i<b.c.length;i+=3) {
    const gain = .72+.24*b.n[i+1]-.075*b.n[i+2]+.085*b.n[i];
    b.c[i]*=gain; b.c[i+1]*=gain; b.c[i+2]*=gain;
  }
  const hall = new T.Mesh(b.geometry(),new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide}));
  hall.name='Ferry market hall';
  hall.material.onBeforeCompile = interiorLight;
  if (typeof document !== 'undefined') {
    const sheet = document.createElement('canvas');
    sheet.width=256; sheet.height=1024;
    const ink=sheet.getContext('2d');
    ink.fillStyle='#171f1e'; ink.fillRect(0,0,256,1024);
    ink.textAlign='center'; ink.fillStyle='#fff5da';
    const labels=new T.BufferGeometry(), vertices=[], uv=[];
    for(const {side,z,id} of cards) {
      const [label,price]=produce[id];
      ink.font='bold 42px Georgia, serif'; ink.fillText(label,128,id*128+54);
      ink.font='32px sans-serif'; ink.fillText('$'+price+' / lb',128,id*128+100);
      for(const [u,v] of [[0,0],[1,0],[1,1],[0,0],[1,1],[0,1]]) {
        vertices.push(side*2.849,1.33+v*.18,z+side*(u-.5)*.36);
        uv.push(u,1-(id+1-v)/8);
      }
    }
    labels.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
    labels.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    const chalk = new T.CanvasTexture(sheet); chalk.colorSpace=T.SRGBColorSpace;
    hall.add(new T.Mesh(labels,new T.MeshBasicMaterial({map:chalk,side:T.DoubleSide})));
    const canvas = document.createElement('canvas');
    canvas.width=1024; canvas.height=512;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#123733'; ctx.fillRect(0,0,1024,512);
    ctx.fillStyle='#f5dfae'; ctx.textAlign='center';
    ctx.font='48px Georgia, serif'; ctx.fillText('F E R R Y   B U I L D I N G',512,75);
    ctx.font='bold 92px Georgia, serif'; ctx.fillText('MARKETPLACE',512,183,960);
    ctx.fillStyle='#fff3d4';
    ctx.font='bold 114px sans-serif'; ctx.fillText('EXIT',512,376);
    ctx.font='bold 65px Georgia, serif'; ctx.fillText('THE EMBARCADERO',512,464);
    const map=new T.CanvasTexture(canvas);
    map.colorSpace=T.SRGBColorSpace;
    const material=new T.MeshBasicMaterial({map});
    // Inside, the transom stiles frame the central three metres of the board.
    for (const outside of [false,true]) {
      const geometry = new T.PlaneGeometry(outside ? 4 : 2.98,1);
      const uv = geometry.attributes.uv;
      for (let i=0;i<uv.count;i++) uv.setY(i,uv.getY(i)*.5+(outside ? .5 : 0));
      const sign = new T.Mesh(geometry,material);
      sign.position.set(0,3.78,outside ? 1.33 : 1.69);
      if (outside) sign.rotation.y=Math.PI;
      hall.add(sign);
    }
  }
  addNave(hall);
  return hall;
}

export function addFerryHall(model, hall = marketHall()) {
  model.getObjectByName('building')?.traverse(mesh => {
    if (!mesh.isMesh) return;
    const name = mesh.material.name;
    if (name === 'ferry_glass_palette') officeGlass(mesh);
    if (['ferry_finish_palette','west_portico_sheltered_stone','light_office_glass.002'].includes(name)) openCentralBay(mesh);
  });
  model.add(hall);
  return hall;
}
