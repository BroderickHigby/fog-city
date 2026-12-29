// People the player on foot can talk to: E (X on a controller, Talk on a phone) near a person. See README.md.
import { Vector3 } from 'three';
import { onTouch } from '../key-names.mjs';
import { cameraSide, createTalk, TALK } from './talk.mjs';
import './small-talk.css';

/** How far the camera goes round for an answer (rad; 32 degrees). */
const ASIDE = .56;

/** Who of the walkers can stop and answer: nobody in a fall, in a hurry, on a crossing or on the way to the cab. */
const free = (w) => w.visible !== false && !w.onFare && !w.dodge && !w.fall && !w.jog && !w.thrill && w.phase !== 'crossing' && !w.evasion && w.mode !== 'cross' && w.mode !== 'wait' && w.mode !== 'depart';
const kindOf = (w) => w.role === 'market vendor' ? 'vendor' : w.role === 'market shopper' || w.customer !== undefined ? 'shopper' : w.dog ? 'dog' : 'street';

/**
 * `sources.walkers()`: the lists of walkers (crowd records). `sources.standing(x, z, r)`: people of the park and sidewalk
 * groups. `sources.visitors()`: people with a place and a kind of their own (the Cliff House, the baths).
 * `taken(id)`: is a robot now. `heightOf(w)`: the ground under a walker without a y. `clear(a, b)`: no wall between.
 */
export function createSmallTalk({ parent, camera, sources, taken = () => false, heightOf, clear }) {
  const talk = createTalk(), bubble = document.createElement('div'), words = document.createElement('p');
  bubble.id = 'small-talk';
  bubble.hidden = true;
  bubble.setAttribute('role', 'status');
  bubble.append(words);
  parent.append(bubble);
  const at = new Vector3();
  let aside = 0, side = 1, walker = null; // how far the camera has gone round the player (rad), and to which side
  let drawn = '', wide = 0, high = 0;
  /** The record of the person held, and whether they were chatting before: a walker does not walk on with talking hands. */
  let records = new Map(), held = null, was;

  function near(player) {
    const out = [], r = TALK.leave + .5, close = (w) => Math.abs(w.x - player.x) < r && Math.abs(w.z - player.z) < r;
    records = new Map();
    const add = (w, kind) => { records.set(w.id, w); if (!taken(w.id)) out.push({ id: w.id, x: w.x, z: w.z, y: w.y ?? heightOf(w), kind }); };
    for (const list of sources.walkers()) for (const w of list) if (close(w) && free(w)) add(w, kindOf(w));
    for (const p of sources.standing(player.x, player.z, r)) if (p.still && !p.member?.fall) add(p, 'park');
    for (const p of sources.visitors()) if (close(p)) add(p, p.kind);
    return out;
  }

  function settle() {
    const id = talk.hold.id;
    if (id === (held?.id ?? null)) return;
    if (held) held.chat = was;
    held = id === null ? null : records.get(id) ?? null;
    was = held?.chat;
  }

  return {
    hold: talk.hold,
    /** One step of the game. `player` null: nobody may talk now. */
    step(dt, player) { walker = player; talk.step(dt, player, player ? near(player) : [], clear); settle(); },
    press() {
      const id = talk.info().target, used = talk.press();
      settle();
      if (talk.offers === 'bye' && walker && records.has(id)) side = cameraSide(walker, records.get(id));
      return used;
    },
    /** The words of the prompt, or ''. */
    prompt: () => talk.offers === 'talk' ? (onTouch() ? '' : 'E · Talk') : '',
    /** The words of the phone's button, or ''. */
    button: () => talk.offers === 'talk' ? 'Talk' : talk.offers === 'bye' ? 'Bye' : '',
    /** Nobody is talked to with a gun in both hands: robot-uprising/ puts it away while this is true. */
    get friendly() { return talk.friendly; },
    get busy() { return talk.offers === 'bye'; },
    stop: () => talk.stop(),
    /** The camera goes a little to the side for the answer, or the player's own back hides the speaker. The player's own look wins. */
    look(look, dt) {
      const to = talk.offers === 'bye' && !look?.userLooking ? ASIDE * side : 0;
      aside += (to - aside) * -Math.expm1(-dt * 3.2);
      if (to === 0 && Math.abs(aside) < .004) aside = 0;
      return aside === 0 || look?.userLooking ? look : { ...look, yaw: (look?.yaw ?? 0) + aside };
    },
    /** After the camera has moved: the bubble stands over the speaker's head and stays on the screen. */
    draw() {
      const s = talk.speech;
      if (!s) { if (drawn) { bubble.hidden = true; drawn = ''; } return; }
      if (drawn !== s.text) {
        drawn = s.text;
        words.textContent = drawn.replaceAll('-', '\u2011'); // (a word with a hyphen stays in one line)
        bubble.hidden = false;
        wide = bubble.offsetWidth; high = bubble.offsetHeight;
      }
      const p = s.person, w = innerWidth, h = innerHeight;
      at.set(p.x, p.y + 1.98, p.z).project(camera);
      const behind = at.z > 1, half = wide / 2 + 12;
      const x = behind ? w / 2 : Math.max(half, Math.min(w - half, (at.x + 1) * w / 2));
      const y = behind ? h * .3 : Math.max(high + 74, Math.min(h * .62, (1 - at.y) * h / 2));
      bubble.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, -100%)`;
    },
    info: () => ({ ...talk.info(), shown: !bubble.hidden, prompt: talk.offers }),
  };
}
