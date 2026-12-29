// Small groups for the sidewalks of the city's main streets: a player and a few listeners, a line at a cart, friends who
// laugh over coffee, two dancers, a photo in front of a wall. The sidewalk is narrow: every group keeps to TOWN_ACT.half
// along the wall and TOWN_ACT.deep across, so the walkers pass between it and the curb. Same rules as activities.mjs,
// which adds them to its catalog. The group faces -z, the street; the wall is at +z.
import { rand } from './rig.mjs';
import { stand, dance, laugh, side, blendPose } from './moves.mjs';

/** Half the length along the wall, and half the depth across the sidewalk (m), arms and props included. */
export const TOWN_ACT = Object.freeze({ half: 2.7, deep: 1.05 });

/** `kit`: activities.mjs def, ACTIVITIES, adult, cyc, pulse, face. */
export function addTownActs({ def, ACTIVITIES, adult, cyc, pulse, face }) {
  const act = (key, label, cast, frame) => def(key, { label, radius: TOWN_ACT.half, stare: 'look', fixed: true, cast, frame });
  const many = (role, n) => Array.from({ length: n }, (_, i) => adult(role, { slot: i }));
  // Weight from foot to foot, and a look around, each at their own time.
  const idle = (m, t) => { const r = (k) => rand(m.seed, k), s = Math.sin(t * (0.45 + 0.3 * r('w')) + 6 * r('p')); return { ...stand(m.d), pLean: 0.03 * s, cLean: -0.025 * s, hTurn: 0.35 * Math.sin(t * (0.2 + 0.15 * r('h')) + 6 * r('q')) }; };
  const clap = (m, t) => { const c = Math.abs(Math.sin(t * 5.4 + 3 * rand(m.seed, 'c'))); return { ...idle(m, t), handL: side(-1, -0.06 + 0.08 * c, -0.12, -0.32), handR: side(1, -0.06 + 0.08 * c, -0.12, -0.32) }; };
  const film = (m, t) => ({ ...idle(m, t), hTurn: 0, handL: side(-1, -0.12, 0.28, -0.34), handR: side(1, -0.12, 0.3, -0.34) });
  const cup = (m, t) => { const sip = pulse(cyc(t + 11 * rand(m.seed, 'sip'), 11), 1, 3, 0.6); return { ...idle(m, t), handR: side(1, 0.02 - 0.06 * sip, -0.18 + 0.42 * sip, -0.32 + 0.06 * sip), hNod: -0.12 * sip }; };
  const phone = (i) => ({ type: 'phone', attach: { m: i, joint: 'wrR', offset: [-0.05, -0.015, 0] } });
  const inHand = (i) => ({ type: 'cup', attach: { m: i, joint: 'wrR', offset: [0, 0.03, -0.05] } });

  act('town-player', 'A singer with a guitar and four people who stop to listen', () => [adult('singer', { plays: true }), ...many('listener', 4)], (g, t, ms) => {
    // (the bandshell's singer, who faces +z there, turned to the street)
    const band = ACTIVITIES.band.frame(g, t, ms.slice(0, 1)), at = [-1.35, 0.35], props = [];
    const out = [{ ...band.members[0], x: at[0], z: at[1], heading: band.members[0].heading + Math.PI + 0.35 }];
    for (const p of band.props) if (p.type === 'guitar') props.push(p);
    props.push({ type: 'amp', x: -2.2, y: 0, z: 0.6, yaw: 0.3 }, { type: 'guitar-case', x: -1.2, y: 0, z: -0.65, yaw: 0.25 });
    ms.slice(1).forEach((m, k) => {
      const x = [0.35, 1.15, 1.35, 2.2][k], z = [-0.35, 0.5, -0.5, 0.1][k] + 0.2 * (rand(m.seed, 'z') - 0.5), kind = (k + g.seed) % 4;
      let pose = kind === 0 ? film(m, t) : kind === 1 ? clap(m, t) : kind === 2 ? dance(m.d, 'sway', t + k) : idle(m, t);
      const turn = pose.turn ?? 0;
      if (pose.turn !== undefined) { pose = { ...pose }; delete pose.turn; }
      if (kind === 0) props.push(phone(k + 1));
      out.push({ x, z, heading: face(x, z, ...at) + 0.4 * turn, pose });
    });
    return { members: out, props };
  });

  act('town-line', 'A cart with a short line', () => [adult('vendor'), ...many('customer', 4)], (g, t, ms) => {
    const u = cyc(t, 12), serve = pulse(u, 2, 6, 0.6), hand = pulse(u, 6.5, 8.5, 0.5), v = ms[0].d, props = [{ type: 'cart', x: -1.55, y: 0, z: 0, yaw: -Math.PI / 2, color: g.seed % 4 }];
    const out = [{ x: -2.35, z: 0, heading: Math.PI / 2, pose: { ...stand(v), cBend: 0.25 * serve, hNod: 0.25 * serve, handR: side(1, 0.02, -0.12 - 0.12 * serve + 0.12 * hand, -0.3 - 0.14 * hand), handL: side(-1, -0.02, -0.18, -0.3), mouth: 0.3 * hand } }];
    ms.slice(1).forEach((m, k) => {
      const x = -0.55 + k * 0.88 + 0.12 * rand(m.seed, 'x'), z = 0.35 * (rand(m.seed, 'z') - 0.5), reading = k === 2;
      const pose = k === 0 ? blendPose(idle(m, t), { ...stand(m.d), handR: side(1, 0.05, 0.05, -0.42), mouth: 0.3 }, hand, m.d)
        : reading ? { ...idle(m, t), hTurn: 0, hNod: 0.35, handR: side(1, -0.08, -0.02, -0.3) } : idle(m, t);
      if (reading) props.push(phone(k + 1));
      out.push({ x, z, heading: -Math.PI / 2 + (reading ? 0.5 : 0.12 * Math.sin(t * 0.3 + k)), pose });
    });
    return { members: out, props };
  });

  act('town-friends', 'Friends with coffee, one with a story that makes the others laugh', () => many('friend', 4), (g, t, ms) => {
    const per = 14, n = Math.floor(t / per), u = t - n * per, teller = n % 4, props = [];
    const out = ms.map((m, i) => {
      const a = 0.5 + (i / 4) * Math.PI * 2 + 0.3 * (rand(m.seed, 'a') - 0.5), x = Math.sin(a) * 1.0, z = Math.cos(a) * 0.72, big = pulse(u, 5, 7.6, 0.5), w = Math.sin(t * 2.3);
      let pose = i === teller ? { ...idle(m, t), handL: side(-1, 0.1 + 0.05 * w, -0.12 + 0.4 * big, -0.3), handR: side(1, 0.12 - 0.05 * w, -0.1 + 0.45 * big, -0.3), mouth: 0.25 + 0.3 * Math.abs(Math.sin(t * 5.3) * Math.sin(t * 1.9)) } : cup(m, t);
      if (i !== teller && u > 7.6 && u < 12) pose = laugh(m.d, t + i, pose, { k: pulse(u, 7.6 + 0.3 * rand(m.seed, 'l'), 12, 0.5) });
      if (i !== teller) props.push(inHand(i));
      return { x, z, heading: face(x, z, 0, 0) + 0.15 * Math.sin(t * 0.37 + i * 2), pose };
    });
    return { members: out, props };
  });

  act('town-dancers', 'Two dancers with a speaker, and three people who clap', () => [...many('dancer', 2), ...many('listener', 3)], (g, t, ms) => {
    const beat = t * 1.9, props = [{ type: 'speaker', x: -2.25, y: 0, z: 0.55, yaw: 0 }];
    const out = ms.map((m, i) => {
      if (i > 1) { const k = i - 2, x = 0.95 + k * 0.72, z = [0.45, -0.45, 0.3][k]; return { x, z, heading: face(x, z, -1.1, 0), pose: k === 1 ? clap(m, t) : k ? film(m, t) : clap(m, t + 0.7) }; }
      // (they take turns to lead: the other does the step of eight beats before)
      const step = Math.floor((beat - i * 8) / 16), pose = { ...dance(m.d, ['twist', 'armsUp', 'sway', 'shuffle'][((step % 4) + 4) % 4], beat * 0.7 + i * 0.25) }, turn = pose.turn ?? 0;
      delete pose.turn;
      return { x: -1.55 + i * 1.0, z: i ? 0.2 : -0.15, heading: (i ? -0.35 : 0.35) + turn, pose };
    });
    props.push(phone(4));
    return { members: out, props };
  });

  act('town-photo', 'Two friends pose at the wall and a third takes the picture', () => many('friend', 3), (g, t, ms) => {
    const per = 9, n = Math.floor(t / per), u = t - n * per, up = pulse(u, 1.5, 6.5, 0.6);
    const poses = [{ handR: side(1, 0.16, 0.5, -0.1) }, { handL: side(-1, 0.2, 0.1, -0.05), cLean: 0.12 }, { handR: side(1, -0.1, 0.05, -0.3), hTilt: 0.15 }, { handL: side(-1, 0.18, 0.52, -0.06), handR: side(1, 0.18, 0.52, -0.06) }];
    const out = ms.map((m, i) => {
      if (i === 2) return { x: 1.75, z: -0.25, heading: face(1.75, -0.25, -1.1, 0.45), pose: { ...film(m, t), cBend: 0.12 * up } };
      const x = -1.45 + i * 0.72, z = 0.45 + 0.1 * i;
      return { x, z, heading: face(x, z, 1.75, -0.25), pose: blendPose(idle(m, t), { ...stand(m.d), mouth: 0.6, ...poses[(n + i * 2 + g.seed) % 4] }, up, m.d) };
    });
    return { members: out, props: [phone(2)] };
  });
}
