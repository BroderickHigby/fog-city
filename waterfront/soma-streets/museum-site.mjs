// Museum Parc, 300 Third. Exhibit C-2 in the 2026 SF Board of Appeals
// packet shows the western wing stepping down where the surveyed outline jogs.
export const museumId = '201006.0000693';
// Fitted to the western roof edge in C-2. The surveyed tall volume is 52.7 m.
export const westRoofY = 36.95;
const angle = Math.atan2(47.59,46.63);
const c = Math.cos(angle), s = Math.sin(angle);
export function museumUV([x,z]) {
  return [c*(x+460.67)+s*(z-1300.29), s*(x+460.67)-c*(z-1300.29)];
}

// The surveyed U-shaped parcel intersects the roof step four times.
// Cut each wing separately so both low roofs and the courtyard stay distinct.
export function museumVolumes(source) {
  const cut = -55.1, upper = [], lower = [];
  const points = source.footprint;
  let ring = [], start = points.findIndex(p=>museumUV(p)[1]>cut);
  for (let i=0;i<points.length;i++) {
    const a = points[(start+i)%points.length], b = points[(start+i+1)%points.length];
    const av = museumUV(a)[1], bv = museumUV(b)[1], high = av>=cut;
    (high ? upper : ring).push(a);
    if(high === (bv>=cut)) continue;
    const t = (cut-av)/(bv-av);
    const seam = [a[0]+t*(b[0]-a[0]), a[1]+t*(b[1]-a[1])];
    upper.push(seam); ring.push(seam);
    if(!high) { lower.push(ring); ring=[]; }
  }
  return [upper,...lower].map((footprint,i)=>({...source,footprint,
    id:i ? museumId+'-west-'+i : museumId, topY:i ? westRoofY : source.topY}));
}
