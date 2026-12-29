// A sampled key pose (choreography.mjs sample()) written into the targets of boarding/pose.mjs
// solveFrame(). The driver (index.js) and the fare's door move (waterfront/boarding) share it.
import * as T from 'three';
import { gripAt } from './choreography.mjs';

const _q = new T.Vector3();
const hand = () => ({ w: 0, curl: 0, at: null, knee: false, p: null, x: null, y: null, own: [new T.Vector3(), new T.Vector3(), new T.Vector3()] });

/** The targets solveFrame() reads, with this module's own hand vectors. */
export function createFrame(upright) {
  return {
    hips: new T.Vector3(), yaw: 0, upright, lean: 0, side: 0, twist: 0, nod: 0, look: 0, seat: 0, exact: 0, splay: 1,
    openTop: true,
    feet: { L: { ankle: new T.Vector3(), yaw: 0 }, R: { ankle: new T.Vector3(), yaw: 0 } },
    hands: { L: hand(), R: hand() },
  };
}

/** Put a hand on the door's grip `name`, or move it there by `k`. */
function grip(h, lay, name, fraction, off, k) {
  const g = gripAt(lay, name, fraction);
  if (!g) return false;
  if (k == null) { h.p.fromArray(g.p).sub(off); h.x.fromArray(g.x); h.y.fromArray(g.y); }
  else { h.p.lerp(_q.fromArray(g.p).sub(off), k); h.x.lerp(_q.fromArray(g.x), k); h.y.lerp(_q.fromArray(g.y), k); }
  return true;
}
// (the solver's elbow rule: a hand on the card from the seat keeps the elbow down and in)
const elbow = (name) => (name === 'pushOpen' || name === 'pullShut' ? 'armrest' : name === 'cushion' ? 'seatEdge' : name);

/** Sample `s` into `frame`: `lay` the door's layout, `fraction` the door as drawn, `off` the body's frame in the car's. */
export function applySample(frame, s, lay, fraction, off) {
  frame.hips.fromArray(s.hips).sub(off);
  for (const c of ['yaw', 'lean', 'side', 'twist', 'nod', 'look', 'seat', 'exact', 'splay']) frame[c] = s[c];
  for (const side of ['L', 'R']) {
    frame.feet[side].ankle.fromArray(s.feet[side].ankle).sub(off);
    frame.feet[side].yaw = s.feet[side].yaw;
    const h = frame.hands[side], k = s.hands[side];
    h.w = k.w; h.curl = k.curl; h.knee = false;
    // (the solver keeps its own vectors for a hand on the thigh: these are this module's)
    [h.p, h.x, h.y] = h.own;
    h.at = elbow(k.at);
    if (!k.at) h.w = 0;
    else if (k.at === 'knee') h.knee = true; // (a change to or from the thigh always passes through an idle key)
    else if (grip(h, lay, k.at, fraction, off)) { if (k.to && k.to !== 'knee') grip(h, lay, k.to, fraction, off, k.blend); }
    else h.w = 0;
  }
  return frame;
}
