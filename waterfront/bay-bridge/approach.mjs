// DataSF street centerlines (3psu-pn9h), as projected in public/tiles/sf/roads.json.
// Each entry ends at a CNN boundary. Both arrays run inland to bay; eastbound is the lower deck.
export const approachTraces = {
  east: [
    [19369000,[[-1128.04,2496.8],[-1127.03,2443.96],[-1107.3,2370.77],[-1082.57,2317.08],[-1051.82,2262.25],[-998.78,2193.95],[-928.37,2118.01]]],
    [19368000,[[-928.37,2118.01],[-814.65,2039.05],[-726.95,1983.67],[-641.91,1927.17]]],
    [19367000,[[-641.91,1927.17],[-373.34,1652.18]]],
    [19366000,[[-373.34,1652.18],[-216.17,1491.26],[-138.99,1386.46],[23.15,1225.46]]],
    [19365000,[[23.15,1225.46],[167.97,1121.37]]],
    [19364000,[[167.97,1121.37],[234.07,1073.87],[489.78,770]]],
  ],
  west: [
    [19387000,[[-1152.74,2541.8],[-1155.3,2449.2],[-1149.82,2388.8],[-1131.93,2321.02],[-1108.98,2273.5],[-1087.07,2240.13],[-1046.78,2189.79]]],
    [19386000,[[-1046.78,2189.79],[-1006.24,2156.42],[-901.87,2076.41],[-818.14,2011.49],[-746.48,1950.57]]],
    [19385000,[[-746.48,1950.57],[-567.34,1775.45],[-441.46,1664.71],[-308.94,1557.41]]],
    [19384000,[[-308.94,1557.41],[24.04,1226.69],[70.95,1192.98]]],
    [19383000,[[70.95,1192.98],[154.99,1132.58]]],
    [19382000,[[154.99,1132.58],[235.11,1074.99],[490.95,770.98]]],
  ],
};

const clamp = v => Math.max(0,Math.min(1,v));
const mix = (a,b,t) => a+(b-a)*t;
function smooth(t) { t=clamp(t); return t*t*(3-2*t); }

// Lower-deck vertical controls [local z, pavement elevation]. Heights are an engineering
// approximation constrained by the shipped 3DEP bare-earth sections and the imported west
// span (37/46 m at its first joint). The 32 m Rincon crest must clear the lower girders.
// Caltrans/MTC: parallel decks from Fifth to Third, stacked decks approaching Beale.
const grades = [
  [818.019,37], [876,36.8], [971,37.7], [1069,40.25], [1140,41],
  [1218,38.60], [1310,32.6], [1440,24.9], [1600,20.3], [1800,17.5],
  [1990,15.1], [2200,14.3], [2310,12.3], [2385,10.0],
];
function profileGrade(z,dir) {
  const end=approachTraces[dir][0][1][0][1];
  const controls=[...grades,[end,dir==='east'?6.62:6.28]];
  if(z<=controls[0][0])return controls[0][1];
  if(z>=end)return controls.at(-1)[1];
  const slope=k=>(controls[k+1][1]-controls[k][1])/(controls[k+1][0]-controls[k][0]);
  const tangent=k=>{
    if(k===0)return -.002;
    if(k===controls.length-1)return 0;
    const a=slope(k-1),b=slope(k);
    return a*b<=0?0:2*a*b/(a+b);
  };
  const i=controls.findIndex(p=>p[0]>=z)-1;
  const [x,a]=controls[i],[y,b]=controls[i+1],len=y-x,t=(z-x)/len;
  return mix(a,b,smooth(t))+len*t*(1-t)*((1-t)*tangent(i)-t*tangent(i+1));
}

export function approachHeight(direction,z) {
  return profileGrade(z,direction)+(direction==='west'?9*smooth((1790-z)/260):0);
}

// Model and source agree at the west-span seam to within a metre. Ease only the final
// 28 m of the local trace into the exact centre and tangent of the shared GLB cross section.
export function approachFrames(direction,seam,tangent) {
  const source=approachTraces[direction].flatMap(([_,points],i)=>i?points.slice(1):points);
  const line=source.slice(0,-1), a=line.at(-1),b=source.at(-1);
  const seamZ=seam[2],atZ=z=>[mix(a[0],b[0],(z-a[1])/(b[1]-a[1])),z];
  line.push(atZ(seamZ+28),[seam[0]-tangent[0]*6,seamZ-tangent[1]*6],[seam[0],seamZ]);
  const points=[line[0]];
  for(let i=1;i<line.length;i++){
    const p=line[i-1],q=line[i],count=Math.ceil(Math.hypot(q[0]-p[0],q[1]-p[1])/16);
    for(let j=1;j<=count;j++)points.push([mix(p[0],q[0],j/count),mix(p[1],q[1],j/count)]);
  }
  let s=0;
  return points.map(([x,z],i)=>{
    const p=points[Math.max(0,i-1)],q=points[Math.min(points.length-1,i+1)];
    const len=Math.hypot(q[0]-p[0],q[1]-p[1]);
    if(i)s+=Math.hypot(x-p[0],z-p[1]);
    const half=mix(6.9,direction==='west'?9.99:9.48,smooth(s/100));
    return {p:[x,approachHeight(direction,z),z],rx:-(q[1]-p[1])/len,rz:(q[0]-p[0])/len,s,half};
  });
}
