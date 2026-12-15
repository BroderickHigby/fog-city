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

// Display contents are tied to the mapped business, independently of the painted frame.
function displayInterior(ctx: CanvasRenderingContext2D, x: number, kind: number, style: number): void {
  if (kind === 1) { // Café seating and shaded pendant lights
    for (const at of [28, 84, 135]) {
      ctx.fillStyle = "#323330"; ctx.fillRect(x+at, 0, 1, 50);
      ctx.fillStyle = "#bb9570"; ctx.beginPath(); ctx.ellipse(x+at+1,51,9,5,0,Math.PI,2*Math.PI); ctx.fill();
      glow(ctx, x+at+1,53,18);
      ctx.fillStyle = "#ffeeaf"; ctx.fillRect(x+at-6,51,14,2);
      ctx.fillStyle = "#c69569"; ctx.fillRect(x+at-15,112,30,3); ctx.fillRect(x+at-1,114,3,67);
      ctx.fillStyle = "#574d42"; for (const offset of [-22, 11]) {
        const chair = x+at+offset;
        ctx.fillRect(chair,129,13,4);
        ctx.fillRect(chair,131,2,48); ctx.fillRect(chair+11,131,2,48);
        ctx.fillRect(chair+(offset<0 ? 0 : 11),106,2,24);
      }
    }
    return;
  }
  if (kind === 2) { // Rail of jackets and dresses
    ctx.fillStyle="#a69b83"; ctx.fillRect(x+8,70,141,2);
    const cloth=["#a46958","#c6b7a6","#667775","#505969","#a38c63"];
    for(let i=0;i<9;i++){
      const px=x+16+i*15;
      ctx.fillStyle=cloth[(i+style)%cloth.length]!;
      ctx.beginPath(); ctx.moveTo(px,72); ctx.lineTo(px+6,77); ctx.lineTo(px+9,88);
      ctx.lineTo(px+5,88); ctx.lineTo(px+6,109+(i%3)*5); ctx.lineTo(px-6,109+(i%3)*5);
      ctx.lineTo(px-4,88); ctx.lineTo(px-8,89); ctx.lineTo(px-6,77); ctx.closePath(); ctx.fill();
    }
    return;
  }
  const stock = kind===3 ? ["#71874c","#ab8a50","#99684e","#8a975a"] : ["#867e67","#776658","#978475","#6b7572"];
  for (const y of [114,142]) {
    ctx.fillStyle="#302e28"; ctx.fillRect(x+5,y,150,3);
    for (let i=0;i<10;i++){
      const h=5+(i*7+style*3)%16;
      ctx.fillStyle=stock[(i+style)%stock.length]!;
      if(kind===3){
        ctx.beginPath(); ctx.ellipse(x+13+14*i,y-5-h/4,6,5+h/4,0,0,Math.PI*2); ctx.fill();
      } else ctx.fillRect(x+8+14*i,y-h,8+i%5,h);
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
  // The name board above shades the head of the frame, and the threshold meets the pavement in
  // shade, so the shopfront sits under its sign and on the ground. The glass (alpha) is untouched.
  ctx.globalCompositeOperation = "source-atop";
  for (const [top, height, tint] of FRAME_SHADE) {
    ctx.fillStyle = tint;
    ctx.fillRect(0, top, bayW, height);
  }
  ctx.globalCompositeOperation = "source-over";
}
/** [top px, height px, black tint] bands over a frame tile: under the board, then at the threshold. */
export const FRAME_SHADE: readonly (readonly [number, number, string])[] = [
  [0, 2, "#00000059"], [2, 3, "#0000003a"], [5, 4, "#0000001c"],
  [184, 3, "#0000001c"], [187, 3, "#0000003a"], [190, 2, "#00000066"],
];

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
  const map = signAnisotropy(new THREE.CanvasTexture(canvas));
  map.colorSpace = THREE.SRGBColorSpace;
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
    const style = hashString(shop.id) % 6;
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

// A name board is a painted board 0.09 m thick whose face stands 0.07 m proud of the display glass.
// Its top, bottom and ends are drawn in the same draw, so the sky lights the top edge, the bottom
// edge falls into shade and a board seen down the street has a visible end grain.
export const BOARD = Object.freeze({ half: 2.08, halfHeight: 0.39, centre: 3.58, proud: 0.07, depth: 0.09 });
/** The shop's sign lamp (linear): lights the paint of a name board from dusk on (storefront-room.ts). */
export const BOARD_LAMP = new THREE.Color(1, 0.82, 0.6).multiplyScalar(0.36);

/** Texture filtering for sign paint: the quality level's anisotropy (look/settings.js), at least the old 4x. */
export function signAnisotropy(texture: THREE.Texture, least = 4): THREE.Texture {
  texture.anisotropy = Math.max(texture.anisotropy, least);
  return texture;
}

// Paint one board: a sky-lit falloff over the paint, a bevelled rim, and letters that stand off the
// board (a soft shadow below and a lit top edge) or are painted flush, by the shop's hash.
function paintBoard(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, name: string, seed: number): void {
  const [paint, ink] = palette[seed % palette.length]!;
  ctx.fillStyle = paint;
  ctx.fillRect(x, y, w, h);
  for (const [top, height, tint] of [[0, 3, "#ffffff38"], [3, 9, "#ffffff14"], [h - 16, 8, "#00000012"], [h - 8, 4, "#00000024"], [h - 4, 4, "#00000048"]] as const) {
    ctx.fillStyle = tint;
    ctx.fillRect(x, y + top, w, height);
  }
  ctx.fillStyle = "#0000002a";
  ctx.fillRect(x, y, 2, h);
  ctx.fillRect(x + w - 2, y, 2, h);
  ctx.fillStyle = ink;
  if (seed % 3 === 0) {
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1.6;
    ctx.strokeRect(x + 6, y + 5, w - 12, h - 10);
  }
  ctx.font = seed % 2 ? "bold 37px Georgia, serif" : "600 35px Arial, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const cx = x + w / 2, cy = y + h / 2 + 2, max = w - 28;
  const raised = (seed >>> 4) % 2 === 0;
  if (raised) {
    ctx.fillStyle = "#ffffff59";
    ctx.fillText(name, cx, cy - 1.2, max);
  }
  ctx.save();
  ctx.shadowColor = raised ? "#0000008c" : "#00000040";
  ctx.shadowOffsetX = raised ? 1.5 : 0.6;
  ctx.shadowOffsetY = raised ? 2.5 : 1;
  ctx.shadowBlur = raised ? 2.5 : 1;
  ctx.fillStyle = ink;
  ctx.fillText(name, cx, cy, max);
  ctx.restore();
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
    const positions: number[] = [], normals: number[] = [], uvs: number[] = [], indices: number[] = [];
    type V3 = readonly [number, number, number];
    const quad = (corners: readonly V3[], n: V3, uv: readonly (readonly [number, number])[]): void => {
      const at = positions.length / 3;
      for (let k = 0; k < 4; k++) {
        positions.push(...corners[k]!);
        normals.push(...n);
        uvs.push(...uv[k]!);
      }
      // Wind each quad counter-clockwise as seen from its normal (FrontSide).
      const [a, b, c] = corners as [V3, V3, V3];
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      const facing = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2];
      if (facing >= 0) indices.push(at, at + 1, at + 2, at, at + 2, at + 3);
      else indices.push(at, at + 2, at + 1, at, at + 3, at + 2);
    };
    page.forEach((s, index) => {
      const x = (index % cols) * tileW, y = Math.floor(index / cols) * tileH;
      const seed = hashString(s.id);
      paintBoard(ctx, x, y, tileW, tileH, s.name!, seed);
      const nx = Math.sin(s.heading), nz = -Math.cos(s.heading);
      // Looking at the wall, screen-right is (nz, 0, -nx).
      const cx = s.x + nx * BOARD.proud, cz = s.z + nz * BOARD.proud;
      const cy = ground(s.x, s.z) + BOARD.centre;
      const at = (a: number, b: number, back = 0): V3 => [cx + nz * a - nx * back, cy + b, cz - nx * a - nz * back];
      const { half: w, halfHeight: h, depth: d } = BOARD;
      const u0 = (x + 1) / canvas.width, u1 = (x + tileW - 1) / canvas.width;
      const v0 = 1 - (y + tileH - 1) / canvas.height, v1 = 1 - (y + 1) / canvas.height;
      quad([at(-w, -h), at(w, -h), at(w, h), at(-w, h)], [nx, 0, nz], [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
      // The edges show the board's paint: one texel beside the rim, mid-height (no gradient across them).
      const edge = [(x + 3.5) / canvas.width, 1 - (y + tileH / 2) / canvas.height] as const;
      const flat = [edge, edge, edge, edge];
      quad([at(-w, h), at(w, h), at(w, h, d), at(-w, h, d)], [0, 1, 0], flat);
      quad([at(-w, -h), at(w, -h), at(w, -h, d), at(-w, -h, d)], [0, -1, 0], flat);
      quad([at(-w, -h), at(-w, h), at(-w, h, d), at(-w, -h, d)], [-nz, 0, nx], flat);
      quad([at(w, -h), at(w, h), at(w, h, d), at(w, -h, d)], [nz, 0, -nx], flat);
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    const map = signAnisotropy(new THREE.CanvasTexture(canvas));
    map.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.MeshStandardMaterial({ map, roughness: 0.77, name: "fc:storefront-board" });
    if (!isGpuMaterialsEnabled()) {
      // The shop windows' program (storefront-room.ts) draws the board; the lamp colour marks it as one.
      material.emissive.copy(BOARD_LAMP);
      material.onBeforeCompile = patchStorefront;
    }
    const mesh = new THREE.Mesh(geo, material);
    mesh.name = "storefront lettering";
    mesh.userData.signs = page.length;
    pages.push(mesh);
  }
  return pages;
}
