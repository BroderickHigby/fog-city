// The web game's riders waiting in the Hyde and Beach turnaround's queue (waterfront/hyde-pier/turnaround.js,
// park-life/near-crowd.js standingCrowd), made in Node as the page makes them, for the tests that compare the
// drive's (core/turnaround-crowd.mjs) with the game's own.
//
// standingCrowd keeps its cast, its people(t) and its figures to itself and hands them to livingCrowd. A load
// hook widens it once: the crowd it returns carries them (`__people`, `__figures`, `__cast`), so the test can ask
// the game's own people(t) for any time and draw them with the game's own crowd (draw(entries, null, 0), as
// livingCrowd draws them with no camera) into the game's own figures. The line is looked for in the source, so
// a change there stops the tests until this follows. Load this before anything imports near-crowd.js.
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { withoutPage } from './game-crowd.mjs';

const root = new URL('../../', import.meta.url);
export const NEAR_CROWD_FILE = 'waterfront/park-life/near-crowd.js';
export const STANDING_CROWD_RETURN = Object.freeze({
  from: '  return livingCrowd(parent, figures, (t) => {',
  to: '  const __people = (t) => { for (const e of cast) e.pose = alive(stand(e.m.d), t, e.m.seed); return cast; };\n'
    + '  const __crowd = livingCrowd(parent, figures, __people, { centre, radius: 110, far, on });\n'
    + '  if (__crowd) Object.assign(__crowd, { __people, __figures: figures, __cast: cast });\n'
    + '  return __crowd;\n'
    + '  return livingCrowd(parent, figures, (t) => {',
});

const HOOK = `
let edit = null;
export async function initialize(data) { edit = data; }
export async function load(url, context, nextLoad) {
  const loaded = await nextLoad(url, context);
  if (url !== edit.url) return loaded;
  const text = String(loaded.source);
  if (text.split(edit.from).length !== 2) throw Error('game-turnaround-crowd.mjs: ' + url + ' no longer has ' + edit.from);
  return { ...loaded, source: text.replace(edit.from, () => edit.to) };
}`;
let hooked = false;
function hook() {
  if (hooked) return;
  hooked = true;
  if (readFileSync(new URL(NEAR_CROWD_FILE, root), 'utf8').split(STANDING_CROWD_RETURN.from).length !== 2) throw Error(`game-turnaround-crowd.mjs: ${NEAR_CROWD_FILE} no longer has ${STANDING_CROWD_RETURN.from}`);
  register(`data:text/javascript,${encodeURIComponent(HOOK)}`, { data: { url: new URL(NEAR_CROWD_FILE, root).href, ...STANDING_CROWD_RETURN } });
}

/**
 * The game's queue riders on `ground(x, z)`: { spots (as turnaround.js hands them), crowd (standingCrowd's, on a
 * computer), people(t) (its own), parts(t): the parts its crowd writes for people(t) with no camera,
 * [shapeIndex, X, Y, Z, P, colour] each, in the queue's order }. `shapes`: the shape names in the drive's order
 * (core/park-life.mjs PARK_SHAPES).
 */
export async function gameTurnaroundCrowd(shapes, ground) {
  hook();
  return withoutPage(async () => {
    const T = await import('three');
    const { queueRiders } = await import(new URL('waterfront/hyde-pier/turnaround.js', root).href);
    const { queue } = await import(new URL('waterfront/hyde-pier/turnaround-site.mjs', root).href);
    const { standingCrowd } = await import(new URL(NEAR_CROWD_FILE, root).href);
    // (turnaround.js addTurnaround's line, on the given ground; its `waiting` group stands for them from afar)
    const spots = queueRiders().map(([x,z,heading],i)=>({x,y:ground(x,z)+.38,z,heading,seed:52000+i*1223}));
    const group = new T.Group(), waiting = new T.Group();
    const crowd = standingCrowd(group, 'Riders waiting near', spots, queue[4], waiting, true);
    if (!crowd?.__people) throw Error('game-turnaround-crowd.mjs: standingCrowd was made without its people');
    return { spots, crowd, people: crowd.__people, queueRiders, parts: recordParts(crowd, shapes) };
  });
}

/**
 * The game's near-crowd.js standingCrowd of `spots` ([{ x, y, z, heading, seed }]) round `centre` ([x, z]), on a
 * computer, with a far group (as the cable car line's waiting lines have it): { spots, crowd, people(t), parts(t) }.
 */
export async function gameStandingCrowd(shapes, spots, centre, name = 'standing crowd') {
  hook();
  return withoutPage(async () => {
    const T = await import('three');
    const { standingCrowd } = await import(new URL(NEAR_CROWD_FILE, root).href);
    const crowd = standingCrowd(new T.Group(), name, spots, centre, { visible: true }, true);
    if (!crowd?.__people) throw Error('game-turnaround-crowd.mjs: standingCrowd was made without its people');
    return { spots, crowd, people: crowd.__people, parts: recordParts(crowd, shapes) };
  });
}

/** The parts of each person the game's crowd draws for people(t), with no camera: [shapeIndex, X, Y, Z, P, colour] each. */
function recordParts(crowd, shapes) {
  let parts = [], person = [];
  crowd.__figures.put = (key, X, Y, Z, P, color) => person.push([shapes.indexOf(key), X, Y, Z, P, color]);
  const personOf = crowd.__figures.person.bind(crowd.__figures);
  crowd.__figures.person = (...args) => { person = []; personOf(...args); parts.push(person); };
  return (t) => { parts = []; crowd.draw(crowd.__people(t), null, 0); return parts; };
}
