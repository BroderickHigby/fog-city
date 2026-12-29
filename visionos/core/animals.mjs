// The promenade's animals: the dogs its dog walkers lead and the pigeons pecking about the Ferry
// Building's plaza (waterfront/promenade/view.js render: "Dogs: at the walker's right hand, the
// leash's loop in it; a trot that follows the walk", and the flocks that "Peck about; step off from
// anyone (or the cab) closer than a metre and a half, then drift home"). The game's view poses them
// as it draws a frame, from the crowd's state, with no rule of the crowd's. That posing is
// browser-only code, so it is mirrored here, line for line, under a drift guard
// (visionos/tests/drift-guard.spec-node.mjs), once a tick after the crowd's step, as a frame of the
// page follows its ticks, with the cab for the page's camera.
// Pure data: no three.js, no DOM.

/**
 * view.js's numbers for the dogs: the dog's place beside its walker (right, ahead), the stride the
 * trot covers (the model's root extra `strideM`), the coat tints the model has (its root extra
 * `coatTints`), the ease (10 a second, at most 0.12 s a frame), the walk that counts (`w.v>.08`),
 * the keys of the trot (8 morph targets), the reach of the view (FAR_M).
 */
export const DOG_VIEW = Object.freeze({
  right: 0.57, ahead: 0.62, strideM: 0.62, keys: 8, ease: 10, frameMax: 0.12, walking: 0.08, farM: 175, phaseOf: 0.37, coats: 3,
});
/**
 * view.js's numbers for the pigeons: a bird's home within 0.4 to 2 m of its flock's spot, the people
 * it steps off from (within 60 m of the camera, closer than sqrt(2.2) m), the cab (3 m), the hop
 * (0.35 s, 1.1 m, 0.12 m up), the drift home (0.15 a second), the peck (a quarter second, then 0.6
 * to 3.6 s apart).
 */
export const PIGEON_VIEW = Object.freeze({ peopleM: 60, shy2: 2.2, cabM: 3, hop: 0.35, hopM: 1.1, lift: 0.12, home: 0.15, farM: 175 });
/** The kinds of animal a row tells. */
export const ANIMALS = Object.freeze({ dog: 0, pigeon: 1 });
/**
 * An animal's packed row (animalsPacked): its kind (ANIMALS), its key (a dog: its walker's place
 * among the crowd's people; a pigeon: its place in the flocks), where it stands, its heading, its
 * pose (a dog: its trot's phase, 0 to 1; a pigeon: 1 while it pecks), its weight (a dog: how far its
 * trot has eased in; a pigeon: 1) and its coat (a dog's tint; a pigeon's 0).
 */
export const ANIMAL_ROW = Object.freeze(['kind', 'key', 'x', 'y', 'z', 'heading', 'pose', 'weight', 'coat']);

// (view.js: `export const LOD0_M=70,FAR_M=175;`)
const FAR_M = DOG_VIEW.farM;
// (view.js: the hash its looks and flocks are picked by)
function hash(n){let h=n>>>0;h=Math.imul(h^(h>>>16),0x85ebca6b);h=Math.imul(h^(h>>>13),0xc2b2ae35);return (h^(h>>>16))>>>0;}
const unit=(n,salt)=>hash(n^salt)/4294967296;

/**
 * The dogs of the crowd's dog walkers (view.js: `const dogWalkers=state.people.filter(w=>w.dog);`,
 * each with its stride `{phase:(w.id*.37)%1,x:NaN,z:NaN,weight:0}`). `people`: the crowd's people.
 * Returns { pose(surface, time, cx, cz), rows(out), count }.
 */
export function createDogs(people, { tints = DOG_VIEW.coats } = {}) {
  const dogWalkers = [], keys = [];
  people.forEach((w, index) => { if (w.dog) { dogWalkers.push(w); keys.push(index); } });
  const strides=dogWalkers.map(w=>({phase:(w.id*.37)%1,x:NaN,z:NaN,weight:0}));
  const dogStride = DOG_VIEW.strideM;
  const poses = dogWalkers.map(() => ({ x: 0, y: 0, z: 0, h: 0, drawn: false }));
  /**
   * A drawn frame's dogs (view.js render) at the view's `time`, the camera at (cx, cz): `surface(x,
   * z, base)` the crowd's (state.surface). Only a dog whose walker is within FAR_M of the camera
   * either way is drawn and moves its trot on (view.js: `if(Math.abs(w.x-cx)>FAR_M||Math.abs(w.z-cz)>FAR_M)return;`).
   */
  function pose(surface, time, cx, cz) {
      dogWalkers.forEach((w,k)=>{
        const at = poses[k];
        at.drawn = false;
        if(Math.abs(w.x-cx)>FAR_M||Math.abs(w.z-cz)>FAR_M)return;
        const h=w.heading,fx=Math.sin(h),fz=-Math.cos(h),rx=-fz,rz=fx,x=w.x+rx*.57+fx*.62,z=w.z+rz*.57+fz*.62;
        const dy=surface(x,z,w.base??0);
        at.x = x; at.y = dy; at.z = z; at.h = h; at.drawn = true;
        const gait=strides[k], distance=Math.hypot(x-gait.x,z-gait.z);
        gait.x=x; gait.z=z;
        if(Number.isFinite(distance)&&distance<.5)gait.phase=(gait.phase+distance/dogStride)%1;
        const elapsed=Math.max(0,Math.min(.12,time-(gait.time??time)));
        gait.time=time;
        gait.weight+=((w.v>.08?1:0)-gait.weight)*-Math.expm1(-elapsed*10);
      });
  }
  /**
   * The dogs the last frame drew, ANIMAL_ROW each, in the order of their walkers (view.js: the
   * dogs within FAR_M of the camera either way, `dogs.count=n`, one instanced draw of them).
   */
  function rows(out) {
    dogWalkers.forEach((w, i) => {
      const at = poses[i];
      if (!at.drawn) return;
      out.push(ANIMALS.dog, keys[i], at.x, at.y, at.z, at.h, strides[i].phase, strides[i].weight, w.id % tints);
    });
  }
  return { pose, rows, count: dogWalkers.length, strides: () => strides };
}

/**
 * The trot's eight key weights the view gives a dog at its phase and weight (view.js render:
 * `const sample=gait.phase*8, key=Math.floor(sample), mix=sample-key;` and the two keys either
 * side of it weighted by how near), which its shader adds to the standing shape. The app makes
 * its meshes by them (the kit's AnimalShape), held to these numbers.
 */
export function dogWeights(phase, weight) {
  const gait = { phase, weight }, weights = new Array(DOG_VIEW.keys).fill(0);
        const sample=gait.phase*8, key=Math.floor(sample), mix=sample-key;
        weights.fill(0);
        weights[key]=gait.weight*(1-mix);
        weights[(key+1)%8]=gait.weight*mix;
  return weights;
}

/**
 * The pigeons of the crowd's flocks (view.js: `state.pigeons`, each `{x, z, count, s}`), each bird
 * at home where the view first puts it. Returns { pose(surface, cab, near, dt, time), rows(out, cx, cz), flock }.
 * `near`: those the view lists from its camera, nearest first (view.js `list`: `{w, d}` each).
 */
export function createPigeons(flocks) {
  const flock=[];
  for(const f of flocks)for(let i=0;i<f.count;i++){
    const a=unit(i*31+f.s|0,8)*Math.PI*2,r=.4+1.6*Math.sqrt(unit(i*31+f.s|0,9));
    flock.push({hx:f.x+Math.cos(a)*r,hz:f.z+Math.sin(a)*r,x:0,z:0,h:unit(i+f.s|0,10)*6.28,hop:0,peck:unit(i,11)*3,seed:i*977+f.s|0});
  }
  for(const p of flock){p.x=p.hx;p.z=p.hz;}
  const poses = flock.map(() => ({ y: 0, peck: 0 }));
  /** A drawn frame's pigeons (view.js render), `dt` after the last, at the view's `time`, round the cab (`car`). */
  function pose(surface, car, list, dt, time) {
      const pcells=list.filter(it=>it.d<60);
      flock.forEach((p,i)=>{
        // Peck about; step off from anyone (or the cab) closer than a metre and a half, then drift home.
        let away=null;
        for(const it of pcells){const dx=p.x-it.w.x,dz=p.z-it.w.z;if(dx*dx+dz*dz<2.2){away={dx,dz};break;}}
        if(!away&&Math.hypot(p.x-car.x,p.z-car.z)<3)away={dx:p.x-car.x,dz:p.z-car.z};
        if(away&&p.hop<=0){const l=Math.hypot(away.dx,away.dz)||1;p.tx=p.x+away.dx/l*1.1;p.tz=p.z+away.dz/l*1.1;p.hop=.35;p.h=Math.atan2(away.dx,-away.dz);}
        if(p.hop>0){p.hop-=dt;const k=Math.min(1,dt/.35*1.4);p.x+=(p.tx-p.x)*k;p.z+=(p.tz-p.z)*k;}
        else if(Math.hypot(p.hx-p.x,p.hz-p.z)>.05){p.x+=(p.hx-p.x)*Math.min(1,dt*.15);p.z+=(p.hz-p.z)*Math.min(1,dt*.15);}
        const lift=p.hop>0?Math.sin(Math.max(0,p.hop)/.35*Math.PI)*.12:0;
        poses[i].y = surface(p.x,p.z,0)+lift;
        p.peck-=dt;if(p.peck<-.25)p.peck=.6+3*unit(p.seed+Math.floor(time),12);
        poses[i].peck = p.hop>0?0:p.peck<0?1:0;
      });
  }
  /**
   * The pigeons, ANIMAL_ROW each, in the flocks' order: every one while any is within the view's
   * reach of (cx, cz), none otherwise (view.js: `pigeons.visible=flock.some(p=>Math.hypot(p.x-cx,p.z-cz)<FAR_M)`).
   */
  function rows(out, cx, cz) {
    if (!flock.some(p=>Math.hypot(p.x-cx,p.z-cz)<PIGEON_VIEW.farM)) return;
    flock.forEach((p, i) => {
      out.push(ANIMALS.pigeon, i, p.x, poses[i].y, p.z, p.h, poses[i].peck, 1, 0);
    });
  }
  return { pose, rows, flock };
}

/**
 * The crowd's surface for a list of animals asked in the same order each frame, each animal's last
 * answer kept while it stands where it stood (the surface is the ground's, the kerbs' and the
 * decks', none of which moves): `begin()` before each frame's first.
 */
function heldGround(surface, count) {
  const held = Array.from({ length: count }, () => ({ x: NaN, z: NaN, base: NaN, y: 0 }));
  let at = 0;
  const ground = (x, z, base) => {
    const h = held[at++];
    if (!h) return surface(x, z, base);
    if (h.x !== x || h.z !== z || h.base !== base) { h.x = x; h.z = z; h.base = base; h.y = surface(x, z, base); }
    return h.y;
  };
  ground.begin = () => { at = 0; };
  return ground;
}

/**
 * The promenade's animals over a crowd: its dogs and its pigeons, posed once a drawn frame as the
 * view poses them (its clock counts from the first). `crowd`: the crowd's state (people, pigeons,
 * surface). Returns { pose(car, list, dt), packed(cx, cz), dogs, pigeons }.
 */
export function createAnimals(crowd) {
  const dogs = createDogs(crowd.people), pigeons = createPigeons(crowd.pigeons ?? []);
  const dogGround = heldGround(crowd.surface, dogs.count), pigeonGround = heldGround(crowd.surface, pigeons.flock.length);
  // (no one the view lists is further than PIGEON_VIEW.peopleM from the cab, nor steps a bird off
  // from further than sqrt(shy2) from it: while every bird is further than both from the cab, no
  // one listed can be near one, and the list need not be made)
  const shyReach = PIGEON_VIEW.peopleM + Math.sqrt(PIGEON_VIEW.shy2) + 0.5;
  let time = 0, posed = false;
  return {
    dogs, pigeons,
    /** A drawn frame, `dt` after the last, the cab at `car`; `listOf()` makes the list of those near (the view's `list`, nearest first). */
    pose(car, listOf, dt) {
      time += dt;
      posed = true;
      dogGround.begin();
      dogs.pose(dogGround, time, car.x, car.z);
      const near = pigeons.flock.some((p) => Math.hypot(p.x - car.x, p.z - car.z) < shyReach);
      pigeonGround.begin();
      pigeons.pose(pigeonGround, car, near ? listOf() : [], dt, time);
    },
    /** The rows of both kinds round (cx, cz); none before the first pose (the view draws nothing before its first frame). */
    packed(cx, cz) {
      const out = [];
      if (!posed) return out;
      dogs.rows(out);
      pigeons.rows(out, cx, cz);
      return out;
    },
  };
}
