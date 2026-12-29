// On-foot ambience. A passing remark follows the person, never the camera.
// The radio host and cab reactions retain their own in-car voice budget.
import lines from './lines.json' with { type: 'json' };
import { voicesOn } from '../voices/switch.mjs';

const range = (a, b) => Math.hypot(a.x - b.x, a.z - b.z, a.y - b.y);
const roles = new Set(['market vendor', 'market shopper', 'walker', 'dog walker', 'neighborhood resident', 'crosswalk']);

function choose(people, listener, recent) {
  const nearby = people.filter(p => p.skinned && roles.has(p.role) && p.gesture !== 'hail'
    && !recent.includes(p.id) && range(p, listener) < 5.5);
  // At a counter the seller can be a few steps behind their customer.
  const cost = p => range(p, listener) - (p.customer !== undefined ? 4.5 : p.gesture === 'chat' ? 1.5 : 0);
  nearby.sort((a, b) => cost(a) - cost(b));
  const first = nearby[0];
  if (!first) return;
  if (first.role === 'market vendor') {
    const buyer = nearby.find(p => p.id === first.customer && range(p, first) < 3.5);
    return { group: 'vendor', ids: buyer ? [first.id, buyer.id] : [first.id] };
  }
  // Stationary companions take turns talking in the market. Don't give
  // a reply to an unrelated passerby or to someone behind a counter.
  if (first.activity === 'talk' && first.gesture === 'chat') {
    const friend = nearby.find(p => p.activity === 'talk' && p.gesture === 'wait' && range(p, first) < 1.8);
    if (friend) return { group: 'pairs', ids: [first.id, friend.id] };
  }
  const group = first.role === 'market shopper' ? 'shopper' : 'street';
  return { group, ids: [first.id] };
}

export function createOverheard(ctx, bus, people, load, random = Math.random) {
  const recent = [], previous = new Map();
  let inspectAt = 0, quietUntil = ctx.currentTime + 1.8, exchange = null, active = null;
  function stop() {
    exchange = null;
    if (active) {
      active.gain.gain.setTargetAtTime(0, ctx.currentTime, .035);
      active.source.stop(ctx.currentTime + .16);
      active = null;
    }
    quietUntil = Math.max(quietUntil, ctx.currentTime + 1.8);
  }

  async function prepare({ group, ids }, now) {
    const choices = Object.keys(lines[group]).filter(key => key !== previous.get(group));
    const key = choices[Math.floor(random() * choices.length)];
    const cue = exchange = { key, group, ids, index: 0, deadline: now + 3 };
    try {
      cue.buffers = await Promise.all(ids.map((id, i) => load(i ? key + '-reply' : key, id)));
    } catch {
      // An offline walk stays playable and quiet. No device TTS fallback.
      if (exchange === cue) { stop(); quietUntil = ctx.currentTime + 15; }
    }
  }

  function frame(listener, view) {
    const now = ctx.currentTime;
    if (!listener || ctx.state !== 'running' || !voicesOn()) { if (exchange || active) stop(); return; }
    if (now < inspectAt || (!exchange && now < quietUntil)) return;
    inspectAt = now + .15;
    const list = people();
    if (!exchange) {
      const next = choose(list, listener, recent);
      if (next) prepare(next, now);
      else inspectAt = now + .6;
      return;
    }
    const cue = exchange;
    const actor = list.find(p => p.id === cue.ids[cue.index] && p.skinned);
    if (!actor || range(actor, listener) > 7 || (!active && now > cue.deadline)) { stop(); return; }
    if (!cue.buffers) return;
    if (!active) {
      const source = ctx.createBufferSource(), gain = ctx.createGain(), pan = ctx.createStereoPanner();
      source.buffer = cue.buffers[cue.index];
      gain.gain.value = 0;
      source.connect(gain); gain.connect(pan); pan.connect(bus);
      source.onended = () => {
        source.disconnect(); gain.disconnect(); pan.disconnect();
        if (exchange !== cue) return;
        active = null;
        if (++cue.index < cue.ids.length) {
          inspectAt = ctx.currentTime + .18;
          cue.deadline = ctx.currentTime + 1;
        } else exchange = null;
      };
      active = { source, gain, pan };
      source.start();
      previous.set(cue.group, cue.key);
      recent.unshift(actor.id);
      recent.length = Math.min(4, recent.length);
      quietUntil = now + 22 + random() * 14;
    }
    const d = range(actor, listener);
    const right = (actor.z - listener.z) * view.fx - (actor.x - listener.x) * view.fz;
    active.pan.pan.setTargetAtTime(.8 * right / Math.max(1, d), now, .06);
    active.gain.gain.setTargetAtTime(.65 * Math.min(1, (7 - d) / 5), now, .06);
  }

  return { frame, stop };
}
