// Metres in the game grid. Rows run from the boards and foot of the bank down to
// the wet edge of the sand on San Francisco's 2025 8 cm aerial. The first
// profile shares the exact foot of the last Aquatic Park stair.
const west=-2468, east=-2396;
export const sandStations=[
  [-2468,-1364.95,-1372.95,1.99],[-2464,-1365.7,-1384.4,2.16],
  [-2459,-1368.4,-1391.9,2.41],[-2454,-1374.6,-1397.7,2.57],
  [-2448,-1381.4,-1404.6,2.64],[-2443,-1387.2,-1412.3,2.69],
  [-2436,-1391.6,-1421.3,2.73],[-2430,-1397.0,-1428.8,2.74],
  [-2424,-1403.1,-1436.6,2.73],[-2418,-1406.4,-1445.3,2.75],
  [-2412,-1406.1,-1453.0,2.75],[-2404,-1404,-1462.1,2.61],
  [-2396,-1402,-1471.3,2.51]
];
const limitEast=z=>-2412.01+.151*(z+1449.65);
const lerp=(a,b,t)=>a+(b-a)*t;
function coastProfile(x){
  let i=1;while(i<sandStations.length-1 && x>sandStations[i][0])i++;
  const a=sandStations[i-1],b=sandStations[i],t=Math.max(0,Math.min(1,(x-a[0])/(b[0]-a[0])));
  return [lerp(a[1],b[1],t),lerp(a[2],b[2],t),lerp(a[3],b[3],t)];
}
export function sandPoint(x,t){
  const [back,wet,high]=coastProfile(x);
  return [x,lerp(high,-.14,t**.76),lerp(back,wet,t)];
}
// Clip each course to the straight, surveyed west retaining edge of Hyde Pier.
export function sandEnd(t) {
  let a=west,b=east;
  for(let i=0;i<16;i++){const x=(a+b)/2;if(x>limitEast(sandPoint(x,t)[2]))b=x;else a=x;}
  return (a+b)/2;
}
export const sandBands=[0,.12,.30,.53,.77,1];
export function clubSandSurface(x,z){
  if(x<west || x>east || z< -1458 || z> -1364.9 || x>limitEast(z))return null;
  const [back,wet,high]=coastProfile(x);
  if(z>back || z<wet)return null;
  const t=(z-back)/(wet-back);
  // Match the actual facets at the join with the west beach.
  let i=1;while(i<sandBands.length-1 && t>sandBands[i])i++;
  const a=sandBands[i-1],b=sandBands[i];
  return {kind:'sand',y:lerp(high,-.14,lerp(a**.76,b**.76,(t-a)/(b-a)))};
}
export function clubShoreGrade(x,z,height){
  if(x<west-4 || x>east+3 || z< -1475 || z> -1348 || x>limitEast(z)+8)return height;
  const [back,wet,high]=coastProfile(x);
  if(z>back+12 || z<wet-19)return height;
  const t=Math.max(0,Math.min(1,(z-back)/(wet-back)));
  const cap=lerp(high,-.14,t**.76)-1.4;
  const fade=v=>Math.max(0,Math.min(1,v));
  const weight=fade((x-west+4)/4)*fade((back+12-z)/8)*fade((z-wet+19)/8)*fade((limitEast(z)+8-x)/8);
  return lerp(height,Math.min(height,cap),weight);
}
export function trimClubQuayside(deck){
  if(deck.name!=='Quayside')return deck;
  const start=deck.ring.findIndex(([x,z])=>x===-2412.01 && z===-1449.65);
  if(start<0 || deck.ring[start+1]?.[0]!==-2466.91)return deck;
  // Terminate this hard surface under the boathouse yards. It used to cover
  // the whole beach at a constant 1.2 m above sea level.
  const inner=sandStations.filter(([x])=>x<=-2412).map(([x,z])=>[x,z+.13]).reverse();
  // The masonry quay ends at the boathouses. Its old closing edge continued
  // diagonally across Aquatic Park sand, leaving an exposed 1.2 m high slab.
  // Turn inland at the junction of the two surveyed beaches.
  const inland=deck.ring.at(-1);
  return {...deck,ring:[...deck.ring.slice(0,start+1),[-2405.08,-1403.74],...inner,[west,inland[1]],inland]};
}
