import { expect, test } from "@playwright/test";

// What the shots look like, drawn alone without the game and measured, by day and at night (waterfront/robot-uprising/effects.js,
// blast.js). The owner on the ray gun: "It just can't be a continuous beam", "track beams or something like" tracer rounds; on a
// robot that is hit: "the flames should be engulfing" it. The robots' own shots are flames (ten stills of ten shots).
type Still = { hot: number; edge: number[]; shape: number[]; wide: number; ragged: number; area: number };
type Round = { hot: number; blueEdge: number; long: number; high: number; front: number; back: number };
type Fire = { feet: number; head: number; over: number; wide: number; red: number; blue: number; moved: number };
type Lab = { stills: Record<string, Still[]>; streams: number[][]; rounds: Round[]; fires: Fire[]; flash: number[]; ground: number; hitAfter: number; draws: number };

test("the ray gun shoots separate blue tracers, a robot that is hit is wrapped in flames, and the robots shoot fire", async ({ page }) => {
  test.setTimeout(120_000);
  await page.route("**/flame-lab.html", (r) => r.fulfill({ contentType: "text/html", body: "<canvas id=c width=480 height=200></canvas>" }));
  await page.goto("/flame-lab.html");
  const lab = await page.evaluate(async (): Promise<Lab> => {
    const effectsUrl = "/waterfront/robot-uprising/effects.js", source = await (await fetch(effectsUrl)).text();
    const T = await import(/* @vite-ignore */ source.match(/["'](\/[^"']*\/three\.js[^"']*)["']/)![1]!);
    const { createEffects } = await import(/* @vite-ignore */ effectsUrl);
    const { GUNS } = await import(/* @vite-ignore */ effectsUrl.replace("effects.js", "guns.mjs")), rapid = GUNS.find((g: { id: string }) => g.id === "ray").shots[0];
    let seed = 5;
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    const W = 480, H = 200, canvas = document.getElementById("c") as HTMLCanvasElement;
    const renderer = new T.WebGLRenderer({ canvas, preserveDrawingBuffer: true });
    renderer.toneMapping = T.ACESFilmicToneMapping;
    const gl = renderer.getContext(), camera = new T.PerspectiveCamera(30, W / H, .1, 100);
    const read = (scene: unknown) => { renderer.render(scene, camera); const p = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, p); return p; };
    const stage = (night: boolean) => {
      const scene = new T.Scene(); scene.background = new T.Color(night ? 0x0a0d14 : 0x8d949c);
      const effects = createEffects(scene, random); effects.day = night ? 0 : 1; return { scene, effects };
    };
    const lum = (p: Uint8Array, i: number) => (p[i]! * .3 + p[i + 1]! * .59 + p[i + 2]! * .11) / 255;
    const out: Lab = { stills: {}, streams: [], rounds: [], fires: [], flash: [], ground: 0, hitAfter: 9, draws: 0 };
    for (const night of [false, true]) {
      const { scene, effects } = stage(night), list: Still[] = [];
      effects.frame(1 / 60); const bare = read(scene);
      for (let n = 0; n < 10; n++) {
        // (flying right through the middle of the picture, seen from the side)
        const bolt = { x: -3, y: 0, z: 0, vx: 26, vy: 0, vz: 0, t: 1 };
        for (let i = 0; i < 4; i++) { bolt.x += 26 / 60; effects.bolts([bolt], 0); effects.frame(1 / 60); }
        const x = bolt.x;
        camera.position.set(x - .6, .2, 3.4); camera.lookAt(x - .6, 0, 0);
        const p = read(scene); out.draws = Math.max(out.draws, renderer.info.render.calls);
        let hot = 0, area = 0; const edge: [number, number, number] = [0, 0, 0], tops: number[] = [], shape: number[] = []; let edges = 0;
        for (let c = 0; c < W; c++) {
          let top = -1, low = -1;
          for (let r = 0; r < H; r++) {
            const i = (r * W + c) * 4, on = Math.abs(p[i]! - bare[i]!) + Math.abs(p[i + 1]! - bare[i + 1]!) + Math.abs(p[i + 2]! - bare[i + 2]!) > 60;
            shape.push(on ? 1 : 0);
            if (on) { area++; if (low < 0) low = r; top = r; hot = Math.max(hot, Math.min(p[i]!, p[i + 1]!, p[i + 2]!) / 255); }
          }
          if (top - low > 6) { tops.push(top - low); for (const r of [low + 1, top - 1]) { const i = (r * W + c) * 4; edges++; edge[0] += p[i]!; edge[1] += p[i + 1]!; edge[2] += p[i + 2]!; } }
        }
        const mean = tops.reduce((a, b) => a + b, 0) / Math.max(1, tops.length);
        list.push({ hot, area, shape, edge: edge.map((v) => v / Math.max(1, edges)), wide: tops.length, ragged: Math.sqrt(tops.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, tops.length)) / Math.max(1, mean) });
        for (let i = 0; i < 150; i++) effects.frame(1 / 60); // (all of it gone)
      }
      out.stills[night ? "night" : "day"] = list;
    }
    for (const night of [false, true]) {
      const { scene, effects } = stage(night); effects.frame(1 / 60); const bare = read(scene);
      const lit = (p: Uint8Array, c: number, r: number, much = 60) => { const i = (r * W + c) * 4; return Math.abs(p[i]! - bare[i]!) + Math.abs(p[i + 1]! - bare[i + 1]!) + Math.abs(p[i + 2]! - bare[i + 2]!) > much; };
      const muzzle = new T.Vector3(-14, 0, 0), far = new T.Vector3(60, 0, 0);
      // --- the trigger held: the whole way of the shots, 74 m, from the side
      camera.position.set(23, 0, 62); camera.lookAt(23, 0, 0);
      for (let i = 0, due = 0; i < 60; i++) {
        if (i / 60 >= due) { effects.shot(muzzle, far, { look: rapid.look }); due += rapid.every; }
        effects.frame(1 / 60);
        if (i < 30) continue;
        const p = read(scene), on = Array.from({ length: W }, (_, c) => { for (let r = 0; r < H; r++) if (lit(p, c, r)) return 1; return 0; }), runs: number[] = [];
        for (let c = 0; c < W; c++) if (on[c]) { if (c && on[c - 1]) runs[runs.length - 1]!++; else runs.push(1); }
        out.streams.push(runs); out.draws = Math.max(out.draws, renderer.info.render.calls);
      }
      for (let i = 0; i < 150; i++) effects.frame(1 / 60);
      // --- one round from near
      effects.shot(muzzle, far, { look: rapid.look }); for (let i = 0; i < 2; i++) effects.frame(1 / 60);
      { const x = -14 + 74 * (1.5 / 60) / rapid.look.flight; camera.position.set(x - 1.5, 0, 8); camera.lookAt(x - 1.5, 0, 0); // (the picture is of the middle of the second frame)
        const p = read(scene), col = Array.from({ length: W }, (_, c) => { let n = 0; for (let r = 0; r < H; r++) if (lit(p, c, r, 120)) n++; return n; }), first = col.findIndex(Boolean), last = W - 1 - [...col].reverse().findIndex(Boolean), third = Math.floor((last - first + 1) / 3);
        const sum = (a: number, b: number) => col.slice(a, b).reduce((u, v) => u + v, 0) / Math.max(1, b - a);
        let hot = 0, blue = 0, edges = 0;
        for (let c = first; c <= last; c++) { let top = -1; for (let r = 0; r < H; r++) { const i = (r * W + c) * 4; hot = Math.max(hot, Math.min(p[i]!, p[i + 1]!, p[i + 2]!) / 255); if (lit(p, c, r, 120)) top = r; } if (top >= 0) { const i = (top * W + c) * 4; blue += p[i + 2]! - p[i]!; edges++; } }
        out.rounds.push({ hot, blueEdge: blue / Math.max(1, edges), long: last - first + 1, high: Math.max(...col), front: sum(last - third, last), back: sum(first, first + third) }); }
      for (let i = 0; i < 60; i++) effects.frame(1 / 60);
      // --- the flash at the muzzle: blue, and gone in a tenth of a second
      camera.position.set(-14, 0, 4); camera.lookAt(-14, 0, 0); effects.shot(muzzle, far, { look: rapid.look }); effects.frame(1 / 60);
      { const p = read(scene); let n = 0, b = 0; for (let c = 0; c < W; c++) for (let r = 0; r < H; r++) if (lit(p, c, r)) { const i = (r * W + c) * 4; n++; b += p[i + 2]! - p[i]!; } out.flash.push(n, b / Math.max(1, n)); }
      for (let i = 0; i < 150; i++) effects.frame(1 / 60);
      // --- a robot on fire, 1.8 m tall, its feet on 0
      const robot = { id: 3, x: 0, y: 0, z: 0, vx: 0, vz: 0, heading: 0, drop: 0, lost: 0, fire: 1 }, tall = 4, y = (r: number) => r / H * tall - .4; let before: number[] = [];
      camera.position.set(0, 1.6, tall / 2 / Math.tan(Math.PI / 12)); camera.lookAt(0, 1.6, 0);
      for (let n = 0; n < 5; n++) {
        for (let i = 0; i < 30; i++) { effects.burn(robot, 1 / 60, 8); effects.frame(1 / 60); }
        const p = read(scene), rows = new Array(H).fill(0), shape: number[] = []; let red = 0, blue = 0, all = 0;
        for (let r = 0; r < H; r++) for (let c = Math.floor(W * .3); c < W * .7; c++) { const i = (r * W + c) * 4, on = p[i]! - p[i + 2]! > 60; shape.push(on ? 1 : 0); if (on) { rows[r]++; all++; red += p[i]!; blue += p[i + 2]!; } }
        const share = (a: number, b: number) => { let n = 0, on = 0; for (let r = 0; r < H; r++) if (y(r) >= a && y(r) < b) { n++; if (rows[r] > 6) on++; } return on / n; };
        let both = 0, any = 0; before.forEach((v, k) => { both += v & shape[k]!; any += v | shape[k]!; });
        out.fires.push({ feet: share(.1, .7), head: share(1.2, 1.8), over: share(1.9, 2.3), wide: Math.max(...rows) / H * tall, red: red / all, blue: blue / all, moved: any ? 1 - both / any : 1 }); before = shape;
        out.draws = Math.max(out.draws, renderer.info.render.calls);
      }
    }
    // --- light on the road under it, at night; and what a hit shows
    {
      const { scene, effects } = stage(true); camera.position.set(9, 5, .01); camera.lookAt(9, 0, 0); effects.frame(1 / 60); const bare = read(scene);
      effects.shot(new T.Vector3(-4, 1.4, 0), new T.Vector3(40, 1.4, 0), { look: rapid.look, floor: 0 }); for (let i = 0; i < 2; i++) effects.frame(1 / 60);
      const p = read(scene); for (let i = 0; i < p.length; i += 4) if (lum(p, i) - lum(bare, i) > .015) out.ground++;
      for (let i = 0; i < 150; i++) effects.frame(1 / 60);
      camera.position.set(0, 1, 5); camera.lookAt(0, 1, 0); effects.land(0, 1, 0, 0, { x: 1, z: 0 });
      const hit = { id: 5, x: 0, y: 0, z: 0, vx: 0, vz: 0, heading: 0, drop: 0, lost: 0, fire: .6 };
      for (let i = 1; i <= 6 && out.hitAfter > 1; i++) { effects.burn(hit, 1 / 60, 8); effects.frame(1 / 60); const h = read(scene); let bright = 0; for (let k = 0; k < h.length; k += 4) if (lum(h, k) > .5) bright++; if (bright > 60) out.hitAfter = i / 60; }
    }
    return out;
  });
  for (const [what, stills] of Object.entries(lab.stills)) {
    expect(stills.length).toBe(10);
    for (const [n, s] of stills.entries()) {
      expect(s.area, `${what} ${n}: seen`).toBeGreaterThan(700);
      expect(s.hot, `${what} ${n}: the core is nearly white`).toBeGreaterThan(.8);
      const [r, g, b] = s.edge as [number, number, number];
      expect(g - r, `${what} ${n}: the edge has the flame's color (${s.edge.map(Math.round).join(" ")})`).toBeGreaterThan(20);
      expect((r * .3 + g * .59 + b * .11) / 255, `${what} ${n}: the edge is darker than the core`).toBeLessThan(.72);
      expect(s.ragged, `${what} ${n}: not a line, not a disc`).toBeGreaterThan(.2);
    }
    for (let i = 0; i < 10; i++) for (let j = 0; j < i; j++) {
      let both = 0, any = 0;
      stills[i]!.shape.forEach((v, k) => { const u = stills[j]!.shape[k]!; both += v & u; any += v | u; });
      expect(both / any, `${what}: still ${i} is not still ${j}`).toBeLessThan(.9);
    }
  }
  for (const seen of [lab.streams.slice(0, 30), lab.streams.slice(30)]) {
    for (const [n, runs] of seen.entries()) expect(Math.max(0, ...runs), `frame ${n}: a round, never a line from the gun to the robot`).toBeLessThan(480 * .4);
    // (six rounds in a second; between two of them the air is clear)
    const dark = seen.filter((runs) => !runs.length).length, starts = seen.filter((runs, i) => runs.length && !seen[i - 1]?.length).length;
    expect(starts, "each round by itself").toBeGreaterThanOrEqual(3); expect(dark, "clear air between the rounds").toBeGreaterThanOrEqual(9);
  }
  for (const [n, q] of lab.rounds.entries()) {
    expect(q.hot, `round ${n}: white hot`).toBeGreaterThan(.8);
    expect(q.blueEdge, `round ${n}: a blue edge`).toBeGreaterThan(30);
    expect(q.long / q.high, `round ${n}: a streak, not a ball`).toBeGreaterThan(5);
    expect(q.front, `round ${n}: thick in front, thin behind`).toBeGreaterThan(q.back * 1.25);
  }
  expect(lab.flash[0], "a flash at the muzzle").toBeGreaterThan(300); expect(lab.flash[1], "and it is blue").toBeGreaterThan(20);
  expect(lab.flash[2], "at night too").toBeGreaterThan(300); expect(lab.flash[3], "blue at night too").toBeGreaterThan(20);
  for (const [n, f] of lab.fires.entries()) {
    expect(Math.min(f.feet, f.head), `fire ${n}: from the feet to the head`).toBeGreaterThan(.5);
    expect(f.head, `fire ${n}: chest and head are in the flames`).toBeGreaterThan(.85);
    expect(f.wide, `fire ${n}: as wide as a body`).toBeGreaterThan(.4); expect(f.wide, `fire ${n}: not a bonfire`).toBeLessThan(1.8);
    expect(f.red - f.blue, `fire ${n}: orange`).toBeGreaterThan(90);
    if (n % 5) expect(f.moved, `fire ${n}: it moves`).toBeGreaterThan(.15);
  }
  expect(lab.ground, "light on the road").toBeGreaterThan(800);
  expect(lab.hitAfter, "light and sparks at the hit").toBeLessThanOrEqual(.1);
  expect(lab.draws, "draws in all").toBeLessThanOrEqual(9);
});
