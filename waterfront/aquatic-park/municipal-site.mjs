// SF's 2025 orthophoto fixes the curved deck and turning bulb in city metres.
// HALS CA-113-A gives the 60 ft width, measured independently of the trace.
import survey from './municipal-survey.json' with {type:'json'};

export const pierWidth = 18.288;
export const pierHeight = 3.42; // Tie to the Van Ness apron. Vertical datum is approximate.
export const gateStation = survey.gateStation;
export const roundhouse = {x:-2712.15,z:-1672.5,r:3.93};
const axis = survey.centers;
export const stations = [0];
for (let i=1;i<axis.length;i++)
  stations.push(stations[i-1]+Math.hypot(axis[i][0]-axis[i-1][0],axis[i][1]-axis[i-1][1]));
export const pierLength = stations.at(-1);

function direction(i) {
  const j=Math.min(i,axis.length-2), a=axis[j],b=axis[j+1], ds=stations[j+1]-stations[j];
  return [(b[0]-a[0])/ds,(b[1]-a[1])/ds];
}
const normals=axis.map((_,i)=>{
  const a=direction(Math.max(0,i-1)), b=direction(i), dx=a[0]+b[0],dz=a[1]+b[1];
  const miter=dx*a[0]+dz*a[1];
  return [-dz/miter,dx/miter];
});
export function municipalPoint(s,w=0) {
  let i=0;
  while(i+2<axis.length && stations[i+1]<s)i++;
  const u=(s-stations[i])/(stations[i+1]-stations[i]);
  return [0,1].map(k=>axis[i][k]+u*(axis[i+1][k]-axis[i][k])+
    w*(normals[i][k]+u*(normals[i+1][k]-normals[i][k])));
}
export const outer = stations.map(s=>municipalPoint(s,-pierWidth/2));
export const inner = stations.map(s=>municipalPoint(s,pierWidth/2));
export const bulb = survey.bulb;
export const deckRing = [...outer,...bulb,...inner.toReversed()];
const firstDirection=direction(0);
function startFrame(x,z){
  const dx=x-axis[0][0], dz=z-axis[0][1], [tx,tz]=firstDirection;
  const w=-dx*tz+dz*tx;
  // The first miter shears along the centerline, including at the apron.
  const shear=normals[1][0]*tx+normals[1][1]*tz;
  return {s:(dx*tx+dz*tz)/(1+w*shear/stations[1]),w};
}
// The cast landing meets Van Ness on a crossfall. Measured game-ground
// sections include road dressing clearance and taper to the level pier.
export const apronSections=[
  [-9,[4.22,4.12,3.65,2.94,2.47]],
  [-4,[4.27,4.32,4.02,3.58,3.20]],
  [0,[4.20,4.29,4.04,3.64,3.44]],
  [4,[4.02,4.21,4.03,3.70,3.54]],
  [8,[3.69,3.73,3.73,3.59,3.48]],
  [11,[pierHeight,pierHeight,pierHeight,pierHeight,pierHeight]]
];
export const apronWidths=[-pierWidth/2,-4.572,0,4.572,pierWidth/2];
function apronY(s,w){
  let i=0,j=0;
  while(i<apronSections.length-2 && apronSections[i+1][0]<s)i++;
  while(j<apronWidths.length-2 && apronWidths[j+1]<w)j++;
  const [a,low]=apronSections[i],[b,high]=apronSections[i+1];
  const u=(s-a)/(b-a),v=(w-apronWidths[j])/(apronWidths[j+1]-apronWidths[j]);
  // Same two triangle planes as the rendered apron, including crossfall.
  return u>=v ? low[j]+u*(high[j]-low[j])+v*(high[j+1]-high[j]) :
    low[j]+v*(low[j+1]-low[j])+u*(high[j+1]-low[j+1]);
}
export function municipalSurface(x,z) {
  if(x < -2913 || x > -2886 || z < -1411 || z > -1383) return null;
  const {s,w}=startFrame(x,z);
  if(s<apronSections[0][0] || s>gateStation+.25 || Math.abs(w)>pierWidth/2)return null;
  return {y:s<11 ? apronY(s,w) : pierHeight,kind:'pavement'};
}
export function municipalGround(x,z,height) {
  // The DEM includes disconnected triangles made from deck returns. Below
  // the structure is open bay. Leave the embankment and adjoining dock intact.
  if(x < -2948 || x > -2660 || z < -1730 || z > -1400 || height < -1.5)return height;
  const inland=(x-axis[0][0])*firstDirection[0]+(z-axis[0][1])*firstDirection[1];
  // Preserve the whole 10 m DEM triangle under Van Ness' last road sample.
  // The slab can cover the short transition beyond the gate.
  const start=gateStation+5;
  if(inland<=start)return height;
  let d=Math.hypot(x-roundhouse.x,z-roundhouse.z)-17;
  for(let i=0;i<axis.length-1;i++) {
    const [ax,az]=axis[i],[dx,dz]=direction(i),ds=stations[i+1]-stations[i];
    const s=Math.min(ds,Math.max(0,(x-ax)*dx+(z-az)*dz));
    d=Math.min(d,Math.hypot(x-ax-s*dx,z-az-s*dz));
  }
  const blend=Math.max(0,Math.min(1,(35-d)/7,(inland-start)/8));
  return height+blend*(-1.5-height);
}
export function addMunicipalGate(tile) {
  if(tile.tileId!=='t-6_-3' || tile.buildings.some(b=>b.id==='municipal-pier:gate'))return tile;
  const w=pierWidth/2+.08;
  const footprint=[[gateStation-.12,-w],[gateStation-.12,w],[gateStation+.12,w],[gateStation+.12,-w]]
    .map(([s,t])=>municipalPoint(s,t));
  return {...tile,buildings:[...tile.buildings,{id:'municipal-pier:gate',footprint,baseY:pierHeight-.3,topY:pierHeight+2.25}]};
}
