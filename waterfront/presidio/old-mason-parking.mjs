// South lot at the Crissy Field route terminus, NPS Public POI 22682 (Parking).
// Dimensions in metres in the adjacent warehouses' aligned u/v frame. Edge
// stations, planter breaks and stall orientations follow USDA NAIP imagery:
// https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer
// The two northern kerb cuts are the photographed drives off Old Mason St.
const outline = [
  [-1793.0, -5519.0, -5414.8],
  [-1779.0, -5520.7, -5414.6],
  [-1758.0, -5522.3, -5414.6],
  [-1737.5, -5523.7, -5414.9],
  [-1723.0, -5523.6, -5417.1],
  [-1710.6, -5523.6, -5420.6],
  [-1705.0, -5523.5, -5430.0],
  [-1702.1, -5523.5, -5464.5],
];
export const LOT_NORTH_V = outline[0][0];
export const westDrive = Object.freeze({ u: -5516.0, half: 3.5, kerbV: -1799.6 });

/** Tree locations read from NAIP crowns. Heights are visual estimates in metres. */
export function oldMasonTrees(fromUV) {
  const crowns = [
    [-5506.9,-1775.0,4.5], [-5484.4,-1775.4,5.0], [-5508.9,-1756.9,5.2],
    [-5442.1,-1756.3,4.8], [-5472.0,-1742.6,5.1], [-5466.1,-1739.8,4.4],
    [-5438.4,-1740.5,4.1], [-5510.0,-1720.9,4.6], [-5458.6,-1795.8,6.0],
  ];
  return crowns.map(([u,v,height],i)=>[814000000+i, ...fromUV(u,v), 0, height]);
}

// Each row specifies its head line, stall depth toward the aisle, clocking
// towards +u, and uninterrupted runs between planter islands/side aisles.
const rows = [
  [-1788.6,  5.25, 0, [[-5508,-5481],[-5451,-5428]]],
  [-1774.0, -5.25, 0, [[-5504,-5486],[-5480,-5432]]],
  [-1773.9,  5.25, 0, [[-5504,-5486],[-5480,-5432]]],
  [-1757.8, -5.25, 0, [[-5506,-5446],[-5438,-5430]]],
  [-1757.7,  5.25, 0, [[-5506,-5446],[-5438,-5430]]],
  [-1740.1, -5.2,  0, [[-5508,-5476],[-5463,-5448],[-5435,-5428]]],
  [-1737.6,  5.2,  0, [[-5508,-5476],[-5463,-5448],[-5435,-5428]]],
  [-1720.8, -4.7, 1.9, [[-5507,-5445]]],
  [-1720.7,  4.7,-1.9, [[-5507,-5445]]],
  [-1706.0, -5.1, 0, [[-5510,-5465]]],
];
const islands = [
  [-5509,-5505,-1777.6,-1771.4], [-5486,-5481,-1777,-1771.2],
  [-5510.8,-5506.5,-1761.9,-1753.6], [-5445.8,-5441,-1761.7,-1754.5],
  [-5474.8,-5464.1,-1744,-1738.4], [-5442,-5436,-1742.6,-1737.1],
  [-5511.6,-5507.4,-1723.9,-1717.1],
];

export function oldMasonParking(fromUV) {
  const boundary = outline.map(([v,west])=>fromUV(west,v)).concat(
    outline.map(([v,,east])=>fromUV(east,v)).reverse());
  const stripes=[], stalls=[];
  for (const [row,[head,depth,lean,runs]] of rows.entries()) {
    const pitch = lean ? 3.15 : 2.72;
    const [dx,dz] = fromUV(-lean,-depth);
    const heading = Math.atan2(dx,-dz);
    for (const [start,end] of runs) {
      const count=Math.floor((end-start)/pitch);
      for(let i=0; i<=count; i++) {
        const u=start+i*pitch, v=head+depth/2;
        stripes.push([fromUV(u,head),fromUV(u+lean,head+depth)]);
        if(i===count)break;
        const center=u+(pitch+lean)/2, [x,z]=fromUV(center,v);
        stalls.push({id:'mason-'+row+'-'+start+'-'+i,row,u:center,v,x,z,
          heading});
      }
    }
  }
  const planters=islands.map(([lo,hi,front,rear])=>[
    fromUV(lo+.8,front),fromUV(hi-.8,front),fromUV(hi,front+.8),fromUV(hi,rear-.8),
    fromUV(hi-.8,rear),fromUV(lo+.8,rear),fromUV(lo,rear-.8),fromUV(lo,front+.8),
  ]);
  return {boundary,stripes,stalls,planters};
}

// Drape small trapezoids to the same ground sampler as the existing approach.
// The outermost cells end exactly on the curved eastern shoulder.
export function forEachParkingQuad(fromUV, visit) {
  const columns=36;
  for(let i=1; i<outline.length;i++) {
    const a=outline[i-1],b=outline[i],bands=Math.ceil((b[0]-a[0])/3);
    function point(row,col) {
      const t=row/bands, v=a[0]+(b[0]-a[0])*t;
      const west=a[1]+(b[1]-a[1])*t,east=a[2]+(b[2]-a[2])*t;
      return fromUV(west+(east-west)*col/columns,v);
    }
    for(let row=0;row<bands;row++)for(let col=0;col<columns;col++)
      visit([point(row,col),point(row+1,col),point(row+1,col+1),point(row,col+1)]);
  }
}
