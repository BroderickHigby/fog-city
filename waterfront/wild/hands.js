// What the wild surprises (index.js) and the silly things (waterfront/silly) may do in the game: the ground, the walls,
// what stands around, a shove for the car, a word, some money. And the player as they see him.
import { circleBlockedBand, groundWater } from '../../src/sim/world.ts';

export function createHands(ctx, { puffs, sound, player, purse = 'wild' }) {
  // (a page has one id of its own, so a line of the wallet is never paid twice and never taken for an old one)
  const page = Date.now().toString(36);
  const near = (x, z) => ctx.act?.near?.({ x, y: ctx.ground(x, z), z }) ?? [];
  return {
    scene: ctx.scene, camera: ctx.camera, puffs, sound, roads: ctx.roads,
    floor: (x, z) => ctx.ground(x, z) + 0.08,
    // (no room for something as big as a truck: a building from the knee up, or open water)
    blocked: (x, z) => { const h = ctx.ground(x, z); return circleBlockedBand(ctx.world, x, z, 2, h + 0.5, h + 5) || Boolean(groundWater(ctx.world, x, z)); },
    // (what stands around a point, people too: circles)
    near,
    people: (x, z, r = 14) => near(x, z).some((o) => o.person && Math.hypot(o.x - x, o.z - z) < r),
    push: (p) => ctx.act?.push?.(p),
    kick: (k) => ctx.act?.kick?.(k), jolt: (a) => ctx.act?.jolt?.(a),
    ear: () => player,
    say: (n) => { try { ctx.notes?.note?.({ kind: 'wild', label: 'Wild', glyph: '!', ms: 3200, ...n }); } catch { /* the notes are optional */ } },
    pay: (id, dollars) => { try { Promise.resolve(ctx.meter?.adjust?.('happening:' + purse + '-' + page + '-' + id, Math.round(dollars * 100))).catch(() => {}); ctx.emit?.('wild', { id, dollars }); } catch { /* the wallet keeps its own errors */ } },
  };
}
export const newPlayer = () => ({ x: 0, z: 0, y: 0, heading: 0, speed: 0, up: false, car: false, free: false });
/** The player this frame, written into `player`; false while there is none. */
export function readPlayer(player, { g, state }) {
  const w = g.walking, body = w ?? g.car;
  if (!body) return false;
  player.x = body.x; player.z = body.z; player.y = body.y ?? 0; player.heading = body.heading ?? 0; player.speed = w ? 0 : g.car.speed ?? 0;
  player.up = !w && g.car.grounded === false;
  player.car = !w && state.driving; player.free = (state.roam || (state.onFoot && !state.fare)) && !state.quiet && !state.menu && !g.autopilot && !g.tram && !document.body.classList.contains('mission-live');
  return true;
}
