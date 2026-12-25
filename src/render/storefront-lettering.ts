// A page of signs shares one texture and one draw while a street cell is resident.
import * as THREE from "three";
import { isGpuMaterialsEnabled } from "./node-materials.ts";
import { patchStorefront } from "./storefront-room.ts";
import {hashString} from "./hash.ts";
import type { StorefrontRecord } from "./storefront-signs.ts";

const palette = [
  ["#152d31", "#f2e7cd"], ["#71392e", "#fff2db"], ["#20364f", "#eee9de"],
  ["#cfb997", "#372c28"], ["#314538", "#e8dbb4"], ["#ead9bb", "#462d29"],
] as const;

// The recessed entrance and display panes sit behind the projecting name board.
// All window displays share one texture across streamed street cells.
const bayW = 256, bayH = 192;
const displayMaterials = new Map<boolean, THREE.MeshStandardMaterial>();

const rgb = (r: number, g: number, b: number, light = 1): string =>
  `rgb(${[r, g, b].map(v => Math.min(255, Math.round(v*light))).join(",")})`;

// Everything in a display is lit from above: a dark foot, a body and a light top.
function dot(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, color: readonly number[], light = 1): void {
  const [r, g, b] = color as [number, number, number];
  for (const [lift, size, tone] of [[0, 1, .55], [.18, .82, .95], [.5, .34, 1.4]] as const) {
    ctx.fillStyle = rgb(r, g, b, tone*light);
    ctx.beginPath(); ctx.ellipse(x - rx*lift*.4, y - ry*lift, rx*size, ry*size, 0, 0, Math.PI*2); ctx.fill();
  }
}
function box(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: readonly number[]): void {
  const [r, g, b] = color as [number, number, number];
  ctx.fillStyle = rgb(r, g, b); ctx.fillRect(x, y, w, h);
  ctx.fillStyle = rgb(r, g, b, .6); ctx.fillRect(x + w - Math.max(1, w*.2), y, Math.max(1, w*.2), h);
  ctx.fillStyle = rgb(r, g, b, 1.35); ctx.fillRect(x, y, w, 1);
}

const FRUIT = [[214,118,34],[176,38,30],[122,150,52],[222,186,58],[96,44,70],[70,104,44],[206,92,58],[168,176,84]] as const;

/** Two steps of wooden crates, each crate heaped with one kind of fruit or greens. */
function crates(ctx: CanvasRenderingContext2D, x: number, style: number): void {
  for (const [step, top] of [106, 135].entries()) {
    ctx.fillStyle = "#1d150f"; ctx.fillRect(x+3, top-3, 153, 34);
    for (let c = 0; c < 4; c++) {
      const left = x + 5 + c*38, fruit = FRUIT[(c*3 + step*5 + style) % FRUIT.length]!;
      const leafy = (c + step + style) % 4 === 2, r = leafy ? 4.4 : 2.5 + (c + style)%2*.5;
      for (let row = 0; row < (leafy ? 3 : 4); row++) {
        for (let at = r + row%2*r; at < 35; at += r*1.9) {
          const heap = 5*Math.sin(Math.PI*at/36), shade = .72 + .13*row + ((at*7 + row*3)%5)*.03;
          dot(ctx, left + at, top - heap + row*r*1.15, leafy ? r*1.1 : r, leafy ? r*.7 : r, leafy ? FRUIT[row%2 ? 2 : 5]! : fruit, shade);
        }
      }
      for (const [dy, tone] of [[9, 1], [15, .86], [21, .74]] as const) {
        ctx.fillStyle = rgb(158, 116, 72, tone); ctx.fillRect(left - 1, top + dy, 37, 5);
        ctx.fillStyle = rgb(92, 62, 36, tone); ctx.fillRect(left - 1, top + dy + 4, 37, 1);
      }
      // A price card stands in the heap.
      ctx.fillStyle = "#efe9d6"; ctx.fillRect(left + 13, top - 1, 10, 7);
      ctx.fillStyle = "#2f3a34"; ctx.fillRect(left + 15, top + 1, 6, 1); ctx.fillRect(left + 15, top + 3, 4, 1);
    }
  }
}

/** Tubs of cut flowers on two steps. */
function flowers(ctx: CanvasRenderingContext2D, x: number, style: number): void {
  const bloom = [[196,58,72],[232,196,92],[224,214,204],[172,96,150],[226,132,96],[120,98,168]] as const;
  for (const [step, base] of [124, 158].entries()) {
    ctx.fillStyle = "#6d5238"; ctx.fillRect(x+3, base, 153, 4);
    for (let c = 0; c < 6; c++) {
      const at = x + 16 + c*25 + step*4, color = bloom[(c*2 + step + style) % bloom.length]!;
      box(ctx, at-6, base-15, 13, 15, c%2 ? [112,118,116] : [70,88,82]);
      for (let k = 0; k < 13; k++) dot(ctx, at + ((k*5)%19) - 9, base - 17 - (k*7)%11, 3.6, 2.4, [66,96,52], .7 + k%3*.12);
      for (let k = 0; k < 21; k++) dot(ctx, at + ((k*8)%21) - 10, base - 23 - (k*5)%14, 2.6, 2.4, color, .78 + k%4*.1);
    }
  }
}

/** One garment on its hanger, seen from the front. */
function garment(ctx: CanvasRenderingContext2D, x: number, y: number, wide: number, long: number, color: readonly number[]): void {
  const [r, g, b] = color as [number, number, number];
  ctx.fillStyle = "#1c1a18"; ctx.fillRect(x-.5, y-7, 1, 5); ctx.fillRect(x - wide*.7, y-2, wide*1.4, 1);
  for (const [from, to, tone] of [[-1, 1, 1], [-1, -.72, .62], [.62, 1, .5], [-.12, .06, .74]] as const) {
    ctx.fillStyle = rgb(r, g, b, tone);
    ctx.beginPath(); ctx.moveTo(x + wide*from*.72, y - 1 + Math.abs(from)*2); ctx.lineTo(x + wide*to*.72, y - 1 + Math.abs(to)*2);
    ctx.lineTo(x + wide*to, y + long); ctx.lineTo(x + wide*from, y + long); ctx.closePath(); ctx.fill();
  }
}

// Display contents are tied to the mapped business, independently of the painted frame.
function displayInterior(ctx: CanvasRenderingContext2D, x: number, kind: number, style: number): void {
  if (kind === 1) { // Café seating and shaded pendant lights
    for (const [n, at] of [28, 84, 135].entries()) {
      const mid = x + at;
      ctx.fillStyle = "#1b1b19"; ctx.fillRect(mid, 0, 1, 46);
      ctx.fillStyle = ["#7d5a38","#33413c","#6e3328"][style%3]!;
      ctx.beginPath(); ctx.moveTo(mid-2,44); ctx.lineTo(mid+3,44); ctx.lineTo(mid+10,54); ctx.lineTo(mid-9,54); ctx.closePath(); ctx.fill();
      glow(ctx, mid+1, 57, 20);
      ctx.fillStyle = "#fff0bd"; ctx.fillRect(mid-7, 54, 15, 2);
      for (const side of [-1, 1]) { // Bentwood chairs turned to the table
        const back = mid + side*24, seat = mid + side*17;
        ctx.fillStyle = "#2a1c13";
        ctx.fillRect(back, 104, 2, 78); ctx.fillRect(seat - side*7, 137, 2, 45);
        ctx.fillRect(Math.min(back, back - side*3), 104, 5, 3); ctx.fillRect(Math.min(back, back - side*2), 117, 4, 2);
        ctx.fillStyle = "#8a5b36"; ctx.fillRect(Math.min(back, seat - side*7), 133, 17, 4);
      }
      ctx.fillStyle = "#2b2622"; ctx.fillRect(mid-1, 118, 3, 62); ctx.fillRect(mid-9, 179, 19, 3);
      ctx.fillStyle = "#b98a5e"; ctx.fillRect(mid-16, 113, 33, 2);
      ctx.fillStyle = "#6b4528"; ctx.fillRect(mid-16, 115, 33, 3);
      box(ctx, mid-10, 107, 6, 6, [226,220,206]);
      if ((n + style) % 2) { dot(ctx, mid+6, 104, 4, 4, [84,118,62]); box(ctx, mid+4, 107, 4, 6, [150,92,66]); }
      else box(ctx, mid+4, 102, 3, 11, [70,96,74]);
    }
    return;
  }
  if (kind === 2) { // A rail of clothes over folded stacks
    const cloth = [[164,105,88],[206,192,170],[92,112,110],[62,72,98],[170,142,92],[116,46,48],[48,50,52]] as const;
    ctx.fillStyle = "#c9bfa8"; ctx.fillRect(x+6, 42, 146, 2); ctx.fillRect(x+8, 42, 2, 140); ctx.fillRect(x+148, 42, 2, 140);
    for (let i = 0; i < 8; i++) garment(ctx, x + 21 + i*17, 50, 8, 34 + (i*5 + style*3)%4*6, cloth[(i*3 + style)%cloth.length]!);
    ctx.fillStyle = "#8b6a48"; ctx.fillRect(x+14, 146, 130, 4);
    ctx.fillStyle = "#5e4630"; ctx.fillRect(x+18, 150, 3, 32); ctx.fillRect(x+137, 150, 3, 32);
    for (let pile = 0; pile < 5; pile++) for (let k = 0; k < 3 + (pile + style)%3; k++)
      box(ctx, x + 19 + pile*25, 142 - k*4, 19, 4, cloth[(pile*2 + k + style)%cloth.length]!);
    return;
  }
  if (kind === 3) { // Food shops show crates of fruit; every third one is a flower shop
    if (style % 3 === 2) flowers(ctx, x, style); else crates(ctx, x, style);
    return;
  }
  // Boxes, bottles and jars on two plinths
  const goods = [[176,150,108],[96,112,104],[166,84,60],[206,196,178],[70,84,112],[128,142,88]] as const;
  for (const [step, y] of [118, 148].entries()) {
    ctx.fillStyle = "#a98760"; ctx.fillRect(x+4, y, 151, 3);
    ctx.fillStyle = "#4a3626"; ctx.fillRect(x+6, y+3, 147, step ? 22 : 10);
    for (let i = 0, at = x + 8; at < x + 144; i++) {
      const color = goods[(i*5 + step*2 + style)%goods.length]!, w = 6 + (i*7 + style*3)%8, h = 9 + (i*11 + style*5 + step*4)%16;
      box(ctx, at, y-h, w, h, color);
      if (i % 3 === 1) box(ctx, at + w*.3, y-h-4, w*.4, 4, color); // the neck of a bottle
      else { ctx.fillStyle = "#efe6cf"; ctx.fillRect(at+1, y-h*.6, w*.7, 3); }
      at += w + 2 + i%4*2;
    }
  }
}
const displayKinds: Readonly<Record<string,number>> = {
  cafe:1,restaurant:1,bar:1,"fast-food":1,clothing:2,florist:3,grocery:3,"specialty-food":3,
};


function glow(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  const gradient = ctx.createRadialGradient(x,y,0,x,y,size);
  gradient.addColorStop(0,"#fff1c6");
  gradient.addColorStop(.25,"#ffc7756b");
  gradient.addColorStop(1,"#eb924100");
  ctx.fillStyle = gradient;
  ctx.fillRect(x-size,y-size,size*2,size*2);
}

function backWall(ctx: CanvasRenderingContext2D, style: number): void {
  ctx.fillStyle = ["#64523f","#714736","#4a4b4a","#836752","#555846","#6a5740"][style]!;
  ctx.fillRect(0,0,bayW,bayH);
  if (style < 3) {
    // Chalkboards, a service counter with wood slats and espresso equipment.
    for (const x of [18,95,172]) {
      ctx.fillStyle = "#b8956b"; ctx.fillRect(x,36,66,48);
      ctx.fillStyle = "#242b26"; ctx.fillRect(x+2,38,62,44);
      ctx.fillStyle = "#c7bda7"; ctx.fillRect(x+20,44,26,2);
      for (let i=0; i<6; i++) {
        ctx.fillRect(x+7,52+i*5,26+(i*7+x)%16,1);
        ctx.fillRect(x+54,52+i*5,6,1);
      }
      glow(ctx,x+33,29,32);
    }
    ctx.fillStyle="#aa9b8e"; ctx.fillRect(46,98,51,28);
    ctx.fillStyle="#2b2623"; ctx.fillRect(50,108,43,16);
    ctx.fillStyle="#dad8c4"; ctx.fillRect(54,114,9,8); ctx.fillRect(76,114,9,8);
    ctx.fillStyle="#3e3027"; ctx.fillRect(0,126,256,66);
    ctx.fillStyle="#906045";
    for(let x=0;x<256;x+=5) ctx.fillRect(x,131,4,55);
    ctx.fillStyle="#ecbe8e"; ctx.fillRect(0,126,256,4);
    return;
  }
  for (let col=0; col<4; col++) {
    const x = 7 + col*62;
    ctx.fillStyle = "#332922";
    ctx.fillRect(x,46,56,112);
    for (let shelf=0; shelf<4; shelf++) {
      const y = 73 + shelf*27;
      ctx.fillStyle = "#b99770";
      ctx.fillRect(x,y,56,2);
      for (let i=0;i<8;i++) {
        const seed = i*5 + style*3 + shelf*7 + col;
        const height = 8 + seed%13;
        ctx.fillStyle = ["#d4bba2","#8a7756","#663530","#b19c84","#456057","#b97849"][seed%6]!;
        ctx.fillRect(x+i*7+1,y-height,5,height);
        ctx.fillStyle = "#efe3b580";
        ctx.fillRect(x+i*7+1,y-height+4,5,2);
      }
    }
    glow(ctx,x+28,39,40);
  }
  ctx.fillStyle = "#241b16";
  ctx.fillRect(0,142,bayW,50);
  ctx.fillStyle = "#c49e76";
  ctx.fillRect(0,142,bayW,4);
}

function paintFrame(ctx: CanvasRenderingContext2D, style: number): void {
  const [frame, trim] = palette[style]!;
  ctx.fillStyle = frame;
  ctx.fillRect(0,0,bayW,bayH);
  const doorX = style % 2 ? 7 : 178;
  const windowX = style % 2 ? 83 : 7;
  const split = style % 3 === 1 ? 52 : 85;
  // Alpha is the glass mask. Bevel highlights catch the edges of the transoms.
  function pane(x:number,y:number,w:number,h:number): void {
    ctx.fillStyle = "#ffffff40";
    ctx.fillRect(x-1,y-1,w+2,h+3);
    ctx.fillStyle = "#000000b0";
    ctx.fillRect(x-1,y-2,w+2,h+2);
    ctx.clearRect(x,y,w,h);
  }
  for (const [y,h] of [[12,20],[37,122]] as const) {
    pane(windowX,y,split,h);
    pane(windowX+split+4,y,158-split,h);
  }
  pane(doorX,13,69,20);
  pane(doorX,38,69,101);
  pane(doorX,144,69,29);
  const pull = doorX + (style % 2 ? 57 : 8);
  ctx.fillStyle = "#231b12";
  ctx.fillRect(pull-1,95,4,26);
  ctx.fillStyle = trim;
  ctx.fillRect(pull,95,2,24);
  ctx.fillStyle = "#797671";
  ctx.fillRect(4,185,248,5);
}

function shopWindowMaterial(): THREE.MeshStandardMaterial {
  const flat = isGpuMaterialsEnabled();
  const cached = displayMaterials.get(flat);
  if (cached) return cached;
  const canvas = document.createElement("canvas");
  canvas.width = 3 * bayW;
  canvas.height = 12 * bayH;
  const ctx = canvas.getContext("2d")!;
  // Bottom-up in shader coordinates: six frames, six back walls, 24 displays.
  for (let row = 0; row < 36; row++) {
    const style = row % 6;
    ctx.save();
    ctx.translate((style % 3) * bayW, Math.floor(row / 3) * bayH);
    ctx.beginPath(); ctx.rect(0,0,bayW,bayH); ctx.clip();
    if (row < 24) displayInterior(ctx, style % 2 ? 83 : 7, Math.floor(row / 6), style);
    else if (row < 30) backWall(ctx, style);
    else paintFrame(ctx, style);
    ctx.restore();
  }
  // Node renderers skip onBeforeCompile. Bake the back wall behind the goods and
  // the frame over them once, using the same rows and UVs as the WebGL shader.
  if (flat) {
    for (let row = 0; row < 8; row++) {
      const wall = row === 2 || row === 3 ? 8 : 9;
      ctx.globalCompositeOperation = "destination-over";
      ctx.drawImage(canvas, 0, wall * bayH, canvas.width, bayH, 0, row * bayH, canvas.width, bayH);
      ctx.globalCompositeOperation = "source-over";
      ctx.drawImage(canvas, 0, (10 + row % 2) * bayH, canvas.width, bayH, 0, row * bayH, canvas.width, bayH);
    }
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const displayMaterial = new THREE.MeshStandardMaterial({map, roughness: .62, name: "fc:storefront-room"});
  if (!flat) displayMaterial.onBeforeCompile = patchStorefront;
  displayMaterials.set(flat, displayMaterial);
  return displayMaterial;
}

export function shopWindows(shops: readonly StorefrontRecord[], ground: (x: number, z: number) => number): THREE.Mesh | null {
  if (typeof document === "undefined") return null;
  const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
  for (const shop of shops) {
    if (!shop.name) continue;
    const nx = Math.sin(shop.heading), nz = -Math.cos(shop.heading);
    const y = ground(shop.x, shop.z);
    const seed = hashString(shop.id);
    // The third and sixth food displays hold flowers, so only a florist gets them.
    const style = shop.category === "florist" ? 2 + seed%2*3
      : displayKinds[shop.category] === 3 ? seed%2 + (seed>>>1)%2*3 : seed % 6;
    const row = (displayKinds[shop.category] ?? 0) * 6 + style;
    const at = positions.length / 3;
    for (const [across,height] of [[-2.04,.04],[2.04,.04],[2.04,3.20],[-2.04,3.20]] as const) {
      positions.push(shop.x + nz*across, y+height, shop.z - nx*across);
    }
    const u0 = (style % 3 + .005)/3, u1 = (style % 3 + .995)/3;
    const v1 = 1-(Math.floor(row/3)+.005)/12, v0 = 1-(Math.floor(row/3)+.995)/12;
    uvs.push(u0,v0,u1,v0,u1,v1,u0,v1);
    indices.push(at,at+1,at+2,at,at+2,at+3);
  }
  if (!positions.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position",new THREE.Float32BufferAttribute(positions,3));
  g.setAttribute("uv",new THREE.Float32BufferAttribute(uvs,2));
  g.setIndex(indices);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, shopWindowMaterial());
  mesh.name = "shop doors and display windows";
  return mesh;
}

export function storefrontLettering(shops: readonly StorefrontRecord[], ground: (x: number, z: number) => number): THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[] {
  if (typeof document === "undefined") return [];
  const named = shops.filter(s => s.name);
  const pages: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[] = [];
  const tileW = 384, tileH = 72, cols = 4, perPage = 32;
  for (let start = 0; start < named.length; start += perPage) {
    const page = named.slice(start, start + perPage);
    const canvas = document.createElement("canvas");
    canvas.width = tileW * Math.min(cols, page.length);
    canvas.height = tileH * Math.ceil(page.length / cols);
    const ctx = canvas.getContext("2d");
    if (!ctx) break;
    const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
    page.forEach((s, index) => {
      const x = (index % cols) * tileW, y = Math.floor(index / cols) * tileH;
      const seed = hashString(s.id);
      const [paint, ink] = palette[seed % palette.length]!;
      ctx.fillStyle = paint;
      ctx.fillRect(x, y, tileW, tileH);
      ctx.fillStyle = ink;
      if (seed % 3 === 0) {
        ctx.strokeStyle = ink;
        ctx.lineWidth = 1.6;
        ctx.strokeRect(x + 6, y + 5, tileW - 12, tileH - 10);
      }
      ctx.font = seed % 2 ? "bold 37px Georgia, serif" : "600 35px Arial, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(s.name!, x + tileW / 2, y + tileH / 2 + 2, tileW - 28);
      const nx = Math.sin(s.heading), nz = -Math.cos(s.heading);
      // Looking at the wall, screen-right is (nz, 0, -nx).
      const cx = s.x + nx * 0.07, cz = s.z + nz * 0.07;
      const cy = ground(s.x, s.z) + 3.58;
      for (const [a, b] of [[-2.08,-0.39],[2.08,-0.39],[2.08,0.39],[-2.08,0.39]] as const) {
        positions.push(cx + nz * a, cy + b, cz - nx * a);
      }
      const u0 = (x + 1) / canvas.width, u1 = (x + tileW - 1) / canvas.width;
      const v0 = 1 - (y + tileH - 1) / canvas.height, v1 = 1 - (y + 1) / canvas.height;
      uvs.push(u0,v0,u1,v0,u1,v1,u0,v1);
      const i = index * 4;
      indices.push(i,i+1,i+2,i,i+2,i+3);
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map, roughness: 0.77 }));
    mesh.name = "storefront lettering";
    pages.push(mesh);
  }
  return pages;
}
