// Coordinates in the game's east/south metre grid. The footprint IDs come from the SF tile pack.
export const PAGODA = {x:-3184.402,z:1157.674,base:46.95,id:'201006.0052027'};
export const FOUNTAIN = {x:-3186.731,z:1069.314,base:47.78};
export const MALL_GATE = {x:-3195.389,z:1007.813,base:49.80};
export const MALL_HEADING = 0.152;
export const GRANT_HEADING = 0.155;
export const BAZAARS = [
  {id:'201006.0007662',site:'sing-chong',x:-1089.4,z:323.1,roof:47.84,crown:11.2},
  {id:'201006.0004867',site:'sing-fat',x:-1084.1,z:351.75,roof:45.21,crown:12.4},
];
export function localPoint(origin,heading,x,z) {
  const c=Math.cos(heading), s=Math.sin(heading);
  return [origin.x+c*x+s*z,origin.z-s*x+c*z];
}
function footprint(id,x,z,base,top,radius,sides=12) {
  return {id,baseY:base,topY:top,footprint:Array.from({length:sides},(_,i)=>{
    const a=2*Math.PI*i/sides;
    return [x+Math.cos(a)*radius,z+Math.sin(a)*radius];
  })};
}
const renderedBodies=new Set(BAZAARS.map(site=>site.id));
const retiredShapes=new Set([PAGODA.id,...BAZAARS.map(site=>site.id+'-tower')]);
export function districtLandmarkTile(tile, sources) {
  if (tile.tileId!=='t-7_2' && tile.tileId!=='t-3_0') return tile;
  const buildings=[];
  for (const record of tile.buildings) {
    if (retiredShapes.has(record.id) || renderedBodies.has(record.id)) sources.push(record);
    if (!retiredShapes.has(record.id)) buildings.push(record);
  }
  if (tile.tileId==='t-7_2') {
    buildings.push(footprint('peace-pagoda-podium',PAGODA.x,PAGODA.z,PAGODA.base,PAGODA.base+.68,3.8,5));
    for(let i=0;i<12;i++){
      const a=i*Math.PI/6;
      buildings.push(footprint('peace-pagoda-post-'+i,PAGODA.x+1.83*Math.cos(a),PAGODA.z+1.83*Math.sin(a),PAGODA.base,PAGODA.base+21.5,.34,6));
    }
    buildings.push(footprint('osaka-way-basin',FOUNTAIN.x,FOUNTAIN.z,FOUNTAIN.base,FOUNTAIN.base+.6,2.75));
    for (const u of [-3.58,3.58]) for (const v of [-1.1,1.1]) {
      const [x,z]=localPoint(MALL_GATE,MALL_HEADING,u,v);
      buildings.push(footprint('osaka-way-post-'+u+'-'+v,x,z,MALL_GATE.base,MALL_GATE.base+3.25,.44));
    }
  } else {
    for(const site of BAZAARS) buildings.push(footprint(site.site+'-rooftop',site.x,site.z,site.roof,site.roof+site.crown,3.3,8));
  }
  return {...tile,buildings};
}
