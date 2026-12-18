// SFPUC active poles from the official public streetlight inventory (2026-11-26).
// Coordinates retain the city's surveyed foot points in the game's metre frame.
// https://services.arcgis.com/Zs2aNLFN00jrS4gG/arcgis/rest/services/SFPUC_Streetlights/FeatureServer/0
const surveyed = [
  ["B09P0096", -3391.39, -1067.15],
  ["B09P0097", -3393.34, -1087.23],
  ["B09P0098", -3431.57, -1061.02],
  ["B09P0099", -3434.19, -1080.7],
  ["B09P0100", -3475.9, -1073.7],
  ["B09P0101", -3512.44, -1047.91],
  ["B09P0102", -3505.99, -1070.09],
  ["B09P0103", -3472.53, -1054.42],
];
export const surveyedMarinaBlock = 'c8701000';

export function marinaLamps(roads, route) {
  const lamps = surveyed.map(([id,x,z])=>{
    const {s,d} = route.nearest(x,z);
    return { id:'sfpuc:'+id, x, z, heading:route.at(s).heading, style:d<0?'lantern':'mast' };
  });
  // The westbound route follows the park. Use the opposite carriageway for the
  // house-side curb. The inventory ends at Buchanan, so spacing west of it
  // follows the residential frontage photos and avoids the intersection mouths.
  for (const edge of roads.edges) {
    if (!/^c870[2-9]101$/.test(edge.id) || edge.name!=='Marina Blvd') continue;
    const spans = [];
    let length = 0;
    for (let i=1;i<edge.points.length;i++) {
      const [x,z] = edge.points[i-1], [bx,bz] = edge.points[i];
      const dx=bx-x,dz=bz-z,len=Math.hypot(dx,dz);
      if (!len) continue;
      spans.push({x,z,dx:dx/len,dz:dz/len,start:length,end:length+len});
      length+=len;
    }
    const count=Math.max(1,Math.round((length-18)/42));
    for (let i=0;i<count;i++) {
      const station=(i+.5)*length/count, span=spans.find(p=>station<=p.end);
      if (!span) continue;
      const along=station-span.start, offset=edge.widthM/2+.95;
      const x=span.x+along*span.dx-offset*span.dz, z=span.z+along*span.dz+offset*span.dx;
      lamps.push({id:'residential-lamp:'+edge.id+':'+i,x,z,heading:Math.atan2(span.dx,-span.dz),style:'lantern'});
    }
  }
  return lamps;
}
