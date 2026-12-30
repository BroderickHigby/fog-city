// The solid pieces of the city's own places along the drive, as the web game's cab meets them:
// main.js nearbyObjects asks, after the street furniture kit and before the roadside, `...westBluff.nearby(point),
// ...lagoonWalk.nearby(point), ...turnaround.nearby(point), ...hydePier.nearby(point), ...bakeryCourt.nearby(point),
// ...wharfWheels.nearby(point), ...skyStarBoarding.nearby(point), ...pier41Plaza.nearby(point),
// ...littleEmbarcadero.nearby(point)`. Each place's nearby is mirrored here word for word (the drift
// guard pins each one in its file), on the circles the slice carries from the place as the game made
// it (tools/game-places.mjs, export-slice.mjs placeContactsRecord, which fails unless these lists equal
// the game's own at every point 2 m along the drive's ways and 1 m across, out to where it turns the
// cab back).
//
// West Bluff's shop door is the game's own: marine-drive/shop-visitor.js runs here as it runs there,
// its visitor walking in and out and opening the leaf, stepped once a tick with the cab
// (main.js `westBluff.tick(walking.player ?? car,car,walking.player,DT)`), so the leaf's circles stand
// where its angle puts them; the visitor's feet are on the bluff's decks as west-bluff.js deckAt finds
// them (the wharf, the hut and its ramp, the promenade's floor triangles the slice carries); its visitor is among the circles as in the game (a person, whom the
// car's own list leaves out, main.js `nearbyObjects(car).filter(o => !o.person)`). The lagoon walk's
// ten walkers are made and stepped as fishermans-wharf/lagoon-walk.js makes and ticks them (word for
// word below), each tick just before the shop's visitor (main.js `const lagoonVisitors=lagoonWalk.tick(
// walking.player ?? car,car,walking.player,DT);`). Both are among the crowd's guests and drawn as its
// people (drive-core.mjs); the hut's door is drawn shut (the scenery's).
import { shopVisitor } from '../../waterfront/marine-drive/shop-visitor.js';
import { insideWharf, hutLocal, hutPoint, hutLength, hutWidth } from '../../waterfront/marine-drive/west-bluff-site.mjs';

/** main.js nearbyObjects' order of the places. */
export const PLACE_ORDER = Object.freeze(['westBluff', 'lagoonWalk', 'turnaround', 'hydePier', 'bakeryCourt', 'wharfWheels', 'skyStarBoarding', 'pier41Plaza', 'littleEmbarcadero']);

const NONE = Object.freeze([]);

// marine-drive/west-bluff.js: "Reuse a cell for exact triangle support and the small colliders around the observer."
function grid() {
  const cells=new Map(),key=(x,z)=>Math.floor(x/8)*4096+Math.floor(z/8);
  function put(x,z,value){const k=key(x,z);if(!cells.has(k))cells.set(k,[]);cells.get(k).push(value);}
  return {put,get:(x,z)=>cells.get(key(x,z))??[]};
}

/**
 * The places from the slice's record (null: none, an older slice): { nearby(point) }, the circles a
 * car meets near `point` ({ x, z }) in main.js's order, each list the game's own. `ground` is main.js's
 * `ground`, `walkway` the lagoon walkers' (main.js `(x,z) => curbTop(x,z) ?? curbs.stream.stoneTop(x,z)
 * ?? ground(x,z)`).
 */
export function createPlaceContacts(record, { ground = () => 0, walkway = ground, street = null } = {}) {
  if (!record) return { nearby: () => [], step() {}, visitors: () => NONE };
  const P = record.places;

  // marine-drive/west-bluff.js: grid() with `key=(x,z)=>Math.floor(x/8)*4096+Math.floor(z/8)`, its
  // obstacles' cells as the slice carries them
  const bluffCells = new Map(P.westBluff.cells.map(([k, list]) => [k, list]));
  const bluffKey = (x, z) => Math.floor(x / 8) * 4096 + Math.floor(z / 8);
  const obstacles = { get: (x, z) => bluffCells.get(bluffKey(x, z)) ?? NONE };
  // (west-bluff.js: `const shop=shopVisitor((x,z)=>deckAt(x,z)??ground(x,z),hut.setDoor);`: the visitor's
  // height alone takes the decks, and the door's drawing is the hut's, not drawn here)
  // (west-bluff.js deckAt word for word: the wharf's deck, the hut's floor and ramp, then the highest of
  // the bluff's floor triangles, each held as supportTri holds it; the deck's height and the triangles as
  // the game made them, the slice's `deckY` and `floors`)
  const hutFloor = P.westBluff.hutFloor, deckY = P.westBluff.deckY;
  const floors = grid();
  function supportTri(a,b,c) {
    const [ax,ay,az]=a,bx=b[0]-ax,bz=b[2]-az,cx=c[0]-ax,cz=c[2]-az;
    const determinant=bx*cz-bz*cx;
    if(Math.abs(determinant)<.0001)return;
    const contains=(x,z)=>{
      const u=((x-ax)*cz-(z-az)*cx)/determinant,v=(bx*(z-az)-bz*(x-ax))/determinant;
      if(u>=-.00001&&v>=-.00001&&u+v<=1.00001)return ay+u*(b[1]-ay)+v*(c[1]-ay);
    };
    const xs=[ax,b[0],c[0]],zs=[az,b[2],c[2]];
    for(let i=Math.floor(Math.min(...xs)/8);i<=Math.floor(Math.max(...xs)/8);i++)
      for(let j=Math.floor(Math.min(...zs)/8);j<=Math.floor(Math.max(...zs)/8);j++)floors.put(i*8,j*8,contains);
  }
  for (const [a, b, c] of P.westBluff.floors ?? NONE) supportTri(a, b, c);
  const wharfFloor=(x,z)=>deckY-.0025*Math.max(0,Math.min(105,(x+6777)*.475-(z+1445)*.88));
  function deckAt(x,z){
    if(x< -7412||x> -6665||z< -1735||z> -1387)return undefined;
    if(insideWharf(x,z))return wharfFloor(x,z);
    if(x>=-6797&&x<=-6767&&z>=-1434&&z<=-1411){
      const [u,v]=hutLocal(x,z);
      if(u>=.24&&u<=hutLength&&Math.abs(v)<=hutWidth/2)return hutFloor;
      if(u>=-1.32&&u<.24&&Math.abs(v)<=1.55){
        const t=(u+1.32)/1.56,toe=ground(...hutPoint(-1.32,v))+.085;
        return toe+(hutFloor-toe)*t;
      }
    }
    let highest=-Infinity;
    for(const triangle of floors.get(x,z)){
      const y=triangle(x,z);if(y!==undefined)highest=Math.max(highest,y);
    }
    return Number.isFinite(highest)?highest:undefined;
  }
  const shop = shopVisitor(deckY === undefined ? ground : (x,z)=>deckAt(x,z)??ground(x,z), () => {});
  function westBluff({ x, z }) {
    if (x < -7415 || x > -6660 || z < -1741 || z > -1382) return NONE;
    const close = shop.nearby({ x, z });
    for (let i = Math.floor((x - 5) / 8); i <= Math.floor((x + 5) / 8); i++)
      for (let j = Math.floor((z - 5) / 8); j <= Math.floor((z + 5) / 8); j++)
        for (const obstacle of obstacles.get(i * 8, j * 8))
          if (Math.abs(x - obstacle.x) < 5 && Math.abs(z - obstacle.z) < 5) close.push(obstacle);
    return close;
  }

  // fishermans-wharf/lagoon-walk.js: its guardrails' circles, and its walkers made, placed and stepped as
  // addLagoonWalk makes, places and ticks them (an older slice without the routes: no walkers)
  const envelope = P.lagoonWalk.envelope;
  const people = [];
  const LANE = P.lagoonWalk.lane ?? 0;
  const TURN = Math.PI * LANE;
  const height = walkway;
  function linePath(points) {
    const segments = [];
    let length = 0;
    for (let i=1; i<points.length; i++) {
      const [x,z]=points[i-1], [bx,bz]=points[i];
      const dx=bx-x, dz=bz-z, span=Math.hypot(dx,dz);
      segments.push({ x,z,dx:dx/span,dz:dz/span, start:length, end:length+span });
      length+=span;
    }
    function at(distance,offset=0) {
      const s=segments.find(item=>distance<=item.end)??segments.at(-1);
      return { x:s.x+s.dx*(distance-s.start)-s.dz*offset, z:s.z+s.dz*(distance-s.start)+s.dx*offset,
        heading:Math.atan2(s.dx,-s.dz) };
    }
    return {length,at};
  }
  for(const row of P.lagoonWalk.routes ?? []) {
    const path=linePath(row.line);
    for(let i=0;i<row.count;i++){
      const forward=i%2===0, station=(i+.5)*path.length/row.count;
      people.push({id:760100+people.length,path,travel:forward ? station : 2*path.length+TURN-station,
        cruise:.86+(i%3)*.15,v:0,type:'walker',tote:i%4===1,knockable:true});
    }
  }
  function place(p) {
    const length=p.path.length,lap=2*(length+TURN),travel=p.travel%lap;
    let station,offset,yaw;
    if(travel<=length){
      station=travel;offset=-LANE;yaw=0;
    }else if(travel<length+TURN){
      yaw=(travel-length)/LANE;station=length+LANE*Math.sin(yaw);offset=-LANE*Math.cos(yaw);
    }else if(travel<=2*length+TURN){
      station=2*length+TURN-travel;offset=LANE;yaw=Math.PI;
    }else{
      yaw=Math.PI+(travel-2*length-TURN)/LANE;station=LANE*Math.sin(yaw);offset=-LANE*Math.cos(yaw);
    }
    const at=p.path.at(station,offset);
    p.x=at.x;p.z=at.z;p.y=height(at.x,at.z);p.heading=at.heading+yaw;
  }
  for(const p of people)place(p);
  const inArea=({x,z})=>x>=-2152&&x<=-1984&&z>=-1515&&z<=-1377;
  function lagoonWalk(point) {
    if(!inArea(point))return NONE;
    const close=p=>Math.abs(p.x-point.x)<6 && Math.abs(p.z-point.z)<6;
    return envelope.filter(close).concat(people.filter(close).map(p=>({x:p.x,z:p.z,r:.32,person:true})));
  }
  function tick(view,car,player,dt) {
    if(Math.abs(view.x+2070)>260 || Math.abs(view.z+1440)>260)return [];
    for(const p of people){
      if(p.fall)continue; // (stepping aside, or knocked over: promenade/tumble.mjs brings them back)
      const fx=Math.sin(p.heading),fz=-Math.cos(p.heading);
      const ahead=(other,radius)=>{
        if(!other || other===p) return false;
        const dx=other.x-p.x,dz=other.z-p.z;
        const along=dx*fx+dz*fz;
        return along>=-.15 && along<radius+.65 && Math.abs(dx*fz-dz*fx)<radius;
      };
      const blocked=ahead(car,1.55)||ahead(player,.57)||people.some(other=>ahead(other,.53));
      p.v=blocked ? 0 : p.cruise;
      p.travel+=p.v*dt;
      place(p);
    }
    return people;
  }

  // hyde-pier/park-sign.js nearby, the turnaround's entrance
  const ring = P.turnaround.entrance.ring, s = P.turnaround.entrance.sign;
  const box = ring.reduce((b, [x, z]) => [Math.min(b[0], x), Math.min(b[1], z), Math.max(b[2], x), Math.max(b[3], z)], [Infinity, Infinity, -Infinity, -Infinity]);
  const entrance = {
    nearby(p) {
      if (p.x < box[0] - 5 || p.x > box[2] + 5 || p.z < box[1] - 5 || p.z > box[3] + 5) return [];
      const out = [];
      for (let i = 0; i < 4; i++) {
        const a = ring[i], b = ring[(i + 1) % 4], dx = b[0] - a[0], dz = b[1] - a[1];
        const t = Math.max(0, Math.min(1, ((p.x - a[0]) * dx + (p.z - a[1]) * dz) / (dx * dx + dz * dz)));
        out.push({ x: a[0] + t * dx, z: a[1] + t * dz, r: 0.12, person: false });
      }
      // (`const [sx, sz] = bedPoint(...)`: the sign's place as the game made it)
      const [sx, sz] = s;
      out.push({ x: sx, z: sz, r: 0.3, person: false });
      return out;
    },
  };
  // hyde-pier/turnaround.js nearby
  const fixed = P.turnaround.fixed, fence = P.turnaround.fence;
  function turnaround(p) {
    if (p.x < -2449 || p.x > -2381 || p.z < -1313 || p.z > -1244) return entrance.nearby(p);
    const out = fixed.filter((o) => Math.abs(p.x - o.x) < 7 && Math.abs(p.z - o.z) < 7);
    for (const [a, b, r] of fence) {
      const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((p.x - a[0]) * dx + (p.z - a[1]) * dz) / (dx * dx + dz * dz)));
      const x = a[0] + t * dx, z = a[1] + t * dz; if (Math.hypot(p.x - x, p.z - z) < 4) out.push({ x, z, r, person: false });
    }
    out.push(...entrance.nearby(p));
    return out;
  }

  // hyde-pier/pier.js nearby
  const pierObstacles = P.hydePier.obstacles, barriers = P.hydePier.barriers;
  function hydePier(p) {
    if (p.x < -2577 || p.z < -1644 || p.x > -2371 || p.z > -1360) return NONE;
    const out = pierObstacles.filter((o) => Math.abs(p.x - o.x) < 6 && Math.abs(p.z - o.z) < 6);
    for (const { a, b, r } of barriers) {
      if (p.x < Math.min(a[0], b[0]) - 5 || p.x > Math.max(a[0], b[0]) + 5 || p.z < Math.min(a[2], b[2]) - 5 || p.z > Math.max(a[2], b[2]) + 5) continue;
      const dx = b[0] - a[0], dz = b[2] - a[2], t = Math.max(0, Math.min(1, ((p.x - a[0]) * dx + (p.z - a[2]) * dz) / (dx * dx + dz * dz)));
      out.push({ x: a[0] + t * dx, z: a[2] + t * dz, r, person: false });
    }
    return out;
  }

  // pier45/bakery-court.js nearby
  const courtFixed = P.bakeryCourt.fixed;
  function bakeryCourt(p) {
    if (p.x < -1892 || p.x > -1852 || p.z < -1474 || p.z > -1449) return NONE;
    return courtFixed.filter((o) => Math.abs(p.x - o.x) < 6.5 && Math.abs(p.z - o.z) < 6.5);
  }

  // pier45/wharf-wheels.js nearby (its one post, the same each time)
  const SIGN = P.wharfWheels.sign, signPost = P.wharfWheels.signPost;
  const wharfWheels = (point) => (Math.abs(point.x - SIGN.x) < 7 && Math.abs(point.z - SIGN.z) < 7 ? [signPost] : NONE);

  // pier45/skystar-boarding.js nearby
  const WHEEL = P.skyStarBoarding.wheel, circles = P.skyStarBoarding.circles;
  function skyStarBoarding(p) {
    if (Math.abs(p.x - WHEEL.x) > 39 || Math.abs(p.z - WHEEL.z) > 26) return NONE;
    return circles.filter((b) => Math.abs(p.x - b.x) < 7 && Math.abs(p.z - b.z) < 7);
  }

  // pier41/plaza.js nearby
  const plaza = P.pier41Plaza.obstacles;
  function pier41Plaza(point) {
    if (point.x < -1660 || point.x > -1580 || point.z < -1502 || point.z > -1450) return NONE;
    return plaza.filter((p) => Math.abs(point.x - p.x) < 7 && Math.abs(point.z - p.z) < 7);
  }

  // pier45/little-embarcadero.js nearby
  const little = P.littleEmbarcadero.obstacles;
  function littleEmbarcadero(p) {
    if (p.x < -1806 || p.x > -1682 || p.z < -1508 || p.z > -1478) return NONE;
    return little.filter((o) => Math.abs(o.x - p.x) < 7 && Math.abs(o.z - p.z) < 7);
  }

  // (wharf-west/index.js, `street` Jefferson Street's props, core/jefferson.mjs: `hydePier.nearby = (p) => [...own(p), ...street.nearby(p)];`)
  const hyde = street ? (p) => { const own = hydePier(p), props = street.nearby(p); return props.length ? (own.length ? own.concat(props) : props) : own; } : hydePier;
  const asks = [westBluff, lagoonWalk, turnaround, hyde, bakeryCourt, wharfWheels, skyStarBoarding, pier41Plaza, littleEmbarcadero];
  let lagoonVisitors = NONE, shopVisitors = NONE;
  return {
    /** main.js nearbyObjects' part of the places, in its order. */
    nearby(point) {
      let out = null;
      for (const ask of asks) {
        const got = ask(point);
        if (got.length) (out ??= []).push(...got);
      }
      return out ?? NONE;
    },
    /**
     * One tick of the places that move (main.js step: `const lagoonVisitors=lagoonWalk.tick(walking.player ?? car,car,walking.player,DT);
     * const shopVisitors=westBluff.tick(walking.player ?? car,car,walking.player,DT);`, no one on foot): who each now has out.
     */
    step(car, dt) {
      lagoonVisitors = tick(car, car, undefined, dt);
      shopVisitors = shop.step(car, car, undefined, dt);
    },
    /** The lagoon walk's walkers and West Bluff's shop visitor out after the last step, in main.js's guests' order. */
    visitors: () => (lagoonVisitors.length || shopVisitors.length ? lagoonVisitors.concat(shopVisitors) : NONE),
    /** The lagoon walk's walkers, out or not (for the checks). */
    lagoon: people,
    /** West Bluff's decks, as west-bluff.js deckAt (for the checks). */
    deckAt,
    /** West Bluff's shop: its visitor and door (shop-visitor.js info). */
    shop: () => shop.info(),
    /** Each place's own answer (for the checks). */
    each: { westBluff, lagoonWalk, turnaround, hydePier: hyde, bakeryCourt, wharfWheels, skyStarBoarding, pier41Plaza, littleEmbarcadero },
  };
}
