// The computer driver of the Alcatraz heist (play.mjs, steps heist...): by car to the pier, by boat round the island and through the
// gold, by car up to the bridge and over it. It looks at what the mission says of itself (waterfront/heist/mission.js info).
import { createDeck, fromBridge } from '/waterfront/heist/deck.mjs';
import { CHANNEL, BARGE, GOLD, LANDING, PIER, RAMPS, ROUTE, TIP } from '/waterfront/heist/plan.mjs';

const turn = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const WAYS = {
  pier: [{ x: -700, z: -880 }, { x: -880, z: -1090 }, PIER], out: [CHANNEL, RAMPS[0], BARGE], away: [TIP, ...GOLD, LANDING],
  bridge: [...ROUTE, ...createDeck(() => 60).ramp.filter((_, k) => k % 4 === 2), ...Array.from({ length: 30 }, (_, k) => fromBridge(-820 + k * 80, 4.7))],
};
/** `mph`: how fast it drives on the bridge, `bend`: how much it slows down for a turn. */
export const heist = ({ mph = 90, bend = 34 } = {}) => {
  let stage = null, i = 0;
  return (car) => {
    const run = globalThis.__fogMissions.state().info?.run;
    if (!run) return () => ({ throttle: 0, steer: 0, brake: 0 });
    const way = WAYS[run.stage], boat = run.stage === 'out' || run.stage === 'away';
    if (run.stage !== stage) { stage = run.stage; i = 0; let least = 1e9; if (!boat) way.forEach((p, k) => { const d = Math.hypot(p.x - car.x, p.z - car.z); if (d < least) { least = d; i = k; } }); }
    while (i < way.length - 1 && Math.hypot(way[i].x - car.x, way[i].z - car.z) < (boat ? 45 : 9 + car.speed * .45)) i++;
    const off = turn(Math.atan2(way[i].x - car.x, car.z - way[i].z) - car.heading), steer = Math.max(-1, Math.min(1, off * (boat ? 2.5 : 1.8)));
    if (boat) return () => ({ throttle: 1, steer, brake: 0 });
    const top = run.stage === 'bridge' && car.y > 60 && car.x < -7330 ? mph / 2.237 : 27, most = Math.max(9, top - bend * Math.abs(off));
    return () => ({ throttle: car.speed < most ? 1 : 0, steer, brake: car.speed > most + 5 ? 1 : 0 });
  };
};
/** All the gas, and the wheel hard over to the left: over the whole road into the far rail, so steep that the game would throw a driver out in the street (play.mjs, step heist-rail). */
export const rail = () => () => () => ({ throttle: 1, steer: -1, brake: 0 });
