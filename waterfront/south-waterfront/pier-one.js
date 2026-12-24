import * as T from 'three';
import { frame, polygonArea } from './plan.mjs';

// Local 0.6 m/pixel USGS NAIP orthophoto, oriented to the surveyed northwest
// roof edge. The dark banks are the property's 200 kW solar array.
// https://betterbuildingssolutioncenter.energy.gov/showcase-projects/prologis-pier-1
const roofPhoto = new URL('./pier-one-roof.webp', import.meta.url).href;
const reference = [-114.54, -178.11];
const aligned = frame(reference, [48.23, -297.18]);

function addRoof(zone, ring, height, disposables) {
  const contour = ring.map(([x,z]) => new T.Vector2(x,z));
  const uv = [], positions = [];
  for (const indices of T.ShapeUtils.triangulateShape(contour, [])) {
    // Triangulation in x/z winds away from the sky in Three's y-up frame.
    for (const i of indices.slice().reverse()) {
      const [x,z] = ring[i];
      const dx=x-reference[0], dz=z-reference[1];
      const along=dx*aligned.dx + dz*aligned.dz;
      const across=-dx*aligned.dz + dz*aligned.dx;
      positions.push(x,height,z);
      uv.push((along+20)/232, 1-(across+6)/48);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  const material = new T.MeshStandardMaterial({name:'pier-one-roof',color:0xb8b9b7,roughness:.90});
  const mesh=new T.Mesh(geometry,material);
  mesh.name='pier-one-solar-roof';
  mesh.receiveShadow=true;
  zone.group.add(mesh);
  zone.meshes.push(mesh);
  disposables.push(geometry,material);
  if (typeof document !== 'undefined' && document.createElementNS) {
    const texture = new T.TextureLoader().load(roofPhoto, loaded => {
      material.color.set(0xffffff);
      material.map = loaded;
      material.needsUpdate = true;
    });
    texture.colorSpace = T.SRGBColorSpace;
    texture.anisotropy = 4;
    disposables.push(texture);
  }
}

// Port headquarters occupies the original tapered transit shed. Its landside bulkhead
// is a separate surveyed building. Only the shed is redrawn on the new pile deck.
// `glazing`: the pier sheds' SashGlass (sash-glass.mjs), or null at Low.
export function addPierOneShed(zone, record, floor, disposables, glazing = null) {
  const builder=zone.solid;
  const roof = record.topY;
  const ring = polygonArea(record.footprint) > 0 ? record.footprint : record.footprint.slice().reverse();
  const concrete = [0.67, 0.64, 0.59], trim = [0.78, 0.77, 0.70];
  const mullion = [0.22, 0.25, 0.24];
  addRoof(zone, ring, roof, disposables);
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], edge = frame(a, ring[(i + 1) % ring.length]);
    const at = (along, y, offset = 0) => [
      a[0] + edge.dx * along + edge.nx * offset, y, a[1] + edge.dz * along + edge.nz * offset,
    ];
    const panel = (start, end, sill, head, offset, color) =>
      builder.quad(at(start,sill,offset), at(end,sill,offset), at(end,head,offset), at(start,head,offset), color);
    panel(0, edge.L, floor, roof, 0, concrete);
    builder.beam(at(0,roof+.09),at(edge.L,roof+.09),.30,.18,[.49,.50,.50]);
    builder.beam(at(0, roof - 0.28), at(edge.L, roof - 0.28), 0.35, 0.28, trim);
    if (edge.L < 8) continue;
    const bays = Math.max(1, Math.round(edge.L / 6.8)), bayWidth = edge.L / bays;
    for (let bay = 0; bay < bays; bay++) {
      const start = bay * bayWidth + 0.52, end = (bay + 1) * bayWidth - 0.52;
      const glass = bay % 3 === 0 ? [0.18,0.26,0.29] : [0.20,0.29,0.32];
      for (const [sill, head] of [[floor + 0.75, floor + 4.2], [roof - 4.0, roof - 1.45]]) {
        if (glazing) {
          const cols = Math.max(4, Math.round((end - start) / 0.72)), rows = Math.max(3, Math.round((head - sill) / 0.62));
          glazing.window([at(start,sill,0.07), at(end,sill,0.07), at(end,head,0.07), at(start,head,0.07)], end - start, head - sill, cols, rows, 0.024, mullion,
            (bay * 0.37 + i * 0.61 + sill * 0.13) % 1);
          builder.beam(at(start, sill - 0.10, 0.10), at(end, sill - 0.10, 0.10), 0.22, 0.10, trim);
          continue;
        }
        panel(start, end, sill, head, 0.07, glass);
        for (let pane = 1; pane < 4; pane++) {
          const x = start + (end - start) * pane / 4;
          panel(x - 0.037, x + 0.037, sill, head, 0.10, mullion);
        }
        const crossbar = head - 0.8;
        panel(start, end, crossbar, crossbar + 0.08, 0.10, mullion);
        builder.beam(at(start, sill - 0.10, 0.10), at(end, sill - 0.10, 0.10), 0.22, 0.10, trim);
      }
    }
  }
}
