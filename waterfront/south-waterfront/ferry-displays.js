// Seven closed bays south of the open produce arcade. Their glazing, reveals
// and bronze transoms are part of ferry_building.py. The visitor displays
// are original scenery, illustrated with the game's own postcard cameras.
import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import { Builder } from './models.js';

const views = [
  ['BAY BRIDGE', new URL('../menu-postcards/stills/bay-bridge-under.webp', import.meta.url)],
  ['FERRY BUILDING', new URL('../menu-postcards/stills/ferry-front-night.webp', import.meta.url)],
  ['NORTH BEACH', new URL('../menu-postcards/stills/coit-north-beach.webp', import.meta.url)],
  ['HYDE STREET', new URL('../menu-postcards/stills/hyde-turnaround.webp', import.meta.url)],
  ['ALCATRAZ', new URL('../menu-postcards/stills/alcatraz-headlands.webp', import.meta.url)],
  ['PALACE OF FINE ARTS', new URL('../menu-postcards/stills/palace-fine-arts.webp', import.meta.url)],
  ['GOLDEN GATE', new URL('../menu-postcards/stills/crissy-to-bridge.webp', import.meta.url)],
];
const bronze = [.063,.049,.034], linen = [.48,.44,.37], light = [2.8,2.26,1.6];

function displayMap() {
  const sheet = document.createElement('canvas');
  sheet.width = 512;
  sheet.height = 2048;
  const ctx = sheet.getContext('2d');
  const map = new T.CanvasTexture(sheet);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = roleAnisotropy('sign',4);
  const loader = new T.ImageLoader();
  views.forEach(([title,url],i) => {
    const y = i*288;
    ctx.fillStyle = '#153239'; ctx.fillRect(0, y, 512, 288);
    ctx.fillStyle = '#fff2d2'; ctx.textAlign = 'center';
    ctx.font = 'bold 26px Georgia, serif'; ctx.fillText(title, 256, y+246);
    ctx.font = '13px system-ui'; ctx.fillText('S A N   F R A N C I S C O     •     0'+(i+1), 256, y+273);
    loader.load(url.href, image => {
      ctx.drawImage(image, 0, 0, image.width, image.height*.82, 8, y+7, 496, 207);
      map.needsUpdate = true;
    });
  });
  return map;
}

export function southDisplays() {
  const b = new Builder(), positions = [], uv = [];
  const pitch = (93.58 - 22.52) / 12;
  for (let i=0; i<views.length; i++) {
    const x = -93.58 + (i+.5)*pitch;
    const box = (dx,y,z,w,h,d,c) => b.box(x+dx,y,z,w,h,d,0,c);
    // The display is set back under the arch, well behind the collision line.
    box(0,.12,5.96,3.82,.39,.38,bronze);
    box(0,.51,5.96,3.86,.07,.42,linen);
    box(0,.58,5.96,3.76,2.05,.16,bronze);
    box(0,.65,5.85,3.61,1.91,.08,linen);
    for (const [u,v] of [[0,0],[1,0],[1,1],[0,0],[1,1],[0,1]]) {
      positions.push(x+(u-.5)*3.14,.72+v*1.76,5.80);
      uv.push(.996-.992*u,1-(i*288+2+284*(1-v))/2048);
    }
    for(const side of [-1,1]) {
      box(side*1.91,.12,5.65,.08,3.54,.1,bronze);
      box(side*1.79,2.68,5.98,.04,.94,.04,linen);
    }
    box(0,3.67,5.64,3.9,.09,.12,bronze);
    b.column(x,4.14,4.2,5.7,.025,.025,6,bronze);
    b.column(x,4.14,4.12,4.32,.33,.07,16,bronze);
    b.column(x,4.14,4.07,4.12,.23,.25,16,light);
  }
  const frame = new T.Mesh(b.geometry(), new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide}));
  frame.name = 'Ferry Building · south displays';
  if (typeof document !== 'undefined') {
    const prints = new T.BufferGeometry();
    prints.setAttribute('position', new T.Float32BufferAttribute(positions,3));
    prints.setAttribute('uv', new T.Float32BufferAttribute(uv,2));
    frame.add(new T.Mesh(prints,new T.MeshBasicMaterial({map:displayMap(),side:T.DoubleSide})));
  }
  return frame;
}
