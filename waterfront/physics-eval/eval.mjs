// The physics evaluation: what the game's cars do, next to what real cars do. Runs the game's own code.
//   node waterfront/physics-eval/eval.mjs            the table
//   node waterfront/physics-eval/eval.mjs --race     and a whole race: do the rivals obey the same laws (20 s)
//   node waterfront/physics-eval/eval.mjs --json
// The real numbers and their sources: README.md here. 0 to 60 mph in 1.5 to 2 s is the owner's wish, not a fault.
import { pathToFileURL } from 'node:url';
import * as drive from './driving.mjs';
import * as hits from './hits.mjs';
import * as wrecks from './wrecks.mjs';
import { mph, round } from './rig.mjs';

const none = Infinity;
/** The rows: { id, what, value, unit, real: [least, most], owner: 'handling' | 'objects' }. `value` null: the car never got there. */
export async function rows() {
  const out = [], add = (owner, id, what, value, unit, least, most) => out.push({ id, owner, what, value: round(value), unit, real: [least, most], ok: value !== null && value >= least && value <= most });
  const h = (...a) => add('handling', ...a), o = (...a) => add('objects', ...a);

  for (const [setup, name] of [['street', 'taxi'], ['race', 'race car'], ['rival', 'rival']]) {
    h(`${setup}-stop`, `60 to 0 mph, ${name}`, drive.stopping(setup).feet, 'ft', 95, 135);
    h(`${setup}-corner-40`, `cornering at 40 mph, ${name}`, drive.cornering(setup, 40).g, 'g', .85, 1.1);
    h(`${setup}-corner-60`, `cornering at 60 mph, ${name}`, drive.cornering(setup, 60).g, 'g', .85, 1.1);
    h(`${setup}-braked-slide`, `sliding at 60 degrees with the brake on from 34 mph, ${name}: time to rest`, drive.brakedSlide(setup).seconds, 's', 1, 3.5);
    h(`${setup}-hill`, `pull of a 20% hill over g sin(angle), ${name}`, drive.hillPull(setup).ratio, 'x', .95, 1.05);
    const j = drive.jump(setup);
    h(`${setup}-jump-time`, `jump: time in the air over a free flight, ${name}`, j.timeRatio ?? null, 'x', .95, 1.05);
    h(`${setup}-jump-length`, `jump: length over a free flight, ${name}`, j.distanceRatio ?? null, 'x', .95, 1.05);
    h(`${setup}-momentum-stopped`, `into a stopped car at 45 mph, ${name}: momentum lost`, hits.momentumError(setup, 45), 'share', 0, .02);
    h(`${setup}-momentum-moving`, `60 mph into a car at 40 mph, ${name}: momentum lost`, hits.momentumError(setup, 60, 40), 'share', 0, .02);
    const t = hits.tunneling(setup);
    h(`${setup}-tunnel`, `through a car, a post or a bin at 139 mph, ${name}`, t.car + t.post + t.bin, `of ${3 * t.tries}`, 0, 0);
    h(`${setup}-tunnel-thin-wall`, `through a 1 ft wall at 139 mph, ${name}`, t.wall, `of ${t.tries}`, 0, 0);
  }
  h('rival-grip', 'rival cornering grip over the player\'s race car', drive.cornering('rival', 60).g / drive.cornering('race', 60).g, 'x', .98, 1.02);
  const tip = drive.tipOver('street');
  h('tip-over', 'a tipped car falls on its side: time over a rigid box under gravity', tip.seconds / tip.rigid, 'x', .9, 1.1);
  h('rollover-slide', 'rollover at 45 mph: slowing', drive.rollover('street').g, 'g', .36, .65);
  const b = drive.body('street');
  h('bounce', 'body bounce on the springs', b.bounceHz, 'Hz', .5, 1.5);
  h('hill-hold', 'rolls away with the brake on, 31.5% street, 5 s', drive.hillHold('street').feet, 'ft', 0, .5);
  h('frame-rate', '30, 60, 120 and 144 frames a second: cars end apart', drive.frameRates().apartFt, 'ft', 0, 0);
  h('wall-5', 'bounce off a wall at 5 mph (restitution)', hits.wallHit('street', 5).restitution, 'x', .3, .45);
  h('wall-40', 'bounce off a wall at 40 mph (restitution)', hits.wallHit('street', 40).restitution, 'x', 0, .2);
  const k2 = (4.6 ** 2 + 1.8 ** 2) / 12, side = (at) => ({ game: hits.carHit('street', { at, heading: Math.PI / 2, offset: 1.2, kind: 'sedan' }), real: hits.rigidTbone({ v: mph(at), r: 1.2, m: 1480, k2 }) });
  for (const at of [20, 45]) { const s = side(at); h(`side-hit-push-${at}`, `side hit off the middle at ${at} mph: struck car's speed over a rigid body's`, mph(s.game.theirDvMph) / s.real.dv, 'x', .8, 1.2); h(`side-hit-spin-${at}`, `side hit off the middle at ${at} mph: struck car's spin over a rigid body's`, s.game.theirSpin / s.real.spin, 'x', .8, 1.2); }

  const stall = await hits.marketStall('street');
  o('cart-hit', 'food stall, 440 to 600 lb in parts, hit at 30 mph: speed the car keeps', stall.kept, 'share', .75, .92);
  o('cart-moves', 'food stall hit at 30 mph: how far its table goes', stall.movedFt, 'ft', 3, 80);
  for (const [lb, kg] of [[100, 45], [400, 180], [1000, 450]]) {
    const k = hits.knock('street', kg);
    o(`knock-${lb}-loss`, `street object, ${lb} lb, at 40 mph: car's speed loss over the real one`, k.lossPct / k.realLossPct, 'x', .85, 1.15);
    o(`knock-${lb}-speed`, `street object, ${lb} lb: its speed over the car's after the hit`, k.objectShare / (1 - k.lossPct / 100), 'x', 1, 2);
  }
  o('knock-slide', 'knocked object: slowing on the road', hits.knock('street', 45).slideG, 'g', .3, .8);
  const post = hits.breakable('race');
  o('post-loss-race', 'lamp post, 400 lb, at 40 mph, race car: speed loss over the real one', post.lossPct / post.realLossPct, 'x', .85, 1.15);

  const E = await wrecks.loadWrecks();
  if (E) {
    const d = wrecks.drop(E);
    o('wreck-fall', 'wreck: pull of gravity', d.g, 'g', .97, 1.01);
    o('wreck-snag', 'wreck sliding on a smooth road: most speed lost in 1/60 s', wrecks.worstSnag(E), 'mph', 0, 3);
    o('wreck-slide', 'wreck sliding flat at 45 mph: slowing', wrecks.slideOut(E).g, 'g', .4, .8);
    o('wreck-roll', 'wreck rolling at 45 mph: slowing', wrecks.slideOut(E, { roll: true }).g, 'g', .36, .65);
    o('wreck-pair', 'wreck into wreck: momentum kept', wrecks.wreckPair(E).share, 'x', .97, 1.03);
    const w = wrecks.driveIntoWreck(E);
    o('wreck-driven', 'car driving into a wreck: wreck\'s speed over the real one', w.wreckShare / w.real, 'x', .8, 1.2);
    o('wreck-momentum', 'car driving into a wreck: momentum of the two after over before', w.momentum, 'x', .9, 1.05);
    const m = wrecks.blastByMass(E);
    o('blast-mass', 'same blast, car twice as heavy: speed over the small car\'s', m.ratio, 'x', .4, .6);
  }
  return out;
}

export const showRange = ([a, b]) => (b === none ? `${a} or more` : a === b ? `${a}` : `${a} to ${b}`);
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const list = await rows();
  if (process.argv.includes('--json')) console.log(JSON.stringify(list, null, 1));
  else for (const r of list) console.log(`${r.ok ? 'right' : 'WRONG'}  ${r.owner.padEnd(8)}  ${r.id.padEnd(26)} ${String(r.value ?? 'never').padStart(7)} ${r.unit.padEnd(7)} real ${showRange(r.real).padEnd(13)} ${r.what}`);
  if (process.argv.includes('--race')) {
    const { watchRace } = await import('./rivals.mjs'), { loadRaceCity } = await import('../race/field-table.mjs'), { runFieldRace } = await import('../race/field-race.mjs');
    const city = await loadRaceCity(), course = city.courses.find((c) => c.id === 'north');
    const { jumps, ...r } = watchRace(runFieldRace, { world: city.world, course, cells: city.cellsOf.get('north'), ground: city.ground, seed: 1, seconds: 120 });
    console.log(JSON.stringify({ ...r, jumpsFt: jumps.map((j) => Math.round(j.metres * 3.28)) }, (k, v) => (typeof v === 'number' ? round(v) : v), 1));
  }
}
