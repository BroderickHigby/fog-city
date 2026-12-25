// The west portico has five bays. Trade the centre bay's forced-perspective
// interior (assets/blender/lib/ferry_west_portico.py) for a full-size market.
// Coordinates are metres in the authored, tower-centred glTF frame.
import * as T from 'three';
import { addNave, marketLight } from './ferry-hall-nave.js';
import { crossAisle, frontLobby, near } from './ferry-hall-plan.mjs';
import { passage } from './ferry-passage.js';
import { Builder } from './models.js';

export function openCentralBay(mesh) {
  const geometry = mesh.geometry, index = geometry.index, p = geometry.attributes.position;
  if (!index) return;
  // Only the insert and the centre stile/pulls lie entirely within these boxes.
  // Keep both side jambs, the flanking doors, the transom and its cross bar.
  function inside(i) {
    const x = Math.abs(p.getX(i)), y = p.getY(i), z = p.getZ(i);
    // A paired window and the pier between them occupy the back-plaza exit.
    if (z >= 50.30 && z <= 51.05 && x <= 6 && y <= 4.101) return true;
    if (mesh.material.name==='ferry_glass_palette' && z>=50.35 && z<=50.37 && x<=4.54 && y<=5.66) return true;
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

// A small plan of the playable concourse. The directory faces the aisle;
// the northern end is to the left when entering from the Embarcadero.
function directory(ctx) {
  ctx.save();
  ctx.translate(0,512);
  ctx.fillStyle='#efe2c7'; ctx.fillRect(0,0,1024,512);
  ctx.strokeStyle='#a87a41'; ctx.lineWidth=3; ctx.strokeRect(18,18,988,476);
  ctx.textAlign='center'; ctx.fillStyle='#213c39';
  ctx.font='bold 43px Georgia,serif';ctx.fillText('FERRY BUILDING',512,83);
  ctx.font='bold 20px sans-serif';ctx.fillText('M A R K E T P L A C E',512,120);
  ctx.fillText('B A C K   P L A Z A',512,173);
  ctx.fillText('NORTH',104,274);ctx.fillText('SOUTH',920,274);
  // One block per shop bay with the tower passage open in the middle.
  for(let j=-12;j<=12;j++) {
    if(!j) continue;
    for(const y of [195,288]) {
      ctx.fillStyle=['#456460','#708a7c','#996140'][Math.abs(j)%3];
      ctx.fillRect(499+27*j,y,24,49);
    }
  }
  ctx.fillStyle='#ae4925';ctx.beginPath();ctx.arc(512,327,10,0,2*Math.PI);ctx.fill();
  ctx.font='bold 16px sans-serif';ctx.fillText('YOU ARE HERE',512,368);
  ctx.fillStyle='#213c39';ctx.font='25px Georgia,serif';
  ctx.fillText('THE EMBARCADERO',512,437);
  ctx.restore();
}

export function marketHall({ deferNave = false } = {}) {
  const b = new Builder();
  passage(b);
  b.box(0,3.24,1.4,4.1,1.08,.12,0,[.38,.244,.092]);
  const panels=[-1,1].map(side=>({
    side, z:frontLobby+(side===1?1.5:2.5)*(near-frontLobby)/4,
  }));
  for(const {side,z} of panels) {
    b.box(side*(crossAisle-.055),1.19,z,.096,1.12,2.16,0,[.075,.053,.035]);
    b.box(side*(crossAisle-.109),1.214,z,.025,1.072,2.11,0,[.43,.266,.109]);
  }
  const hall = new T.Mesh(b.geometry(),new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide}));
  hall.name='Ferry market hall';
  hall.material.defines = { FC_TOWER_PASSAGE: 1 };
  hall.material.onBeforeCompile = marketLight;
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width=1024; canvas.height=1024;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#123733'; ctx.fillRect(0,0,1024,512);
    ctx.fillStyle='#f5dfae'; ctx.textAlign='center';
    ctx.font='48px Georgia, serif'; ctx.fillText('F E R R Y   B U I L D I N G',512,75);
    ctx.font='bold 92px Georgia, serif'; ctx.fillText('MARKETPLACE',512,183,960);
    ctx.fillStyle='#fff3d4';
    ctx.font='bold 114px sans-serif'; ctx.fillText('EXIT',512,376);
    ctx.font='bold 65px Georgia, serif'; ctx.fillText('THE EMBARCADERO',512,464);
    directory(ctx);
    const map=new T.CanvasTexture(canvas);
    map.anisotropy=4;
    map.colorSpace=T.SRGBColorSpace;
    const material=new T.MeshBasicMaterial({map});
    // Inside, the transom stiles frame the central three metres of the board.
    for (const outside of [false,true]) {
      const geometry = new T.PlaneGeometry(outside ? 4 : 2.98,1);
      const uv = geometry.attributes.uv;
      for (let i=0;i<uv.count;i++) uv.setY(i,uv.getY(i)*.25+(outside ? .75 : .5));
      const sign = new T.Mesh(geometry,material);
      sign.position.set(0,3.78,outside ? 1.33 : 1.69);
      if (outside) sign.rotation.y=Math.PI;
      hall.add(sign);
    }
    for(const {side,z} of panels) {
      const geometry=new T.PlaneGeometry(2.04,1.02);
      const uv=geometry.attributes.uv;
      for(let i=0;i<uv.count;i++) uv.setY(i,.5*uv.getY(i));
      const sign=new T.Mesh(geometry,material);
      sign.position.set(side*(crossAisle-.126),1.75,z);
      sign.rotation.y=-side*Math.PI/2;
      hall.add(sign);
    }
  }
  if (!deferNave) addNave(hall);
  return hall;
}

/** The hall's openings in the shell: its central bay, and glass one can see through. */
export function openShell(model) {
  model.getObjectByName('building')?.traverse(mesh => {
    if (!mesh.isMesh) return;
    const name = mesh.material.name;
    if (name === 'ferry_glass_palette') officeGlass(mesh);
    if (['ferry_finish_palette','west_portico_sheltered_stone','light_office_glass.002',
      'sandstone','sandstone_shade','sandstone_trim','ferry_glass_palette'].includes(name)) openCentralBay(mesh);
  });
}

export function addFerryHall(model, hall = marketHall()) {
  openShell(model);
  model.add(hall);
  return hall;
}
