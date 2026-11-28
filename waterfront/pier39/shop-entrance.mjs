import outlines from './entrance-footprints.json' with {type:'json'};

// The south wall's along-axis starts at its west corner. Positive depth is indoors.
const [origin, east] = outlines.giftShop;
const width = Math.hypot(east[0]-origin[0], east[1]-origin[1]);
const ax = (east[0]-origin[0])/width, az = (east[1]-origin[1])/width;
export const frontage = {width, rotation:-Math.atan2(az,ax), floor:4.125, depth:3.55,
  inset:.26, leaf:.93, centres:[2.15,7.28], doorHeight:2.48};

export function shopPoint(along,depth) {
  return [origin[0]+ax*along+az*depth, origin[1]+az*along-ax*depth];
}
export function shopLocal(x,z) {
  const dx=x-origin[0], dz=z-origin[1];
  return [ax*dx+az*dz,az*dx-ax*dz];
}
export function shopFloor(x,z) {
  if (Math.abs(x+1467)>9 || Math.abs(z+1458)>6) return null;
  const [along,depth]=shopLocal(x,z);
  return along>=frontage.inset && along<=width-frontage.inset && depth>=0 && depth<=frontage.depth ? frontage.floor : null;
}

// Leave the sales floor in front of the rear stockroom. Narrow threshold walls
// between openings keep the solid lower panels and fixed sidelights impassable.
export function giftShopWalls() {
  const {inset,depth,centres,leaf}=frontage;
  const shell=[origin,shopPoint(inset,0),shopPoint(inset,depth),shopPoint(width-inset,depth),
    shopPoint(width-inset,0),...outlines.giftShop.slice(1)];
  const intervals=[[inset,centres[0]-leaf],[centres[0]+leaf,centres[1]-leaf],[centres[1]+leaf,width-inset]];
  return [shell,...intervals.map(([a,b])=>[shopPoint(a,0),shopPoint(b,0),shopPoint(b,.13),shopPoint(a,.13)])];
}

const giftDoorSite = { ...frontage, local:shopLocal, point:shopPoint,
  near:(x,z)=>Math.abs(x+1467)<=11 && Math.abs(z+1458)<=8, swing:1 };
export function createShopDoors(setAngle,site=giftDoorSite) {
  const angles=site.centres.map(()=>0), linger=angles.slice(), fullyOpen=Math.PI*.48;
  function step(dt,people) {
    for (let bank=0;bank<angles.length;bank++) {
      const centre=site.centres[bank];
      const approaching=people.some(p=>{
        if(!p || !site.near(p.x,p.z)) return false;
        const [s,d]=site.local(p.x,p.z);
        return Math.abs(s-centre)<1.85 && d> -2.45 && d<2.50;
      });
      linger[bank]=approaching?1.15:Math.max(0,linger[bank]-dt);
      const old=angles[bank];
      angles[bank]=linger[bank]?Math.min(fullyOpen,old+dt*2.15):Math.max(0,old-dt*1.1);
      if(old!==angles[bank]) setAngle(bank,angles[bank]);
    }
  }
  function nearby(point) {
    if(!site.near(point.x,point.z)) return [];
    const result=[];
    for(const [bank,centre] of site.centres.entries()) {
      for(const side of [-1,1]) for(let i=0;i<=6;i++) {
        const radius=site.leaf*i/6;
        const [x,z]=site.point(centre+side*(site.leaf-radius*Math.cos(angles[bank])),site.swing*radius*Math.sin(angles[bank]));
        result.push({x,z,r:.085});
      }
    }
    return result;
  }
  return {step,nearby};
}
