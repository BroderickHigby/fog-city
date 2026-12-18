// Port lease L-17390. Local u runs south along Battery and d runs into the building.
// The 2025 orthophoto includes the rounded north dining room. The red canvas
// shades stand outside the wall and are separate from the permanent roof.
const north = [-724.17, -901.17];
const delta = [2.84, 23.67];
export const length = Math.hypot(...delta);
export const axis = delta.map(value => value / length);
export const restaurantId = 'battery-1300-restaurant';
export const restaurantTile = 't-2_-2';
export const point = (u,d) => [north[0]+axis[0]*u+axis[1]*d,north[1]+axis[1]*u-axis[0]*d];
export const local = (x,z) => [(x-north[0])*axis[0]+(z-north[1])*axis[1],(x-north[0])*axis[1]-(z-north[1])*axis[0]];
export const shell = [[0,0],[-1.82,.22],[-3.47,1.77],[-4.29,3.37],[-4.41,5.23],[-3.36,6.95],[-1.55,8.08],[1.22,8.76],[2.83,9.57],[12.37,14.97],[22.40,14.61],[23.69,12.77],[25.27,11.91],[25.26,2.01],[length,0]];
export const entry = {a:13.30,b:15.99,depth:.89};
export const awnings = [[2.03,12.96],[16.28,23.14]];
export const roofBreaks = [[-.04,5.96],[3.43,7.11],[3.76,7.11],[6.23,6.17],[15,6.17]];
export const roofPlant = [[11.65,12.55,8.95,11.45,6.94],[15.25,17.35,9.0,11.1,7.03],[18.75,20.25,6.7,9.27,7.07]];
export const rect = (l,r,a,b) => [[l,a],[r,a],[r,b],[l,b]];

function clip(polygon, dimension, at, greater) {
  const result = [];
  for (let i=0; i<polygon.length; i++) {
    const a=polygon[i],b=polygon[(i+1)%polygon.length];
    const ia=greater ? a[dimension]>=at : a[dimension]<=at;
    const ib=greater ? b[dimension]>=at : b[dimension]<=at;
    if (ia) result.push(a);
    if (ia!==ib) {
      const t=(at-a[dimension])/(b[dimension]-a[dimension]);
      result.push([a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])]);
    }
  }
  return result;
}

export const northRoof = clip(shell,0,.64,false);
const mainRoof = clip(shell,0,.64,true);
export const mainY = d => {
  const i=roofBreaks.findIndex(([depth])=>d<=depth);
  if(i<0)return roofBreaks.at(-1)[1];
  if(i===0)return roofBreaks[0][1];
  const [a,y]=roofBreaks[i-1],[b,h]=roofBreaks[i];
  return y+(h-y)*(d-a)/(b-a);
};
export const roofFaces = [{polygon:northRoof,height:()=>5.87}];
for(let n=1; n<roofBreaks.length; n++){
  const [a]=roofBreaks[n-1],[b]=roofBreaks[n];
  roofFaces.push({polygon:clip(clip(mainRoof,1,a,true),1,b,false),height:mainY});
}
export const awningY = d => 5.93 + d*.147;
export const wallRing = [...shell,[entry.b,0],[entry.b,entry.depth],[entry.a,entry.depth],[entry.a,0]];

function colliders() {
  const records=[];
  function add(id,poly,topY,underY){
    if(poly.length<3)return;
    records.push({id:restaurantId+'-'+id,footprint:poly.map(([u,d])=>point(u,d)),baseY:underY??1.0,topY,...(underY===undefined?{}:{underY})});
  }
  add('room',wallRing,5.72);
  // The door recess is open at ground level, but the intact roof covers it.
  // Each constant-height support band differs from the pitched surface by at most 2 cm.
  function deck(id,poly,lo,hi,fn,thickness) {
    const count=Math.max(1,Math.ceil(Math.abs(fn(hi)-fn(lo))/.04));
    for(let j=0;j<count;j++){
      const a=lo+(hi-lo)*j/count,b=lo+(hi-lo)*(j+1)/count;
      const piece=clip(clip(poly,1,a,true),1,b,false);
      const h=fn((a+b)/2);
      add(id+'-'+j,piece,h,h-thickness);
    }
  }
  add('round-roof',northRoof,5.87,5.75);
  for(let i=1;i<roofBreaks.length;i++){
    deck('roof-'+i,mainRoof,roofBreaks[i-1][0],roofBreaks[i][0],mainY,.11);
  }
  for(const [i,[a,b]] of awnings.entries()){
    deck('shade-'+i,rect(a,b,-2.65,-.02),-2.65,-.02,awningY,.06);
  }
  for(const [i,[a,b,c,d,y]] of roofPlant.entries())add('plant-'+i,rect(a,b,c,d),y,6.16);
  return records;
}
export function addBatteryRestaurant(tile){
  if(tile.tileId!==restaurantTile||tile.buildings.some(b=>b.id===restaurantId+'-room'))return tile;
  return {...tile,buildings:[...tile.buildings,...colliders()]};
}
