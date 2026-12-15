import * as THREE from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import records from './catalog.json';
import { CITY_ASSET_ROOT } from '../asset-root.mjs';
import { maritimeTower, maritimeTile } from './maritime-plaza.js';

import { saigoneseExterior, saigoneseShop, saigoneseTile } from './saigonese.js';

export const photoShopIds = [saigoneseShop, ...records.flatMap(record => record.coveredShopIds ?? [])];

function frontage(record, map) {
  const positions = [], uvs = [], indices = [];
  const dx = record.right[0] - record.left[0], dz = record.right[1] - record.left[1];
  const width = Math.hypot(dx, dz);
  const nextToStreet = [-dz / width, dx / width];
  const across = [0, 1];
  const levels = [...new Set([record.sillFraction, ...record.relief.map(([v]) => v)])];
  for (const piece of record.pieces) {
    across.push(piece.lo, piece.hi);
    levels.push(piece.height);
  }
  across.sort((a,b) => a-b);
  levels.sort((a,b) => a-b);
  function reliefAt(v) {
    const rows = record.relief;
    for (let i = 1; i < rows.length; i++) {
      const [v0, d0] = rows[i-1], [v1, d1] = rows[i];
      if (v <= v1) return THREE.MathUtils.lerp(d0, d1, (v-v0)/(v1-v0));
    }
    return rows.at(-1)[1];
  }
  function quad(corners) {
    const index = positions.length/3;
    for (const [u,v,d] of corners) {
      const x = record.left[0] + u*dx;
      const z = record.left[1] + u*dz;
      const floor = THREE.MathUtils.lerp(...record.bottom,u);
      positions.push(x+d*nextToStreet[0], THREE.MathUtils.lerp(floor,record.roof,v), z+d*nextToStreet[1]);
      uvs.push(u, Math.max(0,(v-record.sillFraction)/(1-record.sillFraction)));
    }
    indices.push(index,index+1,index+2, index,index+2,index+3);
  }
  // Several city footprints represent a single facade, such as the projecting
  // entrance at 843 Stockton. Continue the image over its sides and roof.
  for (let j=1; j<levels.length; j++) {
    const low=levels[j-1], high=levels[j], base=reliefAt(low), top=reliefAt(high);
    if (high <= record.sillFraction) continue;
    for (let i=1; i<across.length; i++) {
      const left=across[i-1], right=across[i];
      const piece = record.pieces.find(p=>left>=p.lo && right<=p.hi && high<=p.height);
      const d0=base+(piece?.reach??0), d1=top+(piece?.reach??0);
      quad([[left,low,d0],[right,low,d0],[right,high,d1],[left,high,d1]]);
      if (piece) {
        if (left===piece.lo) quad([[left,low,base],[left,low,d0],[left,high,d1],[left,high,top]]);
        if (right===piece.hi) quad([[right,low,d0],[right,low,base],[right,high,top],[right,high,d1]]);
        if (high===piece.height) quad([[left,high,d1],[right,high,d1],[right,high,top],[left,high,top]]);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = roleAnisotropy('facade',8);
  const material = new THREE.MeshStandardMaterial({map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: .16, roughness: .86});
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = record.sight.name;
  mesh.userData.source = record.source;
  mesh.receiveShadow = true;
  return mesh;
}

export function createPhotoFacades(parent) {
  const byTile = new Map(), loaded = new Map();
  const loader = new THREE.TextureLoader();
  for (const record of records) {
    if (!byTile.has(record.tile)) byTile.set(record.tile, []);
    byTile.get(record.tile).push(record);
  }
  function remove(id) {
    const group = loaded.get(id);
    if (!group) return;
    loaded.delete(id);
    group.removeFromParent();
    for (const mesh of group.children) {
      mesh.material.map?.dispose();
      mesh.material.normalMap?.dispose();
      mesh.material.userData.streetProbe?.dispose();
      if (mesh.isInstancedMesh) mesh.dispose();
      mesh.material.dispose();
      mesh.geometry.dispose();
    }
  }
  return {
    setTileVisible(id, visible) {
      if (!visible) return remove(id);
      if ((!byTile.has(id) && id !== maritimeTile && id !== saigoneseTile) || loaded.has(id)) return;
      const group = new THREE.Group();
      loaded.set(id, group);
      parent.add(group);
      if (id === maritimeTile) group.add(maritimeTower());
      if (id === saigoneseTile) group.add(...saigoneseExterior());
      for (const record of byTile.get(id) ?? []) {
        const url = CITY_ASSET_ROOT + 'landmark-studies/building-fronts/' + record.key + '.webp';
        loader.load(url, map => {
          if (loaded.get(id) === group) group.add(frontage(record,map));
          else map.dispose();
        });
      }
    },
    dispose() { for (const id of loaded.keys()) remove(id); }
  };
}
