// The musicians and sellers of the first drive along the Embarcadero, on park life's rig (park-life/activities.mjs:
// pure, the same group and t give the same frame; the players stand at -z and play toward +z, where the crowd is).
//   brass-band, bucket-drummers, steel-pan, fiddlers   play the tunes of bands.mjs, on the beat of their tune
//   balloon-seller                                     lets go of the whole bunch when a car runs at him (g.jolt)
//   market-stand                                       the seller and the shoppers of one more farmers market stall
import { clamp, rand } from '../park-life/rig.mjs';
import { stand, side, dance } from '../park-life/moves.mjs';

/** Beats a second of each tune (scripts/audio/make-street-music.mjs). */
const BEAT = { brass: 104 / 60, buckets: 118 / 60, steel: 112 / 60, fiddle: 122 / 60 };
/** Seconds after a car ran at them: for this long the players hold still, arms up. */
const HOLD = 1.3;

export function addMusicActs({ def, adult, child, cyc, pulse, face, fans, listen }) {
  const at = (d, k) => d.hipY + k * d.H / 1.72;
  const startled = (g, t) => { const s = t - (g.jolt ?? -99); return s >= 0 && s < HOLD; };
  /** Hands up in the air: "hey!" */
  const hey = (d) => ({ ...stand(d), handL: side(-1, 0.22, 0.45, -0.12), handR: side(1, 0.22, 0.45, -0.12), mouth: 0.9, hNod: -0.1 });
  /** Steps on the spot to the beat. */
  const march = (d, beat, up = 0.07) => {
    const s = Math.sin(beat * Math.PI);
    return { ...stand(d), hipY: d.hipY * (0.985 - 0.012 * Math.abs(s)), pLean: 0.05 * s, footL: [-d.hipHalf, d.ankleY + up * Math.max(0, s), 0], footR: [d.hipHalf, d.ankleY + up * Math.max(0, -s), 0] };
  };
  /** An act of players and a ring of people: play(g, t, beat, d, role, i) gives { x, z, heading, pose, props }. */
  const band = (key, label, bps, roles, crowd, radius, play, extra = () => []) => def(key, {
    label, radius, stare: 'look', fixed: true,
    cast: () => [...roles.map((role) => adult(role, { plays: true })), ...fans(crowd)],
    frame(g, t, ms) {
      const out = [], props = [...extra(g, t)], beat = t * bps, n = roles.length, stop = startled(g, t);
      roles.forEach((role, i) => {
        const p = play(g, t, beat, ms[i].d, role, i);
        out.push({ x: p.x, z: p.z, heading: p.heading, pose: stop ? hey(ms[i].d) : p.pose });
        for (const q of p.props ?? []) props.push(q.type && q.x === undefined ? { ...q, attach: { m: i, joint: 'P', ...q.attach } } : q);
      });
      listen(g, t, beat, 0.9 * pulse(cyc(t, 34), 29, 33, 0.5), ms.slice(n), n, out, props);
      return { members: out, props };
    },
  });

  band('brass-band', 'A brass band that plays a New Orleans street parade', BEAT.brass, ['trumpet', 'trombone', 'tuba', 'trumpet', 'snare', 'bass-drum'], 9, 5, (g, t, beat, d, role, i) => {
    const x = [-1.05, 0, 1.15, 1.95, -1.9, 0.1][i], z = [0.35, 0.65, 0.2, -0.65, -0.65, -1.15][i], heading = Math.PI + 0.12 * x + 0.12 * Math.sin(beat * Math.PI * 0.5), base = march(d, beat);
    const lift = 0.1 * Math.sin(beat * Math.PI * 0.25 + i);
    if (role === 'trumpet') return { x, z, heading, props: [{ type: 'trumpet', attach: { joint: 'head', offset: [0, 0, 0] } }],
      pose: { ...base, hNod: -0.12 - lift, handL: [-0.05, at(d, 0.62) + lift * 0.3, -0.3], handR: [0.07, at(d, 0.6) + lift * 0.3, -0.36], elbowL: [-1, -0.4, 0.1], elbowR: [1, -0.4, 0.1], mouth: 0.15 } };
    if (role === 'trombone') { const slide = 0.12 + 0.12 * Math.sin(beat * Math.PI * 0.5) * Math.sin(beat * 1.3); return { x, z, heading, props: [{ type: 'trombone', attach: { joint: 'head', offset: [0, 0, 0] } }],
      pose: { ...base, hNod: -0.06 - lift, handL: [-0.08, at(d, 0.6), -0.26], handR: [0.05, at(d, 0.56), -0.42 - slide], elbowL: [-1, -0.4, 0.1], elbowR: [1, -0.5, 0.1], mouth: 0.15 } }; }
    if (role === 'tuba') return { x, z, heading, props: [{ type: 'sousaphone', attach: { offset: [0, 0.38, 0] } }],
      pose: { ...base, hNod: 0.02, handL: [-0.2, at(d, 0.36), -0.28], handR: [0.16, at(d, 0.3), -0.3], elbowL: [-1, -0.3, 0.1], elbowR: [1, -0.3, 0.1], mouth: 0.15 } };
    if (role === 'snare') { const roll = Math.sin(beat * Math.PI * 4); return { x, z, heading, props: [{ type: 'street-snare', attach: { offset: [0, 0.04, -0.34] } }],
      pose: { ...base, hNod: 0.15, handL: [-0.12, at(d, 0.2) + 0.06 * Math.max(0, roll), -0.4], handR: [0.12, at(d, 0.2) + 0.06 * Math.max(0, -roll), -0.4], elbowL: [-1, -0.3, 0.2], elbowR: [1, -0.3, 0.2] } }; }
    const boom = Math.max(0, Math.sin(beat * Math.PI));
    return { x, z, heading, props: [{ type: 'street-bass-drum', attach: { offset: [0, 0.18, -0.42] } }],
      pose: { ...base, cBend: -0.06, handL: [-0.42 - 0.12 * boom, at(d, 0.24), -0.4], handR: [0.42 + 0.16 * boom, at(d, 0.3), -0.42], elbowL: [-1, 0, 0.2], elbowR: [1, 0, 0.2] } };
  });

  // Upside-down buckets on the ground; the drummers sit on crates behind them.
  const BUCKETS = [[-1.35, -0.1], [0, 0.2], [1.35, -0.1]];
  band('bucket-drummers', 'Three drummers on plastic buckets', BEAT.buckets, ['drummer', 'drummer', 'drummer'], 10, 4.7, (g, t, beat, d, role, i) => {
    const [x, bz] = BUCKETS[i], fast = [2, 4, 4][i], hit = (ph) => 0.2 * Math.abs(Math.sin((beat * fast * 0.5 + ph) * Math.PI)), show = pulse(cyc(t + i * 5, 15), 1, 3, 0.3);
    return { x, z: bz - 0.62, heading: Math.PI, pose: { ...stand(d), seated: true, hipY: 0.5, pz: 0.02, cBend: 0.18, hNod: 0.12 + 0.14 * Math.abs(Math.sin(beat * Math.PI)), hTurn: 0.3 * Math.sin(t * 0.7 + i),
      footL: [-0.3, d.ankleY, -0.4], footR: [0.3, d.ankleY, -0.36], kneeL: [-0.6, 0.6, -1], kneeR: [0.6, 0.6, -1],
      handL: [-0.17, 0.56 + hit(0) + 0.55 * show, -0.5 + 0.15 * show], handR: [0.17, 0.56 + hit(0.5), -0.5], elbowL: [-1, 0, 0.3], elbowR: [1, 0, 0.3], mouth: 0.4 * show },
      props: [{ type: 'stick', attach: { joint: 'wrL', offset: [0, 0.03, -0.06] }, pitch: -0.35 }, { type: 'stick', attach: { joint: 'wrR', offset: [0, 0.03, -0.06] }, pitch: -0.35 }] };
  }, () => [...BUCKETS.flatMap(([x, z], i) => [{ type: 'bucket', x, y: 0, z, color: i }, { type: 'crate-seat', x, y: 0, z: z - 0.66, yaw: 0.1 * i }]),
    { type: 'bucket', x: -0.72, y: 0, z: 0.05, color: 3 }, { type: 'bucket', x: 0.7, y: 0, z: 0.05, color: 1 }, { type: 'guitar-case', x: 0.2, y: 0, z: 1.3, yaw: 0.15 }]);

  band('steel-pan', 'A steel pan player and a friend who dances', BEAT.steel, ['pan', 'dancer'], 9, 4.5, (g, t, beat, d, role) => {
    if (role === 'dancer') { const pose = { ...dance(d, 'armsUp', beat * 0.5) }; delete pose.turn; return { x: 1.7, z: -0.1, heading: Math.PI + 0.5 * Math.sin(beat * 0.4), pose }; }
    const hit = (ph) => 0.07 * Math.abs(Math.sin((beat + ph) * Math.PI)), over = 0.11 * Math.sin(beat * 1.9);
    return { x: 0, z: -0.62, heading: Math.PI, pose: { ...march(d, beat * 0.5, 0.03), cBend: 0.12, hNod: 0.3, handL: [-0.13 + over, 1.0 + hit(0), -0.46], handR: [0.13 + over, 1.0 + hit(0.5), -0.5], elbowL: [-1, -0.2, 0.2], elbowR: [1, -0.2, 0.2], mouth: 0.3 } };
  }, () => [{ type: 'steelpan', x: 0, y: 0, z: 0 }, { type: 'guitar-case', x: 0.5, y: 0, z: 1.25, yaw: -0.2 }]);

  band('fiddlers', 'A fiddler, a guitar player and a double bass at the farmers market', BEAT.fiddle, ['fiddle', 'guitar', 'bass'], 9, 4.5, (g, t, beat, d, role) => {
    const base = march(d, beat, role === 'bass' ? 0 : 0.05);
    if (role === 'fiddle') { const bow = 0.16 * Math.sin(beat * Math.PI * 2); return { x: 0, z: 0.25, heading: Math.PI + 0.3 * Math.sin(t * 0.5),
      props: [{ type: 'fiddle', attach: { offset: [0, 0, 0] }, y: 0 }, { type: 'bow', attach: { joint: 'wrR', offset: [0, 0.03, -0.06] }, yaw: 0.35 }],
      pose: { ...base, hTurn: -0.35, hTilt: -0.2, hNod: 0.12, handL: [-0.36, at(d, 0.42), -0.36], handR: [0.2 + bow, at(d, 0.45) + 0.3 * bow, -0.3], elbowL: [-0.6, -1, 0], elbowR: [1, -0.3, 0.1] } }; }
    if (role === 'guitar') { const strum = Math.sin(beat * Math.PI * 2); return { x: -1.25, z: -0.15, heading: Math.PI + 0.25, props: [{ type: 'guitar', attach: { offset: [0, 0.2 * d.H / 1.72, -0.17] } }],
      pose: { ...base, hNod: 0.1, handR: [0.03, at(d, 0.18) + 0.05 * strum, -0.25], elbowR: [1, -0.4, 0.4], handL: [-0.4 * d.H / 1.72, at(d, 0.36), -0.2], elbowL: [-1, -0.6, 0.2], mouth: 0.3 } }; }
    const pluck = Math.max(0, Math.sin(beat * Math.PI));
    return { x: 1.3, z: -0.35, heading: Math.PI - 0.25, props: [{ type: 'double-bass', x: 1.36, y: 0, z: 0.02, yaw: -0.25 }],
      pose: { ...base, cBend: 0.1, handL: [-0.2, at(d, 0.47), -0.34], handR: [0.12 + 0.05 * pluck, at(d, 0.12), -0.34], elbowL: [-1, 0, 0.2], elbowR: [1, -0.2, 0.3] } };
  }, () => [{ type: 'guitar-case', x: -0.5, y: 0, z: 1.3, yaw: 0.2 }]);

  // A big bunch of balloons on strings. When a car runs at the seller the whole bunch goes up into the sky.
  const BUNCH = Array.from({ length: 16 }, (_, i) => { const a = i * 2.4, r = 0.16 + 0.2 * Math.sqrt(i); return [Math.cos(a) * r, 2.55 + 0.34 * (i % 4) + 0.2 * Math.sin(i * 1.7), Math.sin(a) * r]; });
  def('balloon-seller', {
    label: 'A balloon seller with children', radius: 3, stare: 'look', fixed: true,
    cast: () => [adult('seller'), child('fan', { slot: 0 }), child('fan', { slot: 1 }), child('fan', { slot: 2 }), adult('parent', { slot: 3 }), adult('parent', { slot: 4 })],
    frame(g, t, ms) {
      const since = t - (g.jolt ?? -99), gone = since >= 0 && since < 14, fly = gone ? since : 0, out = [], props = [];
      const d = ms[0].d, sway = Math.sin(t * 0.9);
      out.push({ x: 0, z: -0.5, heading: Math.PI + 0.25 * Math.sin(t * 0.4), pose: gone && since < 5
        ? { ...hey(d), hNod: -0.55 }
        : { ...stand(d), handR: side(1, 0.05, 0.28, -0.22), handL: side(-1, 0.12, -0.25 + 0.2 * pulse(cyc(t, 9), 2, 5, 0.5), -0.3), mouth: 0.4 * pulse(cyc(t, 9), 2, 5, 0.3) } });
      if (!gone || since < 9) BUNCH.forEach(([x, y, z], i) => {
        const up = fly * (1.6 + 0.5 * rand(g.seed, 'up' + i)) + 0.25 * fly * fly * 0.4, off = fly * (0.5 + 0.35 * rand(g.seed, 'off' + i));
        props.push({ type: 'balloon', x: 0.3 + x * (1 + 0.5 * fly) + 0.09 * sway + off * 0.8, y: y + up + 0.03 * Math.sin(t * 1.7 + i), z: -0.75 + z * (1 + 0.5 * fly) - off, roll: 0.08 * sway, color: i });
      });
      for (let i = 1; i < ms.length; i++) {
        const m = ms[i], kid = m.kind === 'child', a = -0.9 + 0.45 * m.slot, r = kid ? 1.25 : 1.95, x = Math.sin(a) * r, z = Math.cos(a) * r - 0.4, hop = kid ? Math.max(0, Math.sin(t * 5.5 + i)) : 0;
        const up = gone && since < 6, pose = { ...stand(m.d), hNod: up ? -0.6 : kid ? -0.35 : 0 };
        if (kid || up) { pose.handR = side(1, 0.12, 0.5, -0.15); pose.mouth = 0.6; if (up) pose.handL = side(-1, 0.12, 0.5, -0.15); }
        out.push({ x, z, heading: face(x, z, 0, -0.5), lift: 0.07 * hop, pose });
        if (kid && i < 3) props.push({ type: 'balloon', x: x + 0.12, y: 1.75 + 0.07 * hop + 0.04 * Math.sin(t * 2 + i), z: z - 0.05, color: i + 1 });
      }
      return { members: out, props };
    },
  });

  // One stall of the farmers market (promenade/ferry-stalls.js draws it at the same place): the table is at z -0.85 and its
  // open side at -z, the seller behind it.
  def('market-stand', {
    label: 'A farmers market stall: the seller and people who shop', radius: 3.1, stare: 'look', fixed: true,
    cast: () => [adult('vendor'), adult('shopper', { slot: 0 }), adult('shopper', { slot: 1 }), adult('shopper', { slot: 2 }), child('shopper', { slot: 3 })],
    frame(g, t, ms) {
      const out = [], props = [], u = cyc(t + 13 * rand(g.seed, 'c'), 12), give = pulse(u, 3, 6, 0.5);
      ms.forEach((m, i) => {
        const d = m.d;
        if (i === 0) return void out.push({ x: 0.25 * Math.sin(t * 0.3), z: 0.12, heading: 0, pose: { ...stand(d), cBend: 0.18 * give, handR: side(1, 0.02, -0.2 + 0.12 * give, -0.34 - 0.12 * give), handL: side(-1, 0.04 + 0.2 * pulse(u, 7, 10, 0.4), -0.25 + 0.5 * pulse(u, 7, 10, 0.4), -0.28), mouth: 0.5 * Math.abs(Math.sin(t * 5)) * pulse(u, 6.5, 11, 0.4) } });
        const s = m.slot, x = [-0.85, 0.1, 1.0, -1.75][s], z = [-1.75, -1.85, -1.8, -2.2][s], look = clamp(Math.sin(t * 0.35 + s * 2), -0.6, 0.6), pick = pulse(cyc(u + s * 3.3, 12), 2, 5, 0.6);
        out.push({ x, z, heading: Math.PI + 0.25 * look, pose: { ...stand(d), cBend: 0.24 * pick, hNod: 0.25, hTurn: 0.5 * look, handR: side(1, 0.02, -0.35 + 0.1 * pick, -0.1 - 0.34 * pick), handL: side(-1, 0.04, -0.42, -0.06) } });
        if (s < 2) props.push({ type: 'tote', attach: { m: i, joint: 'wrL', offset: [0, -0.2, 0] }, color: s + g.seed % 3 });
      });
      return { members: out, props };
    },
  });
}
