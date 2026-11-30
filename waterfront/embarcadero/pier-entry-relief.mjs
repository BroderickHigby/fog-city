import {entry,planEntryCut,wing} from './pier-wing-site.mjs';

// The longest generic wall originally owned the awning, ladders and window trim.
// It stays in the near-detail selector until the tile is ready. Only remove its
// emitted triangles, within the named parcel's range of the shared detail mesh.
export function maskEntryRelief(geometry,site=entry,owner=wing,minY=-Infinity){
  const range=geometry.userData.fcBuildings?.find(([id])=>id===owner.building);
  const index=geometry.getIndex(),pos=geometry.getAttribute('position');
  if(!range||!index||!pos)return;
  const removed=[];
  for(let i=range[1];i<range[1]+range[2];i+=3){
    const a=index.getX(i),b=index.getX(i+1),c=index.getX(i+2);
    // Roof equipment sits above the surveyed shell, independently of its walls.
    if(Math.min(pos.getY(a),pos.getY(b),pos.getY(c))>=owner.roof-.04 ||
       Math.max(pos.getY(a),pos.getY(b),pos.getY(c))<minY)continue;
    const x=(pos.getX(a)+pos.getX(b)+pos.getX(c))/3-site.north[0];
    const z=(pos.getZ(a)+pos.getZ(b)+pos.getZ(c))/3-site.north[1];
    const u=x*site.axis[0]+z*site.axis[1],out=-x*site.axis[1]+z*site.axis[0];
    // Window trim and cornice project at most .15 m. Escape rails plus the
    // stock awning span .96 m. Neighboring returns have no stock relief here.
    if(u<-.12||u>site.length+.12||out<-.08||out>1.02)continue;
    removed.push(i,b,c);
    index.setX(i+1,a);
    index.setX(i+2,a);
  }
  if(!removed.length)return;
  index.needsUpdate=true;
  return ()=>{
    for(let j=0;j<removed.length;j+=3){
      index.setX(removed[j]+1,removed[j+1]);
      index.setX(removed[j]+2,removed[j+2]);
    }
    index.needsUpdate=true;
  };
}

export function trackStockRelief(tile,mask=maskEntryRelief){
  const parent=tile.parent;
  let current,restore;
  function inspect(child){
    if(child.name!=='building-character-details'||current===child.geometry)return;
    restore?.();
    current=child.geometry;
    restore=mask(current);
  }
  // The native near-LOD layer adds its pooled mesh to this parent only when a
  // completed build installs new geometry. Listen while this single tile is live.
  const added=event=>inspect(event.child);
  parent.addEventListener('childadded',added);
  const existing=parent.children.find(child=>child.name==='building-character-details');
  if(existing)inspect(existing);
  return ()=>{
    parent.removeEventListener('childadded',added);
    restore?.();
  };
}

export const pierEntryTileOptions={planCut:planEntryCut,deferCut:true,mountRelief:trackStockRelief};
