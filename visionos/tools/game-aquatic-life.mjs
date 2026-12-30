// The web game's people at Aquatic Park (waterfront/aquatic-park/life.js), made in Node as the page makes
// them, for the tests that compare the drive's (core/aquatic-life.mjs) with the game's own.
//
// aquaticLife() keeps its people(t) and its figures to itself and hands them to near-crowd.js livingCrowd.
// A load hook widens its return line once (`__people`, `__figures`), so the test can ask the game's own
// people(t) for any time and draw them with the game's own crowd (near-crowd.js `crowds`: draw(entries,
// null, 0), as livingCrowd draws them with no camera) into the game's own figures. The line is looked for
// in the source, so a change there stops the tests until this follows.
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { withoutPage } from './game-crowd.mjs';

const root = new URL('../../', import.meta.url);
export const AQUATIC_LIFE_FILE = 'waterfront/aquatic-park/life.js';
export const AQUATIC_LIFE_RETURN = Object.freeze({
  from: 'return { group, people: cast.length };',
  to: 'return { group, people: cast.length, __people: people, __figures: figures };',
});

const HOOK = `
let edit = null;
export async function initialize(data) { edit = data; }
export async function load(url, context, nextLoad) {
  const loaded = await nextLoad(url, context);
  if (url !== edit.url) return loaded;
  const text = String(loaded.source);
  if (text.split(edit.from).length !== 2) throw Error('game-aquatic-life.mjs: ' + url + ' no longer has ' + edit.from);
  return { ...loaded, source: text.replace(edit.from, () => edit.to) };
}`;
let hooked = false;
function hook() {
  if (hooked) return;
  hooked = true;
  if (readFileSync(new URL(AQUATIC_LIFE_FILE, root), 'utf8').split(AQUATIC_LIFE_RETURN.from).length !== 2) throw Error(`game-aquatic-life.mjs: ${AQUATIC_LIFE_FILE} no longer has ${AQUATIC_LIFE_RETURN.from}`);
  register(`data:text/javascript,${encodeURIComponent(HOOK)}`, { data: { url: new URL(AQUATIC_LIFE_FILE, root).href, ...AQUATIC_LIFE_RETURN } });
}

/**
 * The game's cove people: { life (aquaticLife()'s handle), people(t) (its own), draw(t): the parts its
 * crowd writes for people(t) with no camera, [shapeIndex, X, Y, Z, P, colour] each, in the cast's order;
 * parts(t)[i] the i-th person's }. `shapes`: the shape names in the drive's order (core/park-life.mjs PARK_SHAPES).
 */
export async function gameAquaticLife(shapes) {
  hook();
  return withoutPage(async () => {
    const { aquaticLife } = await import(new URL(AQUATIC_LIFE_FILE, root).href);
    const { crowds } = await import(new URL('waterfront/park-life/near-crowd.js', root).href);
    const life = aquaticLife();
    if (!life?.__people) throw Error('game-aquatic-life.mjs: aquaticLife() was made without its people');
    const crowd = [...crowds].find((c) => c.name === 'aquatic-park figures');
    let parts = [], person = [];
    life.__figures.put = (key, X, Y, Z, P, color) => person.push([shapes.indexOf(key), X, Y, Z, P, color]);
    const personOf = life.__figures.person.bind(life.__figures);
    life.__figures.person = (...args) => { person = []; personOf(...args); parts.push(person); };
    return {
      life, people: life.__people, crowd,
      /** The parts of each person the game's crowd draws for people(t), with no camera. */
      parts(t) { parts = []; crowd.draw(life.__people(t), null, 0); return parts; },
    };
  });
}
