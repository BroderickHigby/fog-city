// waterfront/missions: the missions of the city, and the one way all of them start, run and end.
//
// (Owner, 2026-12-24: "it needs to be easy to understand how it works ... ways for people to start and do the different tasks ... maybe
// they're on the map, or ... one of the announcers say it, and then or it pops up and that's what you do".)
//
//   table.mjs    the missions, one row each      icons.mjs   their signs
//   starts.mjs   when one starts: the ring in the street, the radio call      offers.mjs   which one is offered, and which is next
//   run.mjs      one mission from its start card to its result                hud.js, rings.js   what the player sees of all this
//   lines.mjs    what is said out loud
//   chase/       cars that hunt the player, for any mission
//
// HOW ONE STARTS, one press each: drive slowly (or walk) into its glowing ring; "Start now" on the city map (places() below: a mission is
// a place there like the challenges, playground/index.js); "Play" (Y) on the offer that comes with a radio call; "Next" on the last one's
// result. And the ten-minute loop plays one right after its race: play(id, { from: 'loop' }) starts where the car is, whatever its speed
// (at.rolling: nothing stops), and shows no result card: the loop's card tells it.
//
// What holds the player ends first, as for every button of the city map (main.js letGo): no question, no penalty. Nothing of a mission
// needs the player to be near its ring, or to finish it: one press ends it at once (the × of its box, key X; the controller's X held down; key E
// in one that is played with guns, where X fires), and so do a race, the fly view and a jump on the map. Then a minute is quiet
// (loops/quiet.mjs createRest): no call, no offer.
//
// globalThis.__fogMissions, for the rest of the game: see the end of this file. ?missions=off leaves the module out; ?missions=<id>
// has only that one.
import { cardPad, cardY } from '../pad-buttons.mjs';
import { attachRowSpots, bestOffer, createRecord, nearestSpot, nextAfter } from './offers.mjs';
import { streetHands } from '../street-events/env.js';
import { holdToStop } from '../loops/hold-stop.js';
import { createChase } from './chase/index.js';
import { createHud } from './hud.js';
import { ICONS } from './icons.mjs';
import { createSpeaker, speaks } from './lines.mjs';
import { createRings } from './rings.js';
import { createRun } from './run.mjs';
import { STARTS, createStarts } from './starts.mjs';
import { MISSIONS } from './table.mjs';
import { createStory, LAST } from '../story/story.mjs';
import { lastRace } from '../story/last-race.mjs';
import { storyTold } from '../sticky/mission-offer.mjs';
import { robotNight, survived } from '../story/robot-night.mjs';
import { createEnding } from '../story/ending.js';
import { CALL } from './sounds.mjs';

/** So near (m) a mission begins where the car stands; so near the car is simply put at the ring; further off a picture covers the way. */
const HERE_M = 14, NEAR_M = 260;
/** Which missions are open is asked again this often (s). */
const LOOK_S = 0.5;
/** Faster than this (m/s: 20 mph) one that begins where the car is does not stop it. */
const ROLL_V = 9;
/** The result is closed by a new press on the gas, but not in its first moment (s): whoever only wants to drive on, drives on. */
const NIGHT_WAIT_S = 8;
const DRIVE_ON_S = 0.9, GAS = new Set(['w', 'arrowup', 'shift']);

export function attachMissions(ctx, { missions = MISSIONS } = {}) {
  const only = ctx.params?.get?.('missions');
  if (only === 'off' || !ctx.traffic?.wayAt || !ctx.knocks) return null;
  const one = missions.some((r) => r.id === only);
  // The story (story/): the order of the big games and why each is played. ?story=off, and one mission alone, are without it.
  const story = createStory(ctx.storage, { on: !one && ctx.params?.get?.('story') !== 'off' });
  const rows = one ? missions.filter((r) => r.id === only) : [...missions, robotNight(() => ctx.night?.here() === true), lastRace(() => story.lastOpen(inStory) && Boolean(ctx.race?.startRematch))];
  const hands = streetHands(ctx), record = createRecord(ctx.storage), all = attachRowSpots(rows), listeners = new Set(), files = new Set();
  const pg = () => globalThis.__fogPlayground ?? null;
  const isOpen = (row) => { try { return row.when ? row.when() === true : true; } catch { return false; } };
  let open = all, look = 0, last = null, lastPlayed = null, calls = 0;
  const openRows = () => rows.filter(isOpen);
  /** Can this chapter of the story be played now? (One whose game is not in this version, or not on this device, is left out.) */
  function inStory(id) { const row = rowOf(id); return Boolean(row && (id === LAST || isOpen(row))); }
  const chapter = () => { const c = story.next(inStory), row = c && rowOf(c.id); return row && isOpen(row) ? row : null; };
  /** What is offered to a player at `at`: the story's next chapter (however far: a picture covers the way), and once the story is over the best of all. */
  function pick(at) { const row = chapter(); return row ? { row, ...nearestSpot(row, at), meters: 0 } : bestOffer(openRows().filter(own), record.of, at, { not: lastPlayed ? [lastPlayed] : [] }); }
  /** What begins where the player asks for it, not the race and the night, which are played by others. */
  const own = (r) => !r.race && !r.night;
  const rowOf = (id) => rows.find((r) => r.id === id) ?? null;
  const placeOf = (row, spot) => all.find((p) => p.row === row && p.spot === spot) ?? null;

  // ---------------------------------------------------------------- the hands of one mission
  // (who a mission brings along: people for the street, drawn and avoided like everybody else in it, and somebody on the back seat)
  const cast = { owner: null, people: [], rider: null, shot: false };
  const after = new Set();
  const street = {
    // place(pose): the car is put there. cast.people([...]): people in the street, { id, x, y, z, heading, v, visible }. cast.rider({ id, in }):
    // who rides along: `in` 0 (not here yet, their body is fetched: cast.ready() once it is there), up to 1 (in the seat), between them
    // on the way in through the passenger's door, which stands at cast.door(). shot({ x, y, z, to: { x, y, z } } or null): the camera
    // of a short scene; shot({ near: 0 to 1 }): it comes up to the car from behind, to show what is on it; shot({ high: 1 }): up and back, over the cars of a chase. later(fn): called each frame once the mission is over, until it says true (what it leaves in the street).
    // push(dv, most): the car is that much faster (m/s), up to `most`. drag(most, dv, wobble, shake): flat tires, the car is held under `most`.
    env: (me) => ({ ...hands.of(me), place: (pose) => ctx.act.place(pose), push: (dv, most) => ctx.act.boost?.(dv, most) === true, drag: (most, dv, wobble, shake) => ctx.act.drag?.(most, dv, wobble, shake) === true, later: (fn) => { after.add(fn); },
      shot(at) { if (cast.shot || at) ctx.act.shot?.(at); cast.shot = Boolean(at); cast.owner = me; },
      cast: { people(list) { cast.owner = me; cast.people = list ?? []; }, rider(who) { cast.owner = me; cast.rider = who ?? null; }, door: () => ctx.act.door?.() ?? null, ready: () => ctx.act.riderReady?.(cast.rider?.id) !== false } }),
    along: hands.along,
    drop(me) { hands.drop(me); if (cast.owner === me) { if (cast.shot) ctx.act.shot?.(null); cast.owner = null; cast.people = []; cast.rider = null; cast.shot = false; } },
    // (`street`: other hands for a road of the mission's own, { ground, blocked, hides, people }: heist/)
    chase: ({ street: own, ...options }, env) => createChase(own ? { ...env, ...own } : env, options),
    say: (id, moment) => speaker.say(id, moment),
  };
  // (a line is heard when it has been recorded; the host of Bay FM is the one that the player picked, radio.js)
  const host = () => { try { return globalThis.localStorage?.getItem('bayFmHost') === 'b' ? 'b' : 'a'; } catch { return 'a'; } };
  const speaker = createSpeaker((voice, text, after) => ctx.audio?.()?.voiceLine?.(voice, text, { gain: 0.85, after }) === true, host, (voice, texts) => ctx.audio?.()?.readyLines?.(voice, texts), () => ctx.audio?.()?.speaking?.() === true);
  const hud = createHud({
    slot: ctx.hud ? (node) => ctx.hud.slot('left', node, { order: 6 }) : null,
    act: { stop: () => run.leave(), close: () => run.close('close'), retry: () => again(), next: () => { const n = following(); if (n) begin(n, { from: 'next' }); }, chapter: () => playChapter(), take: () => { const o = starts.info().offer; if (o) { starts.away(); begin(o, { from: 'offer' }); } } },
  });
  const starts = createStarts({ called: record.count() });
  const rings = createRings(ctx.scene, hands.env.ground);
  const me = () => { const g = ctx.get(); return g.walking ?? g.car; };
  /** The place that "Next" on the result starts. */
  function following() {
    const id = run.live(), at = me(), row = id && at && chapter();
    if (row && row.id !== id) return placeOf(row, nearestSpot(row, at).spot);
    const n = id && at ? nextAfter(openRows().filter(own), record.of, id, at) : null;
    return n ? placeOf(n.row, n.spot) : null;
  }
  const run = createRun({
    // (its start card says why it is played, in the place of its name)
    hud: { ...hud, card: (row, retry) => hud.card(row, story.why(row.id)) }, street,
    done(row, out, from) {
      const kept = record.add(row.id, out), dax = story.ended(row.id, out.won);
      if (out.cents) {
        hands.pay.add(out.cents);
        if (from === 'loop') hands.pay.settle(); else hands.pay.bank(); // (the loop's own card says what it paid)
      }
      ctx.emit?.('mission', { id: row.id, name: row.name, won: out.won, stars: out.stars, cents: out.cents, seconds: Math.round(out.seconds), first: kept.first, xp: 150 * out.stars });
      // (the story goes on: nothing else is told but what Dax says, and the big button is the next chapter, also after a second loss)
      return { next: following()?.row ?? null, best: kept.best, dax, on: story.passed(row.id), steps: story.over() ? [] : story.steps(inStory) };
    },
    told(event) {
      if (event.type === 'start') lastPlayed = event.id;
      if (event.type === 'cancel' && event.why !== 'broken' && event.why !== 'retry') story.ended(event.id, false);
      for (const fn of [...listeners]) { try { fn({ ...event }); } catch (error) { console.warn('[missions] listener', error); } }
    },
  });

  // ---------------------------------------------------------------- one begins
  const poseOf = (p) => ({ x: p.x, z: p.z, heading: p.heading });
  function start(place, { from, pose, stage = 0, retry = false, rolling = false }) {
    starts.used(place);
    last = null; shown = 0;
    return run.begin(place.row, place.spot, { pose, from, stage, retry, rolling });
  }
  /** Begin at a place of the table: where the car stands when it is there already (or for the loop), else the car is brought. */
  function begin(place, { from = 'map', here = false, pose = null, ...more } = {}) {
    if (gone || !place || !isOpen(place.row) || hands.online() || pg()?.hopping?.()) return false;
    if (place.row.race) return toLastRace(place);
    if (place.row.night) return toNight(place, from);
    speaker.ready(place.row.id); // (somebody shouts as it begins)
    const g = ctx.get(), at = pose ?? poseOf(place), loop = from === 'loop', atWheel = Boolean(g.car) && !g.walking && g.riding !== 'tram' && g.mode === 'driver';
    const far = atWheel ? Math.hypot(g.car.x - at.x, g.car.z - at.z) : Infinity;
    if (atWheel && (here || (far < HERE_M && !more.retry))) { letGo(loop); return start(place, { from, ...more, pose: poseOf(g.car), rolling: here && Math.abs(g.car.speed) > ROLL_V }); }
    if (atWheel && far < NEAR_M) { letGo(loop); if (ctx.act.place(at)) return start(place, { from, ...more, pose: at }); }
    // (the picture's own letGo ends what is on)
    return Boolean(pg()?.travel?.(at, place.row.name, (went) => { if (went) start(place, { from, ...more, pose: at }); }));
  }
  /** The last race of the story: a picture covers the way to the line, and the race takes over from there (race/index.js). */
  function toLastRace(place) {
    const go = () => ctx.race.startRematch(place.row.race.rival, place.row.race.course, ctx.get().car);
    starts.used(place);
    return Boolean(pg()?.travel?.(poseOf(place), place.row.name, (went) => { if (went) go(); }));
  }
  /** Robot night comes to the player, wherever that is; from the map and at its ring it comes there. */
  function toNight(place, from) {
    if (ctx.night.on() || nightDue > 0) return false;
    // (a rider needs a moment to get out: frame() asks until it gets dark)
    const go = () => { letGo(); starts.used(place); nightDue = NIGHT_WAIT_S; return true; };
    const at = me();
    if (from !== 'map' || Math.hypot(at.x - place.x, at.z - place.z) < NEAR_M) return go();
    return Boolean(pg()?.travel?.(poseOf(place), place.row.name, (went) => { if (went) go(); }));
  }
  /** The next chapter, from anywhere in the city. */
  function playChapter() { const row = chapter(), at = me(); return Boolean(row && at && begin(placeOf(row, nearestSpot(row, at).spot), { from: 'story' })); }
  /** What holds the player ends: a ride, a race, a challenge, the last mission's card. (`loop`: the ten-minute loop asked, and goes on.) */
  function letGo(loop = false) { if (run.live()) run.close('next'); if (pg()?.letGo) pg().letGo({ loop }); else ctx.act.letGo?.({ loop }); }
  function again(from = null) {
    const was = run.again(), row = was && rowOf(was.id), place = row && placeOf(row, was.spot);
    return place ? begin(place, { from: from ?? was.from, pose: poseOf(was.pose), stage: was.stage, retry: true }) : false;
  }

  // ---------------------------------------------------------------- each frame
  const ask = { dt: 0, free: false, rest: false, night: false, seen: true, foot: false, x: 0, z: 0, speed: 0, spots: open, goal: null, pick: () => { const at = me(), o = pick(at); return o ? { ...placeOf(o.row, o.spot), meters: o.meters } : null; } };
  const view = { x: 0, y: 0, z: 0 };
  let nightDue = 0; // (so long Robot night still tries to begin, s)
  let gone = false; // (switched off for the session: off())
  let shown = 0; // (how long the result has been up, s)
  let wasLive = false, wasRace = false; // (was a mission on in the frame before? a race, or the last card of the story?)
  /** Does the player see the offer now? (loops/hud.js: one thing at a time) */
  const offerSeen = () => hud.offered() && ctx.hud?.onScreen?.(hud.nodes.offer) !== false;
  /** The ring that the player's own point on the map stands at, or stood at until they came near it (playground/ takes it away there). */
  function goalAt(at) {
    const w = pg()?.waypoint?.() ?? null;
    if (w) return w.id ? all.find((p) => keyOf(p) === w.id) ?? null : null;
    return ask.goal && Math.hypot(ask.goal.x - at.x, ask.goal.z - at.z) <= STARTS.rearmM ? ask.goal : null;
  }
  function frame(f) {
    const g = f.g, s = f.state, now = g.car;
    hands.frame(f); speaker.step(f.dt);
    if (!now) { hands.flush(f); return; }
    if ((look -= f.dt) <= 0) { look = LOOK_S; const list = all.filter((p) => isOpen(p.row)); if (list.length !== open.length || list.some((p, i) => p !== open[i])) open = list; ask.goal = goalAt(g.walking ?? now); nameStory(); }
    // (put elsewhere at once: not driven through what stands between)
    if (!last || Math.hypot(now.x - last.x, now.z - last.z) > 25 + Math.abs(now.speed) * f.ticks * (1.5 / 60)) last = { ...now };
    // Something else has the car: the mission ends, without a word.
    if (run.live() && (hands.online() || s.racing || s.run || s.intro || (g.mode !== 'driver' && !s.menu) || pg()?.hopping?.())) run.close('race');
    if (run.live()) {
      run.step(f.ticks, last, now, g.walking ?? null, g);
      run.draw(f.dt, now);
    }
    for (const fn of after) { let done = true; try { done = fn(f.dt); } catch (error) { console.warn('[missions] after', error); } if (done) after.delete(fn); }
    if (nightDue > 0) nightDue = run.live() || s.racing || ctx.night.begin() ? 0 : nightDue - f.dt;
    const live = run.live(), at = g.walking ?? now;
    // (it is over, however it ended: the ring that the player stands in now, its own or another one, waits until they have left it)
    if (wasLive && !live) starts.used(null);
    wasLive = Boolean(live);
    // (and so does one that a race, or the last card of the story, leaves them beside: the last race ends at its own ring)
    const race = s.racing || ending.on();
    if (wasRace && !race) starts.stands();
    wasRace = race;
    shown = run.phase() === 'result' ? shown + f.dt : 0;
    ask.dt = f.ticks / 60; ask.foot = Boolean(g.walking); ask.x = at.x; ask.z = at.z; ask.speed = g.walking ? 0 : now.speed; ask.spots = open;
    ask.night = ctx.night?.on() === true || nightDue > 0; ask.rest = Boolean(s.rest) || ask.night; ask.seen = !hud.offered() || offerSeen();
    // (a delivery against the clock has the street, cold-chain/: no ring stops it, and no call covers its card)
    const taken = Boolean(ctx.claimed?.('street'));
    // (nor does one take the car from a booked rider who is near. The ring of the first mission stands where the first race ends, and a car
    // that rolled to its rider through it lost the ride)
    const theirs = s.fare === 'pickup' && Boolean(g.rider) && Math.hypot(g.rider.x - now.x, g.rider.z - now.z) < STARTS.riderM;
    ask.free = !live && !taken && !theirs && !ending.on() && !hands.online() && !s.map && !s.card && !s.menu && !s.quiet && !pg()?.hopping?.() && (s.loose || (s.onFoot && g.mode === 'driver' && !s.racing && !s.run && !s.intro && g.riding !== 'tram' && !ctx.held?.()));
    const out = starts.step(ask);
    if (out.near && !files.has(out.near.id)) { files.add(out.near.id); Promise.resolve().then(out.near.row.load).catch(() => files.delete(out.near?.id)); }
    if (out.start) begin(out.start, { from: 'ring', here: !g.walking });
    if (out.call) call(out.call);
    hud.offer(out.offer && !live && !ending.on() ? { row: out.offer.row, text: (out.offer.row.id === LAST && daxSaid) || (story.why(out.offer.row.id) ?? out.offer.row.goal) } : null);
    ending.frame(f.dt, s);
    // (the light columns stand back while a fare or a delivery is on: its own column is the one that leads)
    const cam = ctx.camera, e = cam.matrixWorld.elements;
    view.x = cam.position.x; view.y = cam.position.y; view.z = cam.position.z;
    rings.frame(f.dt, open, view, Boolean(live) || s.racing || Boolean(s.run) || s.intro || s.quiet || hands.online() || s.fare === 'drop' || taken);
    if (live) hud.frame(at, Math.atan2(-e[8], e[10]));
    last = { x: now.x, y: now.y, z: now.z, heading: now.heading, speed: now.speed, lateral: now.lateral, grounded: now.grounded };
    hands.flush(f);
  }
  /** Bay FM calls one out: a sound that makes one look up, the offer, and what the host says when it has been recorded. */
  function call(o) {
    calls++;
    hands.sound.play(CALL);
    speaker.say(o.row.id, 'call');
  }

  // ---------------------------------------------------------------- keys and the gamepad
  addEventListener('keydown', (event) => {
    if (event.repeat || event.metaKey || event.ctrlKey || event.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(event.target?.tagName ?? '')) return;
    const key = event.key.toLowerCase(), up = hud.up();
    if (pg()?.mapOpen?.() || ending.up()) return; // (the ending has keys of its own)
    const what = up.result ? (key === 'enter' || key === 'y' ? 'main' : key === 'r' ? 'retry' : key === 'n' ? 'next' : key === 'x' || key === 'escape' ? 'close' : null) : null;
    if (what && hud.press(what)) { event.preventDefault(); event.stopImmediatePropagation(); return; }
    if (up.result && GAS.has(key) && shown > DRIVE_ON_S) { hud.press('close'); return; }
    // (the key that ends it, whatever it is at)
    if (!up.result && run.live() && key === (run.on().row.guns ? 'e' : 'x')) { event.preventDefault(); event.stopImmediatePropagation(); run.leave(); return; }
    if (key !== 'y') return;
    // (an offer on the screen, whoever makes it, comes before the story: one thing at a time has this key, and nothing that the screen does not say)
    if (takeOffer() || (storyTold(document.getElementById('sticky-next')) && nextNow())) event.stopImmediatePropagation();
  }, true);
  /** The story's next chapter by its key: Y, or the controller's D-pad down. Not on foot, and not while there is an offer, also one that
   *  waits for somebody who talks: Y at the marker of a jump began a mission at the other end of the city (issue 573). */
  function nextNow() { return ask.free && !ask.foot && !offerSeen() && !ctx.hud?.waiting?.() && playChapter(); }

  /** Key Y and the controller's X take the offer that stands on the screen. */
  function takeOffer() { if (!ask.free || !offerSeen()) return false; hud.nodes.offer.click(); return true; }
  /** The controller's X while a mission is on: a line, and held down it ends it (loops/hold.mjs). On the result it closes it, as B does. */
  function padLeave() {
    const on = run.on();
    return on !== null && (hud.press('close') || holdToStop(() => run.leave(), () => run.on() === on && !hud.up().result));
  }

  // The missions among the places of the city map and the small map (playground/index.js): the same objects every time.
  const onMap = new Map();
  let listed = null, listedFor = null;
  // The story in the Menu: its next chapter, or once more from the start.
  const again$ = globalThis.document?.getElementById?.('menu-race'), storyButton = again$ && globalThis.document.createElement('button');
  if (storyButton) {
    storyButton.id = 'menu-story';
    storyButton.hidden = true; // (until it has a name)
    storyButton.addEventListener('click', () => { if (story.over()) startOver(); ctx.menu?.(false); playChapter(); });
    again$.before(storyButton);
  }
  /** The story from its beginning, and what the voices tell of it. */
  function startOver() { story.again(); globalThis.__fogLoops?.module?.('voices')?.again?.(); }
  function nameStory() {
    const row = chapter(), text = gone ? '' : story.over() ? 'Play the story again' : row ? 'Story · ' + row.name : '';
    if (storyButton && storyButton.textContent !== text) { storyButton.textContent = text; storyButton.hidden = !text; }
  }
  // The end of the last race, won or lost (the garage's rematch with Dax is the same race).
  const ending = createEnding(ctx, { color: () => rowOf(LAST)?.color });
  ctx.on?.((e) => {
    if (e.rematch !== 'dax' || !story.lastOpen(inStory) || story.over()) return;
    const dax = story.ended(LAST, e.won === true);
    if (e.won) ending.due(dax); else starts.soon(0.5);
  }, 'race');
  // The light is back, or the robots have won. A night that comes by itself is this chapter too, once it is the next one.
  let daxSaid = null;
  ctx.night?.ended((how) => {
    if (story.next(inStory)?.id !== 'robot-night') return;
    daxSaid = story.ended('robot-night', survived(how));
    starts.soon(4); // (after what the night itself says)
  });
  nameStory();

  const keyOf = (p) => 'mission:' + p.id + ':' + p.spot;
  function placeFor(p) {
    let o = onMap.get(p);
    if (!o) {
      const shape = new Path2D(ICONS[p.row.icon] ?? ICONS.getaway);
      onMap.set(p, o = { id: keyOf(p), kind: 'mission', mission: p.id, name: p.row.name, line: p.row.goal, place: p.place, pay: p.row.pay, start: { x: p.x, z: p.z, heading: p.heading },
        look: { label: 'Mission', colour: p.row.color, icon(g) { g.save(); g.scale(1 / 12, 1 / 12); g.translate(-12, -12); g.fill(shape, 'evenodd'); g.restore(); } },
        get stars() { return record.of(p.id)?.stars ?? 0; } });
    }
    return o;
  }
  const places = () => { if (listedFor !== open) { listedFor = open; listed = open.map(placeFor); } return listed; };
  /** Who is after the player, and where to go: for the small map. */
  const marked = [];
  function marks() {
    marked.length = 0;
    const s = run.on();
    if (!s) return marked;
    if (s.target) marked.push({ x: s.target.x, z: s.target.z, colour: s.row.color });
    for (const c of s.chases) for (const h of c.pack.list) if (h.on) marked.push({ x: h.x, z: h.z, colour: h.blind > 0.6 ? '#f7c774' : '#ff4a38' });
    return marked;
  }

  const api = Object.freeze({
    /** The best next mission for a player here: { id, name, goal, color, icon, x, z, meters } or null. One not done yet comes first; never the one just played. */
    offer(at = me()) {
      const o = at && pick(at);
      return o ? { id: o.row.id, name: o.row.name, goal: o.row.goal, color: o.row.color, icon: o.row.icon, x: o.x, z: o.z, meters: o.meters } : null;
    },
    /** The purple line leads to its ring. */
    guide(id) { const row = rowOf(id), at = me(), n = row && isOpen(row) && at && nearestSpot(row, at); return n ? Boolean(pg()?.setWaypoint?.({ id: keyOf(placeOf(row, n.spot)) })) : false; },
    /** Start it. from: 'loop' where the car is, at any speed, and no result card; else at its ring. retry: the same again from where it began. */
    play(id, { from = 'map', retry = false, spot = null } = {}) {
      const row = rowOf(id), at = me();
      if (!row || !at || !isOpen(row) || hands.online()) return false;
      if (retry && run.again()?.id === id) return again(from);
      const n = spot === null ? nearestSpot(row, at).spot : spot;
      return begin(placeOf(row, n), { from, here: from === 'loop' });
    },
    /** A race is over: the next offer comes now (finish/). */
    soon: (seconds = 0) => { if (!run.live()) starts.soon(seconds); },
    live: () => run.live(),
    /** The story's next chapter for the line at the map: { id, name, brief (two words, for a phone), color, icon, x, z, offered (its card is up) } or null (over, off, or a mission is on). */
    chapter() {
      const row = run.live() || ctx.night?.on() ? null : chapter(), at = row && me();
      if (!at) return null;
      const n = nearestSpot(row, at);
      return { id: row.id, name: row.name, brief: row.brief ?? row.name, color: row.color, icon: row.icon, x: n.x, z: n.z, offered: hud.offered() || ctx.hud?.waiting?.() === true };
    },
    /** The id of the story's next chapter, or null (story/voices.js asks). */
    nextChapter: () => (ctx.night?.on() ? null : chapter()?.id ?? null),
    playChapter,
    /** (ending: the last card is up or on its way, and nothing else is offered) */
    story: Object.freeze({ over: story.over, ending: () => ending.on(), played: () => rows.filter((r) => story.passed(r.id)).map((r) => r.id), steps: () => story.steps(inStory), again: () => { startOver(); nameStory(); } }),
    /** Is the car held (the start card, the result)? main.js asks every tick. */
    holds: () => run.holds(),
    phase: () => run.phase(),
    /** Do the people of the mission that is on speak themselves? (Then nobody else has a light word: story/voices.js.) */
    speaks: () => speaks(run.live()),
    /** May a gun be out? Not in a mission, but for one that is played with them (its row says `guns`). */
    guns: () => { const row = run.on()?.row; return !row || row.guns === true; },
    /** The mission's people in the street, and who rides along (main.js draws them with everybody else). */
    people: () => cast.people,
    rider: () => cast.rider,
    /** Ends it, whatever it is at. */
    stop: () => run.close('cancel'),
    list: () => rows.map((r) => ({ id: r.id, name: r.name, open: isOpen(r), spots: r.spots, done: Boolean(record.of(r.id)?.done), stars: record.of(r.id)?.stars ?? 0, best: record.of(r.id)?.best ?? 0 })),
    /** Where they start: what else happens in the street keeps clear of these places (street-events/env.js). */
    spots: () => open,
    /** For the city map and the small map (playground/index.js). */
    places, marks, startAt(key) { const p = all.find((o) => keyOf(o) === key); return p ? begin(p, { from: 'map' }) : false; },
    /** main.js's menu pad: new presses of A, B and X. True when a mission took them: X takes the offer (as it takes a rider), once it
     *  has stood long enough to be read (starts.mjs ripe), and held down it ends whatever is on; on the result, and at the end of the story, A is the big button and B closes it. Y is the
     *  result's other button ("Again" beside "Next: ..."), from a slow car as A: from one that still drives the press does nothing, and
     *  nobody gets out under the card. Where there is no other button Y stays the door. */
    padCard({ a = false, b = false, x = false, y = false, driving = false } = {}) {
      const end = ending.up();
      if (x) return end ? ending.press('close') : (starts.ripe() && takeOffer()) || padLeave();
      const other = cardY({ a, b, y, driving, second: !end && hud.has('second') });
      if (other) return other === 'wait' || hud.press('second');
      const press = cardPad({ a, b, driving }), to = end ? ending : hud; // (A starts from a slow car only, B always closes: the same on every card)
      return press.start ? to.press('main') : press.close && to.press('close') && press.taken;
    },
    /** A mission's line has just come on the screen, and nobody can have read it yet (starts.mjs ripeS): a press of X means what it meant before. */
    unread: () => offerSeen() && starts.unread(),
    /** The controller's D-pad down: the line "Next: ..." at the map. True when a chapter began. */
    padNext: () => Boolean(nextNow()),
    /** fn({ type: 'start' | 'finish' | 'fail' | 'cancel', id, from, stars?, cash?, cents?, seconds? }); returns the way to stop listening. */
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    state: () => ({ ...run.state(), offer: starts.info(), rings: rings.info(), up: hud.up(), calls }),
    /** What a computer driver looks at (scripts/qa/waterfront/missions/). */
    test: Object.freeze({ run, places: hands.places, traffic: ctx.traffic, blocked: hands.env.blocked }),
  });
  globalThis.__fogMissions = api;
  /** loops/index.js: the missions failed too often, and no frame of theirs comes any more. From here on the game is one without them
   *  (?missions=off): whoever asks __fogMissions waited for good, for the start card that holds the car or for the last card of the story. */
  function off() {
    gone = true;
    if (globalThis.__fogMissions === api) globalThis.__fogMissions = null;
    for (const end of [() => run.close('broken'), () => ending.off(), () => hud.offer(null), () => rings.frame(0, [], view, true), nameStory]) {
      try { end(); } catch (error) { console.warn('[missions] off', error); }
    }
  }
  return { frame, info: api.state, api, off };
}
