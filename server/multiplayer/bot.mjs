// A scripted driver for testing multiplayer alone: it takes a place in a room and drives a circle,
// and joins and finishes any race. `node server/multiplayer/bot.mjs <server> <room> [x z [radius [speed]]]`,
// e.g. `node server/multiplayer/bot.mjs http://127.0.0.1:8790 QUAKE 1200 -850 12 8`.
// It knows no streets: it drives through whatever is at that place.
import { pathToFileURL } from 'node:url';
import { MP, packPose } from '../../waterfront/multiplayer/protocol.mjs';

export async function startBot({ base, room, x = 0, z = 0, y = 0, radius = 12, speed = 8, name = null, finishAfterMs = 25_000, propose = null, log = () => {} }) {
  const session = await (await fetch(base + '/mp/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).json();
  if (name) await fetch(base + '/mp/me', { method: 'PATCH', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + session.token }, body: JSON.stringify({ name }) });
  const ws = new WebSocket(base.replace(/^http/, 'ws') + '/mp/room/' + room);
  const send = (m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };
  let me = -1, timer = null, started = Date.now(), race = { phase: 'idle' }, tag = { phase: 'idle' }, metre = 0, finishTimer = null;
  const state = { get me() { return me; }, get race() { return race; }, get tag() { return tag; }, seen: new Map(), /** the lines the others said */ said: [], send, /** moves the middle of its circle */ place(nx, nz) { x = nx; z = nz; }, propose: (course) => send({ t: 'race', a: 'propose', course }), close() { clearInterval(timer); clearTimeout(finishTimer); ws.close(); } };
  ws.addEventListener('open', () => send({ t: 'hello', v: MP.version, session: session.token, car: 'riptide-spider' }));
  ws.addEventListener('message', (event) => {
    const m = JSON.parse(event.data);
    if (m.t === 'welcome') {
      me = m.you; race = m.race;
      log('seated as ' + m.players.find((p) => p.i === me)?.name + ' in ' + m.code);
      timer = setInterval(() => {
        const t = (Date.now() - started) / 1000, a = t * speed / radius;
        // (round the circle clockwise: the heading is the tangent)
        const car = { x: x + radius * Math.sin(a), y, z: z - radius * Math.cos(a), heading: a + Math.PI / 2, speed, lateral: 0, pitch: 0, roll: 0 };
        if (race.phase === 'racing' && race.entrants.includes(me)) metre += speed / MP.poseHz;
        send({ t: 'p', c: Math.round(performance.now()), s: packPose(car, 0.2), f: 0, ...(race.phase === 'racing' ? { m: metre } : {}) });
      }, 1000 / MP.poseHz);
      setInterval(() => send({ t: 'ping', c: Date.now() }), MP.pingMs).unref?.();
      if (propose) send({ t: 'race', a: 'propose', course: propose });
    } else if (m.t === 'p') state.seen.set(m.i, m);
    else if (m.t === 'say') state.said.push(m);
    else if (m.t === 'tag') tag = m;
    else if (m.t === 'race') {
      const before = race.phase;
      race = m;
      if (m.phase !== before) log('race: ' + m.phase);
      if (m.phase === 'gather' && !m.in.includes(me)) send({ t: 'race', a: 'in' });
      if (m.phase === 'grid' && m.entrants.includes(me) && !m.ready.includes(me)) send({ t: 'race', a: 'ready' });
      if (m.phase === 'racing' && before !== 'racing' && m.entrants.includes(me)) {
        metre = 0;
        finishTimer = setTimeout(() => send({ t: 'race', a: 'finish', ms: finishAfterMs }), finishAfterMs);
      }
    } else if (m.t === 'err') log('error: ' + m.message);
  });
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', () => reject(Error('could not connect')), { once: true }); });
  return state;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [base = 'http://127.0.0.1:8790', room = 'QUAKE', x = '0', z = '0', radius = '12', speed = '8'] = process.argv.slice(2);
  await startBot({ base: base.replace(/\/$/, ''), room: room.toUpperCase(), x: Number(x), z: Number(z), radius: Number(radius), speed: Number(speed), name: 'Test-Driver', log: (line) => console.log(line) });
}
