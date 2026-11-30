// Short south building of 3715/025. The restaurant below and the larger
// northern office occupy separate modeled fronts. All heights are world metres.
export const HARBOR_OFFICE = {
  id: '201006.0006618', tile: 't0_0', lintel: 8.73, surveyedTop: 25.45,
  south: [140.97, 271.26], north: [131.72, 261.75],
  sill: 15.08, nativeRoofStart: 3.80, membrane: 20.49,
};
const office = HARBOR_OFFICE;
const dx = office.north[0] - office.south[0], dz = office.north[1] - office.south[1];
const length = Math.hypot(dx, dz);
// Roof plant clusters measured from the north in the USGS 2023 return cloud.
// Rendering and raised contact share each unit's inset four-sided base.
export const officePlant = [
  [4.00,6.75,7.35,13.85,22.97],
  [3.65,4.90,19.65,23.20,22.91],
  [4.00,7.10,27.85,34.50,23.46],
];
function fromNorth(station,depth) {
  return [office.north[0]+(-dx*station+dz*depth)/length,
    office.north[1]+(-dz*station-dx*depth)/length];
}
export function officeDepth(x, z) {
  return ((x-office.south[0])*dz - (z-office.south[1])*dx) / length;
}
// Measured rolling crown and folded flashing, in (world height, depth).
// The art uses these same sections. The open handrail above is not a floor.
export const officeGlassCurve = [
  [19.75,1.24],[19.91,1.33],[20.10,1.46],[20.36,1.54],[20.47,1.58],
];
export const officeFoldedCoping = [
  [20.47,1.58],[20.53,1.585],[20.58,1.62],[20.68,1.625],[20.84,1.77],
  [21.02,1.92],[21.09,2.08],[21.08,2.24],[20.98,2.43],[20.75,2.72],
  [20.485,3.40],[20.485,3.815],
];
// The tile begins 15 mm before the authored overlap ends. The roof behind it
// follows the continuous low membrane measured by the 2023 USGS point cloud.
const crown = [...officeGlassCurve,...officeFoldedCoping.slice(1,-1)]
  .map(([y,d])=>[d,y]).concat([[office.nativeRoofStart,office.membrane]]);
export const officeRoofBands = [
  [-Infinity,crown[0][0],office.sill,office.sill],
  ...crown.slice(1).map(([d,y],i)=>[crown[i][0],d,crown[i][1],y]),
  [office.nativeRoofStart,Infinity,office.membrane,office.membrane],
];
export function officeSkinHeight(depth,[lo,hi,y0,y1]) {
  if (y0===y1) return y0;
  return y0+(y1-y0)*(depth-lo)/(hi-lo);
}

// Clip a convex surveyed footprint or native triangle, interpolating its
// payload in the same coordinate system as the supplied plane distance.
export function clipOfficePolygon(polygon, distance, interpolate) {
  const out = [];
  for (let i=0; i<polygon.length; i++) {
    const a=polygon[i], b=polygon[(i+1)%polygon.length], da=distance(a), db=distance(b);
    if (da >= 0) out.push(a);
    if ((da>0 && db<0) || (da<0 && db>0)) out.push(interpolate(a,b,da/(da-db)));
  }
  return out;
}

export function fitHarborOfficeCollider(tile) {
  if (tile.tileId !== office.tile) return tile;
  const src = tile.buildings.find(b => b.id === office.id);
  if (!src || Math.abs(src.topY-office.surveyedTop) > .04 ||
      ![office.south,office.north].every(p => src.footprint.some(q => Math.hypot(q[0]-p[0],q[1]-p[1])<.04))) return tile;
  const cut = (poly,depth,side) => clipOfficePolygon(poly,p => side*(officeDepth(...p)-depth),
    (a,b,t) => [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t]);
  // The street-level volume keeps the unbroken original footprint, including
  // its restaurant wall. Add only the higher occupied portions of the office.
  const parts = [{...src, topY:office.sill}];
  for (const [lo,hi,y0,y1] of officeRoofBands.slice(1)) {
    // Contact stays just below each slope. Split the steep folded return so a
    // roof walker stays within 18 cm of the drawn membrane through the turn.
    const steps=Math.max(1,Math.ceil(Math.abs(y1-y0)/.18));
    for(let i=0; i<steps; i++) {
      const start = i===0 ? lo : lo+(hi-lo)*i/steps;
      const end = i===steps-1 ? hi : lo+(hi-lo)*(i+1)/steps;
      let footprint=cut(src.footprint,start,1);
      if (Number.isFinite(end)) footprint=cut(footprint,end,-1);
      const topY=Math.min(y0+(y1-y0)*i/steps,y0+(y1-y0)*(i+1)/steps);
      if (footprint.length>=3) parts.push({...src,id:src.id+':upper:'+start, footprint, underY:office.sill, topY});
    }
  }
  // Ten-centimetre party cheeks project farther towards the street than the
  // center glass. Their elevated volumes begin at the parapet.
  for (const [n0,n1,start,topY] of [[0,.10,.22,20.99],[length-.1,length,1.09,20.83]]) {
    const footprint=[[n0,start],[n1,start],[n1,1.77],[n0,1.77]].map(([s,d])=>fromNorth(s,d));
    parts.push({...src,id:src.id+':party:'+n0,footprint,underY:office.sill,topY});
  }
  for (const [station0,station1,d0,d1,topY] of officePlant) {
    const footprint=[[station0,d0],[station1,d0],[station1,d1],[station0,d1]].map(([s,d])=>fromNorth(s,d));
    parts.push({...src,id:src.id+':plant:'+d0,footprint,underY:office.membrane,topY});
  }
  return {...tile,buildings:tile.buildings.flatMap(b=>b===src ? parts : [b])};
}
