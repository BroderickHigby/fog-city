// The Marina Run Club warming up by its bench beside the trail (waterfront/marina-trail/run-club.js):
// its leader on the bench and sixteen runners round it in two rings, doing jumping jacks; the coffee
// truck and the two A-frame boards a car knocks about (knockables/knocks.mjs). Its people, places and
// circles are the module's own lines, mirrored here word for word under the drift guard (the module
// builds its bodies and props in the page, so the drive cannot run it as it is), and held to the
// game's own createRunClub, made in Node, by run-club.spec-node.mjs.
//
// What the core keeps of it:
// - `nearby(point)`, the run club's part of main.js nearbyObjects (asked first, before the street
//   furniture kit): the runners within 8 m as people, the truck's and the boards' footprints where
//   they stand now (knock-tagged: the car's own list leaves them to the knocks), and the green's
//   visitors' (core/green-visitors.mjs, made by the drive core and handed in as `social`; the
//   club updates them first of all, as run-club.js does);
// - `people()`, who the crowd's tumble may knock over (main.js `promenade.state.others =
//   runClub.people().concat(...)`), while the club is drawn (its camera within 265 m of the bench);
// - its loose things, one source of the knockables, added where main.js creates the club (after the
//   street furniture layer's, before the street furniture kit's);
// - `packed(record)`: the runners as the near bodies' rows (core/near-bodies.mjs NEAR_ROW), each in
//   their own runner body playing the jumping jack the club bakes for it (jumping-jack.mjs bakeJack,
//   baked by tools/game-near-bodies.mjs into the near clips file), at the time and pace run-club.js
//   sets its mixer, lifted by the clip's own root track; the leader's the standing one, on the bench;
// - `fallsPacked(record)`: a runner knocked over, as the near bodies' falls (core/near-bodies.mjs
//   NEAR_FALL): run-club.js `const w=a.person,down=!!w.fall?.points;` and `if(down)a.body.pose(a.model,w);`
//   after the clips, which the app does from it.
import { RUNNERS } from '../../waterfront/promenade/runners/index.js';
import { footprint, weightOf } from '../../waterfront/knockables/weights.mjs';
import { packNearFall } from './near-falls.mjs';

const bench = [-4263,-1183], truck = [-4278.93,-1183.05];
// What a car moves here (knockables/knocks.mjs): the truck and the two A-frame boards. The truck's own
// board is part of its file; its middle in the file is TRUCK_BOARD.
const TRUCK_YAW = -Math.PI/2, TRUCK_BOARD = [2.05,-1.315];
const BENCH_KEY = 'kit:run-club-bench:bench-promenade';
const loose = {
  truck:{ key:'run-club:truck', kind:'coffee-truck', x:truck[0], z:truck[1], yaw:TRUCK_YAW, lift:.02 },
  truckBoard:{ key:'run-club:truck-board', kind:'sandwich-board', x:truck[0]-TRUCK_BOARD[1], z:truck[1]+TRUCK_BOARD[0], yaw:TRUCK_YAW, lift:.02, size:[.62,.92,.43] },
  clubBoard:{ key:'run-club:board', kind:'sandwich-board', x:bench[0]+1, z:bench[1]+4.15, yaw:0, lift:.045, size:[.82,.91,.4] },
};
const positions = [{ x:bench[0], z:bench[1], leading:true, outfit:'tee-teal' }];
for (const [count,radius] of [[7,3.25],[9,5.25]]) {
  for (let i=0;i<count;i++) {
    const t = (i/(count-1)-.5)*Math.PI*.94 + (count===7?.018:-.02);
    positions.push({ x:bench[0]+radius*Math.cos(t), z:bench[1]+radius*Math.sin(t),
      outfit:RUNNERS[(positions.length*3+1)%RUNNERS.length].id });
  }
}

/** Where the club warms up: its bench, its people's places and outfits (the leader first), its loose things. */
export const RUN_CLUB = Object.freeze({
  bench: Object.freeze([...bench]), positions: Object.freeze(positions.map((p) => Object.freeze({ ...p }))), benchKey: BENCH_KEY,
  loose: Object.freeze(Object.fromEntries(Object.entries(loose).map(([name, it]) => [name, Object.freeze({ ...it })]))),
  /** run-club.js: `group.visible=Math.hypot(camera.x-bench[0],camera.z-bench[1])<265;` */
  drawM: 265,
  /** The near clips' names of the two jumping jacks (game-near-bodies.mjs runClubClips): the runners', and the leader's on the bench. */
  clips: Object.freeze({ jack: 'jumping-jack', standing: 'jumping-jack:standing' }),
});

/**
 * The run club on the drive's ground (main.js: `createRunClub(scene,ground,marinaSeed,knocks)`, the
 * game's `ground`), its loose things added to `knocks`. `step(view, dt)` is the club's update for
 * one tick with the cab for its camera; `nearby(point)`, `people()`, `items`, `packed(record)`.
 * `social`: the green's visitors (core/green-visitors.mjs createGreenVisitors), which run-club.js makes
 * itself (`const social=createGreenVisitors(scene,ground,socialSeed);`); none without.
 */
export function createRunClub(ground, { knocks = null, social: visitors = null } = {}) {
  // What the player's car does to them is promenade/tumble.mjs: a fall, or a step aside.
  const people=positions.map((p,i)=>({id:761000+i,x:p.x,z:p.z,v:0,type:'walker',knockable:true,
    y:ground(p.x,p.z)+.05,heading:p.leading?Math.PI/2:-Math.atan2(p.x-bench[0],p.z-bench[1])}));
  // (the bench is the street furniture kit's, and a car knocks it away: a second, fixed one here stopped a car dead)
  const benchGone=()=>!!knocks?.pose(BENCH_KEY);
  const items=Object.fromEntries(Object.entries(loose).map(([name,it])=>[name,{...it,y:ground(it.x,it.z)+it.lift}]));
  const movable=Object.values(items);
  knocks?.add({near:(p,reach)=>movable.filter(it=>Math.abs(it.x-p.x)<reach+4&&Math.abs(it.z-p.z)<reach+4)});
  // (walkers go around the truck where it stands now; a board that was hit is no longer in the way)
  const contacts=()=>movable.flatMap(it=>{
    const pose=knocks?.pose(it.key);
    if(pose&&it!==items.truck)return [];
    const [qx,qy,qz,qw]=pose?.q??[0,Math.sin(it.yaw/2),0,Math.cos(it.yaw/2)];
    const yaw=Math.atan2(2*(qx*qz+qw*qy),1-2*(qx*qx+qy*qy));
    return footprint(pose?.x??it.x,pose?.z??it.z,yaw,it.size??weightOf(it.kind).size).map(c=>({...c,...(knocks?{knock:it.key}:{})}));
  });
  // The runners' bodies as run-club.js's actors keep them: each mixer's jumping jack started at `i*.137`
  // and played at `.87+(i%5)*.029`, a run once they are on their way (aside, or back to their place),
  // stepped while the club is drawn. (The page loads the bodies the first time it is drawn; the
  // headset has them already.)
  const actors = positions.map((p, i) => ({ person: people[i], jack: i * .137, scale: .87 + (i % 5) * .029, run: null, stage: p.leading ? .461 : 0, homeX: null, homeZ: null }));
  let visible = false;
  // (the green's visitors, or none: none on the green, none among the circles)
  const social = visitors ?? { step() {}, nearby: () => [], people: () => [] };
  // (run-club.js update's `taken`: a runner a robot has taken, robot-uprising/, main.js `gunplay?.active?gunplay.taken:undefined`;
  // the headset has no uprising, so nobody is)
  const robot = () => false;
  return {
    /** run-club.js update(dt,camera) for one tick (the view's camera: the cab). */
    step(view, dt) {
      // (run-club.js update: `social.update(dt,camera,taken);` first of all)
      social.step(view, dt);
      visible = Math.hypot(view.x - bench[0], view.z - bench[1]) < 265;
      if (!visible) return;
      for (const a of actors) {
        const w = a.person;
        // On their own way (aside, or back to their place) they jog; the rest of the time they jump.
        const go = w.v > .1;
        if (go !== (a.run !== null)) a.run = go ? 0 : null;
        a.jack += dt * a.scale;
        if (a.run !== null) a.run += dt * a.scale;
        a.homeX ??= w.x; a.homeZ ??= w.z;
      }
    },
    nearby:p=>Math.hypot(p.x-bench[0],p.z-bench[1])<34?[...people.filter(w=>Math.hypot(p.x-w.x,p.z-w.z)<8&&!robot(w.id)).map(w=>({x:w.x,z:w.z,r:.33,person:true})),...contacts(),...social.nearby(p)]:social.nearby(p),
    people:()=>visible?people.concat(social.people()):social.people(),
    /** The loose things, as the knocks have them (for the knocks' drawing). */
    items: movable,
    /** Whether the club is drawn (its camera within 265 m of the bench). */
    get visible() { return visible; },
    /**
     * The runners drawn, as near bodies' rows (NEAR_ROW, then NEAR_PLAY each), with `record` the
     * scene's near bodies (`runners[i].runClub`: each runner body's jumping jacks, their places among
     * its clips and their root's lift); none while the club is not drawn.
     */
    packed(record) {
      if (!visible || !record?.runners?.length) return [];
      const out = [], gone = benchGone(), base = record.bodies.length;
      positions.forEach((p, i) => {
        const a = actors[i], w = a.person, r = record.runners.findIndex((b) => b.id === p.outfit), club = record.runners[r]?.runClub;
        const jack = club?.[p.leading ? 'standing' : 'jack'];
        if (!jack) return;
        // (run-club.js: `const off=Math.min(1,Math.hypot(w.x-(a.homeX??=w.x),w.z-(a.homeZ??=w.z))/.4);
        // a.anchor.position.set(w.x,ground(w.x,w.z)+.05+(gone?0:a.stage)*(1-off),w.z);a.anchor.rotation.y=-w.heading;`)
        const off = Math.min(1, Math.hypot(w.x - (a.homeX ?? w.x), w.z - (a.homeZ ?? w.z)) / .4);
        const y = ground(w.x, w.z) + .05 + (gone ? 0 : a.stage) * (1 - off);
        if (a.run !== null) {
          // (the jumping jack's weight 0 and the run playing: the root where the body was made)
          const run = record.runners[r].clips.findIndex(([name]) => name === 'run');
          const duration = record.runners[r].clips[run]?.[1] ?? 1;
          out.push(w.id, base + r, w.x, y, w.z, w.heading, y - 1000, 0, 1, run, a.run % duration, 1);
        } else {
          // (the clip loops a second; its root track lifts the body: linear between its keys)
          const t = a.jack % 1, keys = jack.lift, n = keys.length - 1, k = Math.min(n - 1, Math.floor(t * n)), u = t * n - k;
          const lift = keys[k] + (keys[k + 1] - keys[k]) * u;
          out.push(w.id, base + r, w.x, y + lift, w.z, w.heading, y - 1000, 0, 1, jack.clip, t, 1);
        }
      });
      return out;
    },
    /**
     * The runners drawn who are down (run-club.js: `const w=a.person,down=!!w.fall?.points;`, then
     * `if(down)a.body.pose(a.model,w);` after their clips), as the near bodies' falls (NEAR_FALL), in
     * the order of packed(record)'s rows.
     */
    fallsPacked(record) {
      if (!visible || !record?.runners?.length) return [];
      const out = [];
      positions.forEach((p, i) => {
        const w = actors[i].person, club = record.runners.find((b) => b.id === p.outfit)?.runClub;
        if (!club?.[p.leading ? 'standing' : 'jack'] || !w.fall?.points) return;
        packNearFall(out, w);
      });
      return out;
    },
  };
}
