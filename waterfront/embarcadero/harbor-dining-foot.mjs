// Sidewalk fixtures on the signed south frontage of 3715/025. Measurements use
// the rendered model's coordinates: u from the south jamb, d positive indoors.
const south=[140.97,271.26], north=[131.72,261.75], grade=3.27;
const width=Math.hypot(north[0]-south[0],north[1]-south[1]);
const ux=(north[0]-south[0])/width, uz=(north[1]-south[1])/width;
const center=width/2, axis=center+.71, menu=center-1.60-.74;

function world(u,d) { return [south[0]+ux*u+uz*d,south[1]+uz*u-ux*d]; }
function rail(u1,d1,u2,d2,r,low,high) {
  const [x,z]=world(u1,d1), [endX,endZ]=world(u2,d2);
  const dx=endX-x, dz=endZ-z;
  return {x,z,dx,dz,length2:dx*dx+dz*dz,r,low:grade+low,high:grade+high};
}

const fixtures=[
  rail(menu-.247,-.812,menu+.247,-.812,.020,.34,1.041),
  ...[-.19,.19].map(off=>rail(menu+off,-.81,menu+off,-.49,.018,-.04,.90)),
  ...[center-1.60-.39,center+1.60+.42].map(u=>rail(u,-.26,u,-.26,.21,.015,.405)),
];
const pointOnDrum=t=>[axis+.81*Math.sin(t),.18-.81*Math.cos(t)];
for(const [a,b] of [[-.5*Math.PI,-.22*Math.PI],[.22*Math.PI,.50*Math.PI]]) {
  const n=Math.ceil((b-a)/.12);
  for(let i=0;i<n;i++) fixtures.push(rail(...pointOnDrum(a+(b-a)*i/n),
    ...pointOnDrum(a+(b-a)*(i+1)/n),.007,.02,2.17));
}
// Only the outward door leaf protrudes past the municipal building wall.
fixtures.push(rail(axis,.18,axis+.81*.95*Math.sin(.31),.18-.81*.95*Math.cos(.31),.01,.04,2.17));

// The walk controller accepts circles. The closest point of a fixed segment
// plus its thickness gives the contact normal for a capsule, including ends.
export function harborDiningFootObstacles(point) {
  if(Math.abs(point.x-136.345)>6.8 || Math.abs(point.z-266.505)>6.8) return [];
  const nearby=[];
  for(const s of fixtures){
    if(point.y!=null && (point.y>=s.high || point.y+1.7<s.low)) continue;
    const t=s.length2 ? Math.max(0,Math.min(1,((point.x-s.x)*s.dx+(point.z-s.z)*s.dz)/s.length2)) : 0;
    const x=s.x+t*s.dx,z=s.z+t*s.dz;
    if(Math.hypot(point.x-x,point.z-z)<=s.r+1.7) nearby.push({x,z,r:s.r});
  }
  return nearby;
}
