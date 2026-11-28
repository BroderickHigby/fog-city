import {Box3} from 'three';
import {AvatarGround} from '../src/render/avatar-ground.ts';
import {TILE_SIZE_M,tileId} from '../src/geo/project.ts';

// The driver only needs triangles from the tiles around their shoes. Keep setup during
// city streaming cheap and discard the index with its tile when the streamer evicts it.
export function createFootPavement() {
  const pavement=new AvatarGround(), loaded=new Map(), indexed=new Set();
  const overlays=new Map();
  const surfaces={
    add(id,roots) {
      surfaces.remove(id);
      const bounds=new Box3();
      for(const root of roots)bounds.expandByObject(root);
      overlays.set(id,{roots,bounds});
    },
    remove(id) {
      overlays.delete(id);
      if(indexed.delete(id))pavement.removeTile(id);
    },
  };
  function register(group) {
    const id=group.name.slice('tile:'.length);
    if(loaded.get(id)===group)return;
    if(indexed.delete(id))pavement.removeTile(id);
    loaded.set(id,group);
    group.addEventListener('removed',function removed(){
      group.removeEventListener('removed',removed);
      if(loaded.get(id)!==group)return;
      loaded.delete(id);
      indexed.delete(id);
      pavement.removeTile(id);
    });
  }
  function prepare(x,z) {
    for(const [id,{roots,bounds}] of overlays) {
      if(indexed.has(id) || x<bounds.min.x-2 || x>bounds.max.x+2 || z<bounds.min.z-2 || z>bounds.max.z+2)continue;
      pavement.addSurface(id,roots);
      indexed.add(id);
    }
    // Ribbons whose centreline belongs to the adjoining tile can extend past its edge.
    const reach=32;
    for(let ix=Math.floor((x-reach)/TILE_SIZE_M);ix<=Math.floor((x+reach)/TILE_SIZE_M);ix++)
      for(let iz=Math.floor((z-reach)/TILE_SIZE_M);iz<=Math.floor((z+reach)/TILE_SIZE_M);iz++){
        const id=tileId(ix,iz),group=loaded.get(id);
        if(!group || indexed.has(id)) continue;
        pavement.addTile(group);
        indexed.add(id);
      }
  }
  return {register,prepare,surfaces,height:(x,z,feetY)=>pavement.surfaceAt(x,feetY,z)};
}
