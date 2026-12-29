// Things people do together on the sidewalks and plazas of the ten-minute drive: musicians with a crowd, a dance act,
// a cart with a line, tourists with a guide, people who film the view. Same rules as activities.mjs, which adds them to
// its catalog: pure, the same group and t give the same frame. The group faces -z; `places.mjs` turns that to the street.
import { clamp, rand } from './rig.mjs';
import { stand, dance, laugh, side, blendPose, sit } from './moves.mjs';
import { addMusicActs } from '../street-music/acts.mjs';

/** Adds the acts to the catalog. `kit`: activities.mjs def, ACTIVITIES, adult, child, cyc, pulse, face. */
export function addStreetActs({ def, ACTIVITIES, adult, child, cyc, pulse, face }) {
  // Moves props of a borrowed act to its place in this one: `by` members come before it, and it stands at (dx, dz).
  const movedProps = (props, by, dx, dz) => props.map((p) => ({
    ...p,
    ...(p.attach && { attach: { ...p.attach, m: p.attach.m + by } }),
    ...(p.x !== undefined && { x: p.x + dx, z: p.z + dz }),
  }));
  /** A half ring of people round an act at (0, 0) who stand toward +z of it: [x, z, heading] of listener i of n. */
  const halfRing = (g, i, n, r = 3.3) => {
    const row = i % 3 === 2 ? 1 : 0, a = -1.25 + (2.5 * (i + 0.5)) / n + 0.08 * (rand(g.seed, 'a' + i) - 0.5);
    const d = r + row * 0.95 + 0.35 * rand(g.seed, 'r' + i), x = Math.sin(a) * d, z = Math.cos(a) * d;
    return [x, z, face(x, z, 0, 0)];
  };
  const FAN = ['clap', 'film', 'nod', 'sway', 'clap', 'dance', 'film', 'nod', 'sway'];
  const fans = (n, kids = 2) => [...Array.from({ length: n - kids }, (_, i) => adult('listener', { slot: i, kind2: FAN[i % FAN.length] })),
    ...Array.from({ length: kids }, (_, i) => child('listener', { slot: n - kids + i, kind2: i ? 'dance' : 'jump' }))];
  /** The people round an act: what they do to the beat, and a cheer (0 to 1). */
  function listen(g, t, beat, cheer, list, first, out, props) {
    list.forEach((m, i) => {
      const d = m.d, [x, z, toAct] = halfRing(g, i, list.length), k = m.kind2, sw = Math.sin(beat * Math.PI * 0.5 + i * 1.3);
      let heading = toAct + 0.05 * sw, lift = 0, pose;
      if (k === 'dance') { pose = dance(d, i % 2 && m.kind !== 'child' ? 'twist' : 'sway', beat * 0.5 + i * 0.3); heading += (pose.turn ?? 0) * 0.5; } else if (k === 'jump') {
        const hop = Math.max(0, Math.sin(beat * Math.PI));
        lift = 0.12 * hop;
        pose = { ...stand(d), handL: side(-1, 0.12, 0.45, -0.1), handR: side(1, 0.12, 0.45, -0.1), mouth: 0.6 };
      } else if (k === 'film') {
        pose = { ...stand(d), handL: side(-1, -0.12, 0.28, -0.34), handR: side(1, -0.12, 0.3, -0.34), hNod: -0.08 };
        props.push({ type: 'phone', attach: { m: first + i, joint: 'wrR', offset: [-0.05, 0.05, 0] } });
      } else if (k === 'clap') {
        const c = Math.abs(Math.sin(beat * Math.PI));
        pose = { ...stand(d), handL: side(-1, -0.06 + 0.08 * c, -0.12, -0.32), handR: side(1, -0.06 + 0.08 * c, -0.12, -0.32), hNod: 0.06 * c };
      } else if (k === 'nod') pose = { ...stand(d), hNod: 0.08 + 0.12 * Math.abs(Math.sin(beat * Math.PI)), pLean: 0.03 * sw };
      else pose = dance(d, 'sway', beat * 0.5 + i * 0.7);
      if (cheer > 0.01 && k !== 'film') {
        const c = Math.abs(Math.sin(t * 9 + i));
        pose = blendPose({ ...stand(d), ...pose }, i % 3 === 0
          ? { ...stand(d), handL: side(-1, 0.18, 0.55, -0.08), handR: side(1, 0.18 + 0.05 * c, 0.55, -0.08), mouth: 0.9, hNod: -0.2 }
          : { ...stand(d), handL: side(-1, -0.08 + 0.09 * c, -0.16, -0.3), handR: side(1, -0.08 + 0.09 * c, -0.16, -0.3), mouth: 0.6 }, cheer, d);
        lift = 0;
      }
      if (pose.turn !== undefined) { pose = { ...pose }; delete pose.turn; }
      out.push({ x, z, heading, lift, pose });
    });
  }
  const SONG = 33, BAND = 40; // (the clock of the bandshell band, whose players these are)
  const musicians = (key, label, roles, crowd) => def(key, {
    label, radius: 4.4, stare: 'look', fixed: true,
    cast: () => [...roles.map((role) => adult(role, { plays: true })), ...fans(crowd)], // (plays: the hands are on an instrument, small-talk/ leaves them)
    frame(g, t, ms) {
      const n = roles.length, u = cyc(t, BAND), players = ms.slice(0, n), fr = ACTIVITIES.band.frame(g, t, players);
      // (the band's own frame has its singer 1.2 m in front of the drums and faces +z, as here)
      const dz = -1.2, out = fr.members.map((st) => ({ ...st, x: st.x * 0.62, z: st.z + dz }));
      const props = movedProps(fr.props.filter((p) => p.type !== 'amp' && p.type !== 'drum-kit'), 0, 0, dz);
      props.push({ type: 'amp', x: -1.15, y: 0, z: -0.75, yaw: Math.PI + 0.25 }, { type: 'guitar-case', x: 0.75, y: 0, z: 1.35, yaw: 0.2 });
      listen(g, t, t * 2, u < SONG ? 0 : pulse(u, SONG + 0.3, BAND - 0.3, 0.5), ms.slice(n), n, out, props);
      return { members: out, props };
    },
  });
  musicians('busker', 'A singer with a guitar and a crowd', ['singer'], 10);
  musicians('busker-duo', 'A singer and a saxophone player with a crowd', ['singer', 'sax'], 12);

  def('street-dancers', {
    label: 'Three street dancers and the ring that claps them on', radius: 4.6, stare: 'look', fixed: true,
    cast: () => [...Array.from({ length: 3 }, (_, i) => adult('dancer', { slot: i })), ...fans(11)],
    frame(g, t, ms) {
      const out = [], props = [{ type: 'speaker', x: -1.5, y: 0, z: -1.3, yaw: Math.PI }], beat = t * 1.9, turn = Math.floor(t / 8) % 4, u = cyc(t, 8);
      ms.slice(0, 3).forEach((m, i) => {
        // each has the floor for 8 s in turn, and then all three dance the same steps
        const solo = turn === i, all = turn === 3, d = m.d, home = [(i - 1) * 1.15, i === 1 ? -0.7 : -0.35], k = solo ? pulse(u, 0.1, 7.6, 0.8) : 0;
        let pose = solo || all ? dance(d, all ? 'armsUp' : ['twist', 'armsUp', 'sway'][i], beat * (all ? 0.5 : 0.75)) : { ...stand(d), handL: side(-1, -0.06 + 0.08 * Math.abs(Math.sin(beat * Math.PI)), -0.12, -0.32), handR: side(1, -0.06 + 0.08 * Math.abs(Math.sin(beat * Math.PI)), -0.12, -0.32) };
        let heading = Math.PI + (pose.turn ?? 0) + (solo ? Math.PI * 4 * clamp((u - 3) / 2.2, 0, 1) : 0), lift = 0;
        if (solo && u > 5.6 && u < 6.3) lift = 0.42 * Math.sin(((u - 5.6) / 0.7) * Math.PI); // a jump to finish
        if (pose.turn !== undefined) { pose = { ...pose }; delete pose.turn; }
        out.push({ x: home[0] * (1 - 0.8 * k), z: home[1] + 0.9 * k, heading, lift, pose });
      });
      listen(g, t, beat, u > 6.2 ? pulse(u, 6.2, 8, 0.35) : 0, ms.slice(3), 3, out, props);
      return { members: out, props };
    },
  });

  def('cart-line', {
    label: 'An ice cream cart with a line', radius: 3.8, stare: 'look', fixed: true,
    cast: (g) => [...ACTIVITIES['icecream-queue'].cast(g), adult('vendor')],
    frame(g, t, ms) {
      const n = ms.length - 1, v = ms[n], d = v.d, u = cyc(t, 13), fr = ACTIVITIES['icecream-queue'].frame(g, t, ms.slice(0, n));
      const scoop = pulse(u, 4.8, 8.4, 0.5), hand = pulse(u, 8.2, 9.8, 0.4);
      const pose = { ...stand(d), cBend: 0.3 * scoop, hNod: 0.3 * scoop, handR: side(1, 0.02, -0.12 - 0.16 * scoop + 0.12 * hand + 0.03 * scoop * Math.sin(t * 9), -0.3 - 0.16 * hand), handL: side(-1, -0.02, -0.18, -0.3), mouth: 0.3 * hand };
      return {
        members: [...fr.members.map((st) => ({ ...st, lift: 0 })), { x: 0, z: -1.75, heading: Math.PI, pose }],
        props: [...fr.props, { type: 'cart', x: 0, y: 0, z: -0.95, yaw: Math.PI, color: g.seed % 4 }],
      };
    },
  });

  def('tour-group', {
    label: 'A guide with a flag and a group of tourists', radius: 4, stare: 'stop', fixed: true,
    cast: () => [adult('guide'), ...Array.from({ length: 9 }, (_, i) => adult('tourist', { slot: i })), child('tourist', { slot: 9 }), child('tourist', { slot: 10 })],
    frame(g, t, ms) {
      const out = [], props = [], per = 11, n = Math.floor(t / per), u = t - n * per, aim = 0.9 * Math.sin(n * 2.4);
      const point = pulse(u, 2, 7, 0.6);
      ms.forEach((m, i) => {
        const d = m.d;
        if (m.role === 'guide') {
          out.push({ x: 0, z: 0, heading: Math.PI + aim * 0.4 * point, pose: { ...stand(d), handL: side(-1, 0.08, 0.5, -0.06), handR: side(1, 0.15 + 0.3 * point, -0.3 + 0.5 * point, -0.12 - 0.3 * point), mouth: 0.25 + 0.3 * Math.abs(Math.sin(t * 5.1) * Math.sin(t * 1.3)), hTurn: aim * 0.5 * point } });
          props.push({ type: 'guide-flag', attach: { m: i, joint: 'wrL', offset: [0, 0, 0] } });
          return;
        }
        const s = m.slot, [x, z, toGuide] = halfRing(g, s, ms.length - 1, 1.9), what = (s * 5 + n) % 4, k = ({ 0: pulse(u, 3, 8, 0.5), 1: pulse(u, 3.5, 6.5, 0.5) })[what] ?? 0;
        // (all look where the guide points; some take its picture, some point at it too, two laugh about it)
        const look = Math.atan2(Math.sin(Math.PI + aim - toGuide), Math.cos(Math.PI + aim - toGuide)) * point;
        let pose = { ...stand(d), hTurn: clamp(look, -1, 1) * 0.6, cLean: 0.03 * Math.sin(t * 0.6 + s) };
        if (what === 0) { pose = blendPose(pose, { ...pose, handL: side(-1, -0.12, 0.28, -0.34), handR: side(1, -0.12, 0.3, -0.34) }, k, d); if (k > 0.5) props.push({ type: 'phone', attach: { m: i, joint: 'wrR', offset: [-0.05, 0.05, 0] } }); } else if (what === 1) pose = blendPose(pose, { ...pose, handR: side(1, 0.3, 0.3, -0.5) }, k, d);
        else if (what === 2 && u > 7.5 && u < 10) pose = laugh(d, t + s, pose, { k: pulse(u, 7.5, 10, 0.5) });
        out.push({ x, z, heading: toGuide + look * 0.35, pose });
      });
      return { members: out, props };
    },
  });

  // The people who come to look at a street event (index.js addGroup): two loose rows along the curb that face -z, the
  // street. g.size: 4 to 8 people; g.cheers: the times on the group's clock when they throw their arms up (index.js cheer).
  def('audience', {
    label: 'A small audience at the curb for a street event', radius: 3.2, stare: 'look', fixed: true, onDemand: true,
    cast: (g) => { const n = clamp(Math.round(g.size ?? 6), 4, 8); return Array.from({ length: n }, (_, i) => (i === 3 && n > 5 ? child : adult)('watcher', { slot: i })); },
    frame(g, t, ms) {
      const out = [], props = [], front = Math.ceil(ms.length / 2), cheers = g.cheers ?? [];
      ms.forEach((m, i) => {
        const d = m.d, s = m.slot, r = (k) => rand(m.seed, k), back = s >= front, n = back ? ms.length - front : front;
        // (the second row looks between the shoulders of the first; a child stands in front)
        const x = ((back ? s - front : s) - (n - 1) / 2) * 0.92 + (back ? 0.4 : 0) + 0.12 * (r('x') - 0.5), z = (back ? 0.95 : 0) + 0.2 * (r('z') - 0.5);
        const sway = Math.sin(t * (0.5 + 0.3 * r('sway')) + s), kind = m.kind === 'child' ? 'hop' : ['film', 'clap', 'arms', 'point'][(s + (g.seed % 4)) % 4];
        let pose = { ...stand(d), cLean: 0.03 * sway, hTurn: 0.25 * sway }, lift = 0;
        if (kind === 'film') {
          pose = { ...pose, hTurn: 0.12 * sway, handL: side(-1, -0.12, 0.28, -0.34), handR: side(1, -0.12, 0.3, -0.34), hNod: -0.06 };
          props.push({ type: 'phone', attach: { m: i, joint: 'wrR', offset: [-0.05, 0.05, 0] } });
        } else if (kind === 'clap') {
          const c = Math.abs(Math.sin(t * 5.2 + s)), k = pulse(cyc(t + 7 * r('clap'), 9), 1, 6, 0.4);
          pose = blendPose(pose, { ...pose, handL: side(-1, -0.06 + 0.08 * c, -0.12, -0.32), handR: side(1, -0.06 + 0.08 * c, -0.12, -0.32) }, k, d);
        } else if (kind === 'point') pose = blendPose(pose, { ...pose, handR: side(1, 0.2, 0.25, -0.55), mouth: 0.4 }, pulse(cyc(t + 7 * r('point'), 8), 1, 3.2, 0.4), d);
        // the cheer: up in a quarter of a second, each a moment after the other, with hops while the arms are up
        const wait = 0.3 * r('wait'), up = cheers.reduce((k, at) => Math.max(k, pulse(t, at + wait, at + wait + 2.6, 0.25)), 0);
        if (up > 0) {
          const c = Math.abs(Math.sin(t * 8 + s));
          pose = blendPose(pose, { ...stand(d), handL: side(-1, 0.16 + 0.04 * c, 0.55, -0.08), handR: side(1, 0.16 + 0.04 * c, 0.55, -0.08), mouth: 0.9, hNod: -0.2 }, up, d);
          if (kind !== 'film') lift = 0.13 * up * c;
        } else if (kind === 'hop') lift = 0.08 * Math.max(0, Math.sin(t * 6)) * pulse(cyc(t, 7), 1, 4, 0.4);
        out.push({ x, z, heading: 0.12 * sway, lift, pose });
      });
      return { members: out, props };
    },
  });

  def('steps-friends', {
    label: 'Friends who sit on the ground with coffee and one who tells a story', radius: 2.6, stare: 'look', fixed: true,
    cast: () => [adult('teller'), ...Array.from({ length: 4 }, (_, i) => adult('friend', { slot: i }))],
    frame(g, t, ms) {
      const out = [], props = [], u = cyc(t, 12), big = pulse(u, 6, 8.5, 0.4);
      ms.forEach((m, i) => {
        const d = m.d;
        if (m.role === 'teller') { const w = Math.sin(t * 2.2); return void out.push({ x: 0, z: 0, heading: Math.PI + 0.3 * Math.sin(t * 0.4), pose: { ...stand(d), handL: side(-1, 0.1 + 0.05 * big + 0.05 * w, -0.1 + 0.5 * big, -0.32), handR: side(1, 0.1 + 0.05 * big - 0.05 * w, -0.1 + 0.5 * big, -0.32), mouth: 0.4 + 0.3 * Math.abs(w) } }); }
        const a = -0.9 + m.slot * 0.6, x = Math.sin(a) * 1.7, z = Math.cos(a) * 1.7;
        const pose = u > 8 && u < 11 ? laugh(d, t + i, sit(d, 'cross'), { k: pulse(u, 8, 11, 0.5) }) : sit(d, 'cross');
        out.push({ x, z, heading: face(x, z, 0, 0), pose: { ...pose, seated: true } });
        props.push({ type: 'cup', x: x * 0.8 + 0.2, y: 0.055, z: z * 0.8 });
      });
      return { members: out, props };
    },
  });

  addMusicActs({ def, adult, child, cyc, pulse, face, fans, listen }); // (the brass band, the drummers, the market's fiddlers: street-music/)
}
