// A page of signs shares one texture and one draw while a street cell is resident.
import * as THREE from "three";
import {hashString} from "./hash.ts";
import type { StorefrontRecord } from "./storefront-signs.ts";

const palette = [
  ["#152d31", "#f2e7cd"], ["#71392e", "#fff2db"], ["#20364f", "#eee9de"],
  ["#cfb997", "#372c28"], ["#314538", "#e8dbb4"], ["#ead9bb", "#462d29"],
] as const;

// The recessed entrance and display panes sit behind the projecting name board.
// All window displays share one texture across streamed street cells.
const bayW = 256, bayH = 192;
let displayMaterial: THREE.MeshStandardMaterial | undefined;

// Display contents are tied to the mapped business, independently of the painted frame.
function displayInterior(ctx: CanvasRenderingContext2D, x: number, kind: number, style: number): void {
  if (kind === 1) { // Café seating and shaded pendant lights
    for (const at of [28, 84, 135]) {
      ctx.fillStyle = "#323330"; ctx.fillRect(x+at, 15, 2, 35);
      ctx.fillStyle = "#bb9570"; ctx.beginPath(); ctx.ellipse(x+at+1,51,9,5,0,Math.PI,2*Math.PI); ctx.fill();
      ctx.fillStyle = "#886d54"; ctx.fillRect(x+at-15,112,30,3); ctx.fillRect(x+at-1,114,3,28);
      ctx.fillStyle = "#574d42"; ctx.fillRect(x+at-19,122,9,3); ctx.fillRect(x+at+13,122,9,3);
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


function shopWindowMaterial(): THREE.MeshStandardMaterial {
  if (displayMaterial) return displayMaterial;
  const canvas = document.createElement("canvas");
  canvas.width = 3 * bayW;
  canvas.height = 8 * bayH;
  const ctx = canvas.getContext("2d")!;
  for (let row = 0; row < 24; row++) {
    const style = row % 6;
    ctx.save();
    ctx.translate((style % 3) * bayW, Math.floor(row / 3) * bayH);
    const [frame, trim] = palette[style]!;
    ctx.fillStyle = frame;
    ctx.fillRect(0, 0, bayW, bayH);
    const doorX = style % 2 ? 7 : 178;
    const windowX = style % 2 ? 83 : 7;
    const glass = ctx.createLinearGradient(0, 24, 85, 178);
    glass.addColorStop(0, "#829397");
    glass.addColorStop(.29, "#57727b");
    glass.addColorStop(.49, "#424b49");
    glass.addColorStop(1, "#28332e");
    ctx.fillStyle = glass;
    ctx.fillRect(windowX, 12, 162, 147);
    ctx.fillRect(doorX, 13, 69, 165);
    // Warm interior fixtures remain visible through the desaturated reflected sky.
    ctx.fillStyle = "#ddc399";
    for (let lamp = 0; lamp < 3; lamp++) ctx.fillRect(windowX + 16 + 52*lamp, 39 + 2*(lamp % 2), 22, 2);
    displayInterior(ctx, windowX, Math.floor(row / 6), style);
    ctx.fillStyle = frame;
    ctx.fillRect(windowX, 33, 162, 4);
    ctx.fillRect(windowX + (style % 3 === 1 ? 52 : 85), 11, 4, 149);
    ctx.fillRect(doorX, 34, 69, 4);
    ctx.fillRect(doorX, 139, 69, 4);
    ctx.fillStyle = trim;
    ctx.fillRect(doorX + (style % 2 ? 57 : 8), 99, 2, 24);
    ctx.fillStyle = "#706b61";
    ctx.fillRect(4, 185, 248, 5);
    ctx.restore();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  displayMaterial = new THREE.MeshStandardMaterial({map, roughness: .52, metalness: .07});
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
    const v1 = 1-(Math.floor(row/3)+.005)/8, v0 = 1-(Math.floor(row/3)+.995)/8;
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
