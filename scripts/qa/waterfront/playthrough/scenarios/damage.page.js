// Damage watch (work package "damage"): each hit that the fare meter charges, with what was hit.
// Runs in the page after page.js, with `pt` in reach. It looks at each read of the bot (pt.bot.read):
// the bot reads every 4 to 18 simulation steps, and the car counts a hit at most once in 30 steps
// (src/sim/car.ts hitCooldown), so each new hit is seen alone.
//
// pt.damage.hits: [{ t, trip, phase, mode, x, z, street, speed, impact, charge, person, what, key, other, bot }]
//   what: 'traffic' | 'parked' | 'curb-car' | 'rail' | 'prop' | 'person' | 'fixed' (a wall, building, curb
//   face or post: the sim's colliders and the circles with no body leave no contact record)
// pt.damage.fares: one line for each fare that ended: quote, paid, the damage and the lateness of it.
// view.extra.damage: { hits, fares } (the runner keeps a copy at the end of the scenario).
(() => {
  const HZ = 60;
  const charge = (impact) => (impact < 4 ? 100 : Math.min(800, 200 + Math.round(impact * 35))); // (taximeter.mjs hitCents: a touch under 4 m/s costs $1)
  const d = (pt.damage = { hits: [], fares: [], seen: null, trip: null, receipt: null });
  const realRead = pt.bot.read;
  pt.bot.read = function () {
    const i = realRead.call(pt.bot);
    if (i) try { look(i); } catch (error) { pt.notes.push('damage watch: ' + (error?.message ?? error)); }
    return i;
  };

  // Where the fare's route runs over itself (the same street twice, or one stretch back over another): the
  // route's s is the nearest point (route.mjs nearest), so a car on the second pass can be put on the first.
  function overlapOf(w, i) {
    if (typeof w.routeAt !== 'function') return null;
    const L = i.routeLength ?? 0, pts = [];
    for (let s = 0; s <= L; s += 5) { const p = w.routeAt(s, 0); pts.push([s, p.x, p.z, p.name]); }
    let first = null, pairs = 0;
    for (let a = 0; a < pts.length; a++) for (let b = a + 8; b < pts.length; b++) {
      if (Math.hypot(pts[a][1] - pts[b][1], pts[a][2] - pts[b][2]) < 4) { pairs++; if (!first) first = { s1: pts[a][0], s2: pts[b][0], x: Math.round(pts[a][1]), z: Math.round(pts[a][2]), street: pts[a][3] }; }
    }
    const names = []; for (const p of pts) if (names.at(-1) !== p[3]) names.push(p[3]);
    return pairs ? { pairs, first, streets: names } : null;
  }

  function look(i) {
    const w = window.__waterfront, c = i.car, prev = d.seen;
    const now = { tick: i.simTick, hits: c.hits ?? 0, people: c.personBumps ?? 0, speed: c.speed, lateral: c.lateral ?? 0, heading: c.heading, x: c.x, z: c.z,
      trip: i.tripId ?? null, phase: i.phase ?? null, value: i.fareValue ?? null, quote: i.fareQuote ?? null, left: i.remaining ?? null };
    d.seen = now;
    if (!prev || now.tick <= prev.tick) return;
    // The fare's own lines: what the meter lost between two looks, to damage or to lateness.
    let fare = d.trip;
    if (now.trip && now.phase === 'drop' && (!fare || fare.trip !== now.trip)) fare = d.trip = { trip: now.trip, quote: now.quote, damage: 0, late: 0, hits: 0, people: 0, startT: +(now.tick / HZ).toFixed(1), mode: i.mode,
      allowance: i.fareAllowance ?? null, pickupS: i.booking?.pickupPoint?.s ?? null, dropS: i.booking?.dropPoint?.s ?? null, routeLength: Math.round(i.routeLength ?? 0), overlap: overlapOf(w, i) };
    const newHits = Math.max(0, now.hits - prev.hits), newPeople = Math.max(0, now.people - prev.people);
    if (fare && prev.trip === fare.trip && prev.phase === 'drop' && prev.value !== null && now.value !== null && now.trip === fare.trip) {
      const lost = prev.value - now.value;
      if (lost > 0) { if (newHits || newPeople) fare.damage += lost; else fare.late += lost; }
    }
    if (newHits || newPeople) {
      const contact = i.lastContact && i.lastContact.tick > prev.tick - 1 ? i.lastContact : null;
      const near = w.vehiclesNear(c.x, c.z, 9);
      const lists = [['traffic', near.traffic], ['parked', near.parked], ['curb-car', near.kerb]];
      let what = newPeople && !newHits ? 'person' : null, other = null;
      const describe = (kind, v) => {
        // The other car in the taxi's frame: ahead (+) or behind, right (+) or left, and its heading against the taxi's.
        const dx = v.x - c.x, dz = v.z - c.z, fx = Math.sin(c.heading), fz = -Math.cos(c.heading);
        let rel = (v.heading ?? 0) - c.heading; rel = Math.atan2(Math.sin(rel), Math.cos(rel));
        return { kind, id: v.id, model: v.model, speed: +(v.speed ?? 0).toFixed(1), ahead: +(dx * fx + dz * fz).toFixed(1), right: +(dx * -fz + dz * fx).toFixed(1), headingDeg: Math.round(rel * 180 / Math.PI), d: +Math.hypot(dx, dz).toFixed(1) };
      };
      if (contact?.key && !what) {
        for (const [kind, list] of lists) { const v = list.find((x) => x.id === contact.key); if (v) { what = kind; other = describe(kind, v); break; } }
        // (a curb-parked car's body is 'kerb-N' and its usable car 'kerb:<plan id>': the nearest one to the body met)
        if (!what && String(contact.key).startsWith('kerb-')) {
          const bx = contact.bx ?? c.x, bz = contact.bz ?? c.z;
          const v = near.kerb.slice().sort((a, b) => Math.hypot(a.x - bx, a.z - bz) - Math.hypot(b.x - bx, b.z - bz))[0];
          what = 'curb-car'; other = v ? describe('curb-car', v) : { kind: 'curb-car', id: contact.key };
        }
        if (!what) {
          const rail = [...near.streetcars, ...near.cablecars].find((x) => x.id === contact.key);
          what = rail ? 'rail' : 'prop';
          if (!rail) other = { kind: 'prop', id: contact.key };
        }
      }
      if (!what) {
        // (no body met: the nearest car within 4 m is named, for a check; the hit is a fixed thing)
        let best = null;
        for (const [kind, list] of lists) for (const v of list) { const o = describe(kind, v); if (o.d < 4.5 && (!best || o.d < best.d)) best = o; }
        what = 'fixed';
        other = best ? { ...best, nearOnly: true } : null;
      }
      let street = null, road = null;
      try {
        const r = typeof w.routeAt === 'function' ? w.routeAt(i.routeMetres, 0) : null;
        if (r) {
          street = r.name;
          // The street at the car: its width, lanes, the lane the route keeps, and how far right of the street's middle
          // the taxi and the other car are (m; + is right of the route's way).
          const side = (x, z) => +((x - r.x) * Math.cos(r.heading) + (z - r.z) * Math.sin(r.heading)).toFixed(1);
          road = { width: r.width, lanes: r.lanes, oneway: r.oneway, lane: +(r.lane ?? 0).toFixed(1), taxi: side(c.x, c.z), other: other && other.d !== undefined ? side(c.x + (other.ahead * Math.sin(c.heading) + other.right * Math.cos(c.heading)), c.z + (-other.ahead * Math.cos(c.heading) + other.right * Math.sin(c.heading))) : null };
        }
      } catch { /* none */ }
      const impact = c.impactSpeed ?? 0, b = pt.bot;
      d.hits.push({
        t: +(now.tick / HZ).toFixed(1), trip: now.trip, phase: now.phase, mode: i.mode, x: +c.x.toFixed(1), z: +c.z.toFixed(1), heading: +c.heading.toFixed(2), street, road,
        speedBefore: +prev.speed.toFixed(1), speed: +c.speed.toFixed(1), impact: +impact.toFixed(1), charge: newPeople && !newHits ? 1000 : charge(impact), person: Boolean(newPeople),
        charged: now.phase === 'drop' && Boolean(now.trip), what, key: contact?.key ?? null, contactSpeed: contact ? +(contact.speed ?? 0).toFixed(1) : null, other,
        waiting: i.waitingFor ?? null, bot: b.goal.kind === 'idle' ? null : { why: b.input?.why ?? null, backing: b.backing > 0, offset: +(b.offset ?? 0).toFixed(1), throttle: b.input?.throttle ?? null, brake: b.input?.brake ?? null, steer: b.input?.steer ?? null },
      });
      if (fare && now.trip === fare.trip && now.phase === 'drop') { fare.hits += newHits; fare.people += newPeople; }
    }
    // A fare that ended: its receipt.
    if (fare && (now.trip !== fare.trip || now.phase !== 'drop') && !fare.done) {
      fare.done = true;
      Object.assign(fare, { endT: +(now.tick / HZ).toFixed(1), phase: now.trip === fare.trip ? now.phase : 'gone', paid: null, depleted: null });
      d.fares.push(fare);
      d.trip = null;
    }
    // A receipt (it comes after its fare ended, when the rider gets out, or in the same read): the last fare without one.
    // (after the block above, so a fare that ended in this read is in d.fares when its receipt is matched)
    if (i.lastReceipt && i.lastReceipt !== d.receipt) {
      d.receipt = i.lastReceipt;
      const f = d.fares.slice().reverse().find((x) => x.paid === null && x.quote === i.lastReceipt.quote);
      // (the game's own split, where the receipt has it: info().lastReceipt damage and late, cents)
      if (f) Object.assign(f, { paid: i.lastReceipt.amount, depleted: Boolean(i.lastReceipt.depleted), driven: i.lastReceipt.metres },
        Number.isFinite(i.lastReceipt.damage) ? { damage: i.lastReceipt.damage } : {}, Number.isFinite(i.lastReceipt.late) ? { late: i.lastReceipt.late } : {});
    }
  }

  pt.views.damage = () => ({ hits: d.hits.length, fares: d.fares.length });
  pt.damageLog = () => ({ hits: d.hits, fares: d.fares, open: d.trip });
})();
