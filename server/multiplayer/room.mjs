// One multiplayer room: up to eight players, each driving their own car in their own browser. The
// room passes each car's place on to the others and runs the room's race (who is in, the grid, the
// green light, the finish order). Pure but for the clock and the connections handed in, so the same
// room runs in the local Node server (main.mjs), in a Cloudflare Durable Object (cloudflare/worker.mjs)
// and in the node tests.
//
// A connection is { send(text), close(code, reason) }. The host calls join() once it knows who the
// player is, message() for each text frame, leave() when the socket closes, and tick() a few times a second.
import { MP, RACE, SAY_EVERY_MS, COURSE_RULE, capacity, cleanCar, cleanPose, decode, encode, isOpenRoom, isSay } from '../../waterfront/multiplayer/protocol.mjs';
import { createTag } from './tag.mjs';

const nameKey = (name) => name.toLowerCase().replace(/[_-]/g, '');

export function createRoom({ code, now = Date.now, onChange = () => {}, onResult = () => {}, onReport = null }) {
  /** slot -> player */
  const players = new Map();
  let race = { phase: 'idle' };
  let raceSeq = 0;

  const send = (player, message) => { try { player.conn.send(typeof message === 'string' ? message : encode(message)); } catch { /* a closing socket */ } };
  function broadcast(message, except = null) {
    const text = encode(message);
    for (const p of players.values()) if (p !== except) send(p, text);
  }
  const tag = createTag({ now, players, broadcast, send, racing: (slot) => ['grid', 'countdown', 'racing'].includes(race.phase) && race.entrants.has(slot) });
  // (pid: the account's public id, so a player can hide or report a driver whatever room they meet in)
  const publicPlayer = (p) => ({ i: p.slot, name: p.name, car: p.car, member: p.signedIn, ...(p.pid ? { pid: p.pid } : {}) });

  // ------------------------------------------------------------------------------------------ the race
  function raceView() {
    const r = race, out = { t: 'race', phase: r.phase, now: now() };
    if (r.phase === 'idle') return out;
    Object.assign(out, { id: r.id, course: r.course, by: r.by, byName: r.byName });
    if (r.phase === 'gather') Object.assign(out, { until: r.until, in: [...r.in], out: [...r.out], ...(r.near ? { near: [...r.near] } : {}) });
    else if (r.phase === 'result') Object.assign(out, { until: r.until, rows: r.rows });
    else {
      Object.assign(out, { grid: r.grid, entrants: [...r.entrants] });
      if (r.phase === 'grid') Object.assign(out, { until: r.until, ready: [...r.ready] });
      // (without the account ids: other players only ever get a driver's public id. The pid says whose time a row is
      // after the driver left and the slot went to the next one in)
      else Object.assign(out, { goAt: r.goAt, done: r.done.map(({ i, name, ms, member, pid }) => ({ i, name, ms, member, ...(pid ? { pid } : {}) })) });
      if (r.phase === 'racing') out.endBy = r.endBy;
    }
    return out;
  }
  const tellRace = () => broadcast(raceView());
  function setIdle() { race = { phase: 'idle' }; tellRace(); }

  function toGrid() {
    const entrants = [...race.in].filter((slot) => players.has(slot));
    if (!entrants.length) { setIdle(); return; }
    // (the grid's order turns with each race, so the same player is not on the front row every time)
    const turn = race.id % entrants.length, order = [...entrants.slice(turn), ...entrants.slice(0, turn)];
    const grid = {};
    order.forEach((slot, k) => { grid[slot] = k; });
    for (const slot of entrants) { players.get(slot).metre = 0; tag.leave(slot); }
    race = { phase: 'grid', id: race.id, course: race.course, by: race.by, byName: race.byName, grid, entrants: new Set(entrants), ready: new Set(), until: now() + RACE.gridMs };
    tellRace();
  }
  function toCountdown() {
    race = { ...race, phase: 'countdown', goAt: now() + RACE.countdownMs, done: [] };
    delete race.ready; delete race.until;
    tellRace();
  }
  function toResult() {
    // (first the cars over the line by their times, then the cars still out by their metres, then the cars that left)
    const done = new Set(race.done.map((d) => d.i));
    const rest = [...race.entrants].filter((slot) => !done.has(slot) && players.has(slot)).map((slot) => players.get(slot))
      .sort((a, b) => b.metre - a.metre).map((p) => ({ i: p.slot, name: p.name, ms: null, account: p.account, member: p.signedIn, pid: p.pid }));
    const rows = [...race.done, ...rest, ...race.gone ?? []].map((row, k) => ({ ...row, place: k + 1 }));
    const result = { course: race.course, id: race.id, field: rows.length, rows: rows.map((r) => ({ account: r.account ?? null, place: r.place, ms: r.ms })) };
    race = { phase: 'result', id: race.id, course: race.course, by: race.by, byName: race.byName, until: now() + RACE.resultMs,
      rows: rows.map(({ i, name, ms, place, member, pid }) => ({ i, name, ms, place, member: Boolean(member), ...(pid ? { pid } : {}) })) };
    tellRace();
    try { onResult(result); } catch (error) { console.error('multiplayer: result not kept: ' + String(error?.message ?? error)); }
  }

  /** A player is out of the race (they said so, or they left the room). */
  function dropFromRace(player) {
    const r = race;
    if (r.phase === 'idle' || r.phase === 'result') return;
    if (r.phase === 'gather') {
      r.in.delete(player.slot); r.out.delete(player.slot);
      if (!players.size || r.by === player.slot) { setIdle(); return; }
      gatherDone();
      if (race === r) tellRace();
      return;
    }
    if (!r.entrants.has(player.slot)) return;
    r.entrants.delete(player.slot);
    delete r.grid[player.slot];
    r.ready?.delete(player.slot);
    if (r.phase === 'racing' && !r.done.some((d) => d.i === player.slot)) (r.gone ??= []).push({ i: player.slot, name: player.name, ms: null, account: player.account, member: player.signedIn, pid: player.pid });
    if (!r.entrants.size) {
      // (the last car out of a race that had begun: the cars that finished keep their result)
      if (r.phase === 'racing' && r.done.length) toResult(); else setIdle();
      return;
    }
    if (r.phase === 'grid' && r.ready.size >= r.entrants.size) { toCountdown(); return; }
    if (r.phase === 'racing' && r.done.length >= r.entrants.size) { toResult(); return; }
    tellRace();
  }
  function gatherDone() {
    if (race.phase !== 'gather') return;
    // (a full grid goes at once: in a big lobby nobody waits for the rest to answer)
    if (race.in.size >= RACE.most) { toGrid(); return; }
    // (two drivers who met in the street: the race goes as soon as the drivers who were near are in, waterfront/multiplayer/near-race.mjs)
    if (race.near && [...race.near].every((slot) => race.in.has(slot) || !players.has(slot)) && race.in.size >= 2) { toGrid(); return; }
    const here = [...players.keys()];
    if (here.every((slot) => race.in.has(slot) || race.out.has(slot))) { if (race.in.size >= (race.near ? 2 : 1)) toGrid(); else setIdle(); }
  }

  /** The near list of a propose: other players in the room, at most a grid's worth; null when there is none. */
  function nearSlots(list, by) {
    if (!Array.isArray(list)) return null;
    const near = new Set(list.filter((slot) => Number.isInteger(slot) && slot !== by && players.has(slot)).slice(0, RACE.most - 1));
    return near.size ? near : null;
  }
  function raceAction(player, m) {
    const r = race, slot = player.slot;
    switch (m.a) {
      case 'propose': {
        // (two drivers press "Race again" at once: the second is in the race the first one started)
        if (r.phase === 'gather' && r.course === m.course) { raceAction(player, { a: 'in' }); return; }
        if (r.phase !== 'idle' && r.phase !== 'result') return fail(player, 'busy', 'A race is already on in this room.');
        if (typeof m.course !== 'string' || !COURSE_RULE.test(m.course)) return fail(player, 'course', 'No such course.');
        // (near: the drivers next to the proposer, who race them without being asked; see gatherDone)
        const near = nearSlots(m.near, slot);
        race = { phase: 'gather', id: ++raceSeq, course: m.course, by: slot, byName: player.name, in: new Set([slot]), out: new Set(), until: now() + RACE.gatherMs, ...(near ? { near } : {}) };
        if (players.size === 1 && !near) toGrid(); else tellRace();
        return;
      }
      case 'in': case 'out':
        if (r.phase !== 'gather') {
          if (m.a === 'in' && r.entrants && !r.entrants.has(slot)) fail(player, 'race-full', 'That race is full or has started.');
          return;
        }
        if (m.a === 'in' && !r.in.has(slot) && r.in.size >= RACE.most) return fail(player, 'race-full', 'That race is full or has started.');
        r.in.delete(slot); r.out.delete(slot);
        (m.a === 'in' ? r.in : r.out).add(slot);
        if (m.a === 'out' && slot === r.by) { setIdle(); return; }
        gatherDone();
        if (race === r) tellRace();
        return;
      case 'cancel':
        if ((r.phase === 'gather' || r.phase === 'grid') && r.by === slot) setIdle();
        return;
      case 'ready':
        if (r.phase !== 'grid' || !r.entrants.has(slot) || r.ready.has(slot)) return;
        r.ready.add(slot);
        if (r.ready.size >= r.entrants.size) toCountdown(); else tellRace();
        return;
      case 'finish': {
        if (r.phase !== 'racing' || !r.entrants.has(slot) || r.done.some((d) => d.i === slot)) return;
        const elapsed = now() - r.goAt;
        if (elapsed < RACE.floorMs) return;
        // (the player's own clock counts when it agrees with the room's; else the room's does)
        const said = Number(m.ms);
        const ms = Number.isFinite(said) && said >= RACE.floorMs && Math.abs(said - elapsed) <= RACE.slackMs ? Math.round(said) : Math.round(elapsed);
        r.done.push({ i: slot, name: player.name, ms, account: player.account, member: player.signedIn, pid: player.pid });
        r.done.sort((a, b) => a.ms - b.ms);
        if (r.done.length === 1) r.endBy = Math.min(r.endBy, now() + RACE.dnfMs);
        if (r.done.length >= r.entrants.size) toResult(); else tellRace();
        return;
      }
      case 'quit':
        dropFromRace(player);
        return;
      default:
    }
  }

  function fail(player, errorCode, message) { send(player, { t: 'err', code: errorCode, message }); }

  // ------------------------------------------------------------------------------------------ reports
  /** A player reports another driver in the room (their name, how they drive). The directory keeps it. */
  function report(player, m) {
    const target = players.get(Number(m.i));
    if (!target || target === player) return;
    if (!player.account || !onReport) { fail(player, 'report', 'Reports need an online account. Join again and try once more.'); return; }
    player.reported ??= new Set();
    // (one report per driver per visit, and a handful in all: a flood of reports counts for nothing)
    if (player.reported.has(target.slot + ':' + target.account) || player.reported.size >= 6) { send(player, { t: 'reported', i: target.slot }); return; }
    player.reported.add(target.slot + ':' + target.account);
    send(player, { t: 'reported', i: target.slot });
    if (!target.account) return;
    const why = typeof m.why === 'string' ? m.why.slice(0, 12) : 'other';
    const where = race.phase === 'racing' && race.entrants?.has(target.slot) ? 'race' : 'room';
    Promise.resolve(onReport({ by: player.account, target: target.account, name: target.name, why, where, code })).then((r) => {
      // (the directory gave the driver a friendly name: everyone in the room sees it at once, the driver too)
      if (r?.renamed && players.get(target.slot) === target) rename(target, r.renamed);
    }).catch((error) => console.error('multiplayer: report not kept: ' + String(error?.message ?? error)));
  }
  function rename(player, name) {
    player.name = '';
    player.name = uniqueName(name);
    broadcast({ t: 'name', i: player.slot, name: player.name });
  }

  // ------------------------------------------------------------------------------------------ players
  function freeSlot() {
    for (let i = 0, n = capacity(code); i < n; i++) if (!players.has(i)) return i;
    return -1;
  }
  function uniqueName(name) {
    const taken = new Set([...players.values()].map((p) => nameKey(p.name)));
    if (!taken.has(nameKey(name))) return name;
    for (let n = 2; n < 99; n++) {
      const tryName = name.slice(0, 20 - String(n).length - 1) + '-' + n;
      if (!taken.has(nameKey(tryName))) return tryName;
    }
    return name;
  }

  return {
    code,
    open: isOpenRoom(code),
    get count() { return players.size; },
    get phase() { return race.phase; },

    /**
     * A player comes in. who: { name, account (an id or null), pid (the account's public id), signedIn, car, tab }. Returns the player,
     * or null when the room is full (the connection is told and closed).
     */
    join(conn, who) {
      // (the same page coming back after a dropped connection takes its old place)
      if (who.tab) for (const p of players.values()) if (p.tab === who.tab && p.account === who.account) this.leave(p, 4001, 'replaced');
      const slot = freeSlot();
      if (slot < 0) {
        try { conn.send(encode({ t: 'err', code: 'full', message: 'That room is full.' })); conn.close(4003, 'full'); } catch { /* gone already */ }
        return null;
      }
      const t = now();
      const player = { slot, conn, name: uniqueName(who.name), account: who.account ?? null, pid: typeof who.pid === 'string' ? who.pid : null, signedIn: Boolean(who.signedIn), car: cleanCar(who.car), tab: who.tab ?? null,
        heard: t, tokens: MP.burst, tokensAt: t, pose: null, flags: 0, metre: 0, honkAt: 0, saidAt: 0 };
      players.set(slot, player);
      send(player, { t: 'welcome', v: MP.version, you: slot, code, open: isOpenRoom(code), players: [...players.values()].map(publicPlayer), race: raceView(), now: t });
      broadcast({ t: 'join', p: publicPlayer(player) }, player);
      // (where everyone is now, so the newcomer's street is not empty until each car's next message)
      for (const p of players.values()) if (p !== player && p.pose) send(player, { t: 'p', i: p.slot, c: 0, s: p.pose, f: p.flags });
      if (tag.on) send(player, tag.view());
      onChange(players.size);
      return player;
    },

    leave(player, closeCode = 0, reason = '') {
      if (players.get(player.slot) !== player) return;
      players.delete(player.slot);
      if (closeCode) { try { player.conn.close(closeCode, reason); } catch { /* gone already */ } }
      broadcast({ t: 'leave', i: player.slot });
      tag.leave(player.slot);
      if (!players.size) race = { phase: 'idle' }; else dropFromRace(player);
      onChange(players.size);
    },

    message(player, text) {
      if (players.get(player.slot) !== player) return;
      const t = now();
      player.tokens = Math.min(MP.burst, player.tokens + (t - player.tokensAt) / 1000 * MP.rate) - 1;
      player.tokensAt = t;
      if (player.tokens < 0) { this.leave(player, 4008, 'too many messages'); return; }
      const m = decode(text);
      if (!m) { this.leave(player, 4007, 'bad message'); return; }
      player.heard = t;
      switch (m.t) {
        case 'p': {
          const pose = cleanPose(m.s);
          if (!pose) return;
          player.pose = pose;
          player.flags = (Number(m.f) | 0) & 31;
          const out = { t: 'p', i: player.slot, c: Number.isFinite(m.c) ? m.c : 0, s: pose, f: player.flags };
          if ((race.phase === 'racing' || race.phase === 'countdown') && race.entrants.has(player.slot) && Number.isFinite(m.m)) {
            player.metre = Math.max(0, Math.min(1e6, m.m));
            out.m = Math.round(player.metre * 10) / 10;
          }
          broadcast(out, player);
          tag.moved(player.slot);
          return;
        }
        case 'tag': tag.action(player, m.a); return;
        case 'ping': send(player, { t: 'pong', c: Number.isFinite(m.c) ? m.c : 0, now: t }); return;
        case 'honk':
          if (t - player.honkAt < 250) return;
          player.honkAt = t;
          broadcast({ t: 'honk', i: player.slot }, player);
          return;
        case 'say':
          if (!isSay(m.k) || t - player.saidAt < SAY_EVERY_MS) return;
          player.saidAt = t;
          broadcast({ t: 'say', i: player.slot, k: m.k }, player);
          return;
        case 'me':
          player.car = cleanCar(m.car);
          broadcast({ t: 'me', i: player.slot, car: player.car }, player);
          return;
        case 'race': raceAction(player, m); return;
        case 'report': report(player, m); return;
        default:
      }
    },

    /** A few times a second: the race's clock, and players who have gone quiet. */
    tick() {
      const t = now();
      for (const p of [...players.values()]) if (t - p.heard > MP.idleMs) this.leave(p, 4000, 'idle');
      tag.tick();
      const r = race;
      // (a near race nobody else joined is called off: the proposer does not race alone)
      if (r.phase === 'gather' && t >= r.until) { if (r.in.size >= (r.near ? 2 : 1)) toGrid(); else setIdle(); }
      else if (r.phase === 'grid' && t >= r.until) toCountdown();
      else if (r.phase === 'countdown' && t >= r.goAt) { race = { ...r, phase: 'racing', endBy: r.goAt + RACE.maxMs }; tellRace(); }
      else if (r.phase === 'racing' && t >= r.endBy) toResult();
      else if (r.phase === 'result' && t >= r.until) setIdle();
    },

    info: () => ({ code, count: players.size, phase: race.phase, players: [...players.values()].map((p) => ({ slot: p.slot, name: p.name, account: p.account })) }),
  };
}
