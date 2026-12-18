// The 2010 footprint layer omits 159. Its active parcel (0436B001D), assessor photo,
// two neighbouring survey walls and their rear setbacks locate the reconstructed shell.
const INFILL = {
  id:'marina-159', footprint:[[-3628.79,-1113.04],[-3623.86,-1109.12],[-3638.67,-1090.49],[-3643.60,-1094.41]],
  baseY:4.09, topY:14.88, meta:{parcel:'0436B001D',use:'Single Family Residential'},
};

export function restoreMarinaHouseTiles(tiles) {
  return tiles.map(tile=>{
    if(tile.tileId==='t-9_-3'){
      // EAG Studio's completed three-storey rebuild postdates the 2010 survey.
      const target='201006.0014407';
      if(!tile.buildings.some(b=>b.id===target && b.topY-b.baseY<10.3))return tile;
      return {...tile,buildings:tile.buildings.map(b=>b.id===target?{...b,topY:b.baseY+10.6}:b)};
    }
    if(tile.tileId!=='t-8_-3'||tile.buildings.some(b=>b.id===INFILL.id))return tile;
    return {...tile,buildings:[...tile.buildings,INFILL]};
  });
}

// 701 and 711 share a single survey hull. Keep that hull as the collision shape and
// city replacement mask. Split its visible model along the recorded lot line only.
export function splitMarinaPair(record) {
  const theta=-9*Math.PI/180, ux=Math.cos(theta), uz=Math.sin(theta), boundary=-4366.95;
  const east=[],west=[],ring=record.footprint;
  for(let i=0;i<ring.length;i++){
    const a=ring[i],b=ring[(i+1)%ring.length],da=a[0]*ux+a[1]*uz-boundary,db=b[0]*ux+b[1]*uz-boundary;
    (da>=0?east:west).push(a);
    if((da>=0)!==(db>=0)){
      const t=da/(da-db),hit=[a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])];
      west.push(hit);east.push(hit);
    }
  }
  return [{...record,footprint:east},{...record,id:'marina-711',footprint:west}];
}
