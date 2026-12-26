// Stand watch (hotspot-east): when the car stands where it has nothing to wait for, write down what is round it:
// the last contact, the waiting reason, the fare's stop, the route's lane, the overtaking state, the ground under
// the four wheels, and the kerb cars and traffic within reach. A 'stand' entry is taken after 2.5 s with no
// light, sign or crossing to wait for; a 'rescue' entry is the last look before the game moved the car (its own
// driver's rescue, or an R). Read as view.extra.stands. Looking only: it presses nothing and calls no game action.
(() => {
  const pt = window.__pt;
  const stands = [];
  const recent = []; // (the last 10 s, a look each 0.25 s: how the car came to stand)
  let since = null, freeSince = null, taken = false, pending = null, pendingAt = -1, last = null;
  const r1 = (v) => (Number.isFinite(v) ? +v.toFixed(1) : v ?? null);
  const snapshot = (w, i, kind, t) => {
    const c = i.car, near = w.vehiclesNear(c.x, c.z, 90), target = i.target, fx = Math.sin(c.heading), fz = -Math.cos(c.heading);
    let lane = null;
    try { const r = w.routeAt(i.routeMetres); lane = { x: r1(r.x), z: r1(r.z), heading: r1(r.heading), lane: r1(r.lane), width: r.width, lanes: r.lanes, oneway: r.oneway, name: r.name }; } catch {}
    const sin = Math.sin(c.heading), cos = Math.cos(c.heading), corner = (f, s) => [c.x + sin * f + cos * s, c.z - cos * f + sin * s];
    let wheels = null;
    try { wheels = w.surfaceProbe([corner(1.4, -0.85), corner(1.4, 0.85), corner(-1.4, -0.85), corner(-1.4, 0.85)]).map((q) => q.slice(0, 3).map((v) => r1(v))); } catch {}
    return { kind, t: r1(t), mode: i.mode, x: r1(c.x), z: r1(c.z), heading: +c.heading.toFixed(2), speed: r1(c.speed), grounded: c.grounded, waitingFor: i.waitingFor ?? null,
      routeMetres: r1(i.routeMetres), cross: r1(i.crossTrack), lane, overtaking: i.overtaking ?? null, wheels,
      contact: i.lastContact ? { key: i.lastContact.key, x: r1(i.lastContact.x), z: r1(i.lastContact.z), ago: r1(t - i.lastContact.tick / 60) } : null,
      fare: i.phase ?? null, target: target ? { x: r1(target.x), z: r1(target.z), d: r1(Math.hypot(target.x - c.x, target.z - c.z)) } : null,
      kerb: near.kerb.filter((k) => k.d < 14).slice(0, 4).map((k) => ({ id: k.id, x: r1(k.x), z: r1(k.z), heading: +k.heading.toFixed(2), d: r1(k.d) })),
      parked: near.parked.filter((k) => k.d < 14).slice(0, 3).map((k) => ({ id: k.id, x: r1(k.x), z: r1(k.z), d: r1(k.d) })),
      traffic: near.traffic.slice(0, 8).map((k) => ({ id: k.id, x: r1(k.x), z: r1(k.z), heading: +k.heading.toFixed(2), speed: r1(k.speed), d: r1(k.d), ahead: r1((k.x - c.x) * fx + (k.z - c.z) * fz), right: r1((k.x - c.x) * -fz + (k.z - c.z) * fx), wait: k.wait })),
      before: recent.filter((_, k) => k % 4 === 0) };
  };
  const look = () => {
    const w = window.__waterfront;
    if (!w || stands.length >= 40) return;
    let i;
    try { i = w.info(); } catch { return; }
    const c = i.car, t = i.simTick / 60;
    if (!c || i.onFoot || !['tour', 'driver'].includes(i.mode)) { since = null; freeSince = null; taken = false; pending = null; last = null; return; }
    recent.push([r1(t), r1(c.x), r1(c.z), r1(c.speed), r1(i.crossTrack), r1(i.routeMetres), i.waitingFor ?? null, r1(i.overtaking?.offset), i.overtaking?.vehicle ?? null]);
    if (recent.length > 40) recent.shift();
    // (a jump: the game put the car somewhere else; the look before it is what held the car)
    if (last && Math.hypot(c.x - last.x, c.z - last.z) > 3 + Math.abs(c.speed) * 0.5 && pending && t - pendingAt < 2) stands.push({ ...pending, kind: 'rescue', movedTo: { x: r1(c.x), z: r1(c.z) } });
    last = { x: c.x, z: c.z };
    const target = i.target, atStop = target && Math.hypot(target.x - c.x, target.z - c.z) < 6;
    const still = Math.abs(c.speed) < 0.3 && !atStop && !['boarding', 'exiting', 'alighting'].includes(i.passenger?.state);
    if (!still) { since = null; freeSince = null; taken = false; pending = null; return; }
    if (since === null) since = t;
    if (t - since >= 1 && (pending === null || t - pendingAt >= 1)) { pending = snapshot(w, i, 'pending', t); pendingAt = t; }
    // (a stand counts from when nothing holds the car: the time at a red light before it is not a stand)
    const free = !i.waitingFor || i.waitingFor === 'traffic';
    if (!free) freeSince = null;
    else if (freeSince === null) freeSince = t;
    if (!taken && free && t - freeSince >= 2.5) { taken = true; stands.push(snapshot(w, i, 'stand', t)); }
  };
  setInterval(look, 250);
  pt.views.stands = () => stands;
})();
