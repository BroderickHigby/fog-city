import { expect, test } from "@playwright/test";

// The owner: "Make it look like actual flames." The shots of the ray gun and of the robots drawn alone, without the game, and
// measured: ten stills of ten shots, by day and at night. (waterfront/robot-uprising/effects.js, blast.js)
type Still = { hot: number; edge: number[]; shape: number[]; wide: number; ragged: number; area: number };
type Lab = { stills: Record<string, Still[]>; smoke: number; ground: number; hitAfter: number; draws: number };

test("a shot looks like a flame: white core, ragged dark edges, no two alike, and smoke behind it", async ({ page }) => {
  test.setTimeout(120_000);
  await page.route("**/flame-lab.html", (r) => r.fulfill({ contentType: "text/html", body: "<canvas id=c width=480 height=200></canvas>" }));
  await page.goto("/flame-lab.html");
  const lab = await page.evaluate(async (): Promise<Lab> => {
    const effectsUrl = "/waterfront/robot-uprising/effects.js", source = await (await fetch(effectsUrl)).text();
    const T = await import(/* @vite-ignore */ source.match(/["'](\/[^"']*\/three\.js[^"']*)["']/)![1]!);
    const { createEffects } = await import(/* @vite-ignore */ effectsUrl);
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
    const out: Lab = { stills: {}, smoke: 0, ground: 0, hitAfter: 9, draws: 0 };
    for (const night of [false, true]) for (const who of ["his", "theirs"]) {
      const { scene, effects } = stage(night), list: Still[] = [];
      effects.frame(1 / 60); const bare = read(scene);
      for (let n = 0; n < 10; n++) {
        // (flying right through the middle of the picture, seen from the side)
        if (who === "his") effects.shot(new T.Vector3(-9, 0, 0), new T.Vector3(40, 0, 0), { ray: true });
        const bolt = { x: -3, y: 0, z: 0, vx: 26, vy: 0, vz: 0, t: 1 };
        for (let i = 0; i < 4; i++) { if (who === "theirs") { bolt.x += 26 / 60; effects.bolts([bolt], 0); } effects.frame(1 / 60); }
        const x = who === "his" ? effects.info().heads?.[0] ?? 1 : bolt.x;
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
      out.stills[(night ? "night " : "day ") + who] = list;
    }
    // --- smoke where it flew, a tenth of a second after it has gone by
    {
      const { scene, effects } = stage(false); camera.position.set(3, .2, 4); camera.lookAt(3, 0, 0); effects.frame(1 / 60); const bare = read(scene);
      for (let n = 0; n < 5; n++) { effects.shot(new T.Vector3(0, 0, 0), new T.Vector3(40, 0, 0), { ray: true }); for (let i = 0; i < 6; i++) effects.frame(1 / 60); }
      for (let i = 0; i < 12; i++) effects.frame(1 / 60);
      const p = read(scene); for (let i = 0; i < p.length; i += 4) if (Math.abs(lum(p, i) - lum(bare, i)) > .02) out.smoke++;
    }
    // --- light on the road under it, at night; and what a hit shows
    {
      const { scene, effects } = stage(true); camera.position.set(1, 5, .01); camera.lookAt(1, 0, 0); effects.frame(1 / 60); const bare = read(scene);
      effects.shot(new T.Vector3(-4, 1.4, 0), new T.Vector3(40, 1.4, 0), { ray: true, floor: 0 }); for (let i = 0; i < 2; i++) effects.frame(1 / 60);
      const p = read(scene); for (let i = 0; i < p.length; i += 4) if (lum(p, i) - lum(bare, i) > .015) out.ground++;
      for (let i = 0; i < 150; i++) effects.frame(1 / 60);
      camera.position.set(0, 1, 5); camera.lookAt(0, 1, 0); effects.splash(0, 1, 0, 0);
      for (let i = 1; i <= 6 && out.hitAfter > 1; i++) { effects.frame(1 / 60); const h = read(scene); let bright = 0; for (let k = 0; k < h.length; k += 4) if (lum(h, k) > .5) bright++; if (bright > 60) out.hitAfter = i / 60; }
    }
    return out;
  });
  for (const [what, stills] of Object.entries(lab.stills)) {
    expect(stills.length).toBe(10);
    for (const [n, s] of stills.entries()) {
      expect(s.area, `${what} ${n}: seen`).toBeGreaterThan(700);
      expect(s.hot, `${what} ${n}: the core is nearly white`).toBeGreaterThan(.8);
      const [r, g, b] = s.edge as [number, number, number], strong = what.endsWith("his") ? r : g, weak = what.endsWith("his") ? b : r;
      expect(strong - weak, `${what} ${n}: the edge has the flame's color (${s.edge.map(Math.round).join(" ")})`).toBeGreaterThan(20);
      expect((r * .3 + g * .59 + b * .11) / 255, `${what} ${n}: the edge is darker than the core`).toBeLessThan(.72);
      expect(s.ragged, `${what} ${n}: not a line, not a disc`).toBeGreaterThan(.2);
    }
    for (let i = 0; i < 10; i++) for (let j = 0; j < i; j++) {
      let both = 0, any = 0;
      stills[i]!.shape.forEach((v, k) => { const u = stills[j]!.shape[k]!; both += v & u; any += v | u; });
      expect(both / any, `${what}: still ${i} is not still ${j}`).toBeLessThan(.9);
    }
  }
  expect(lab.smoke, "smoke behind it").toBeGreaterThan(300);
  expect(lab.ground, "light on the road").toBeGreaterThan(2000);
  expect(lab.hitAfter, "fire and sparks at the hit").toBeLessThanOrEqual(.1);
  expect(lab.draws, "draws in all").toBeLessThanOrEqual(6);
});
