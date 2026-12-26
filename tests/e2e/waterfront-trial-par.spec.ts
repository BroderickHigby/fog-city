import { expect, test } from "@playwright/test";

// Real Playground, street graph, result card and browser storage. The existing scene supplies car positions.
type TrialWindow = {
  __stand: { car: { x: number; z: number; heading: number } };
  __fogPlayground: {
    start(id: string): boolean;
    phase(): string;
    list(): { id: string; par: number; course: { start: number; length: number } }[];
    route(id: string, s: number): { x: number; z: number; heading: number };
    state(): { t: number };
  };
};

for (const fps of [30, 60]) test(`Ferry to Pier 39 at par shows and stores gold at ${fps} fps`, async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => {
    if (message.type() === "error" && message.text().startsWith("playground")) errors.push(message.text());
  });
  await page.route("**/waterfront/main.js*", route => route.fulfill({ contentType: "text/javascript", body: "" }));
  await page.goto("/waterfront/");
  const id = "tt-ferry-pier39";
  const elapsed = await page.evaluate(async ({ fps, id }) => {
    const scene = await import(new URL("/tests/e2e/waterfront-playground.scene.js", location.href).href);
    const original = window.requestAnimationFrame;
    const frames = new Map<number, FrameRequestCallback>();
    const cancel = window.cancelAnimationFrame;
    let key = 0;
    window.requestAnimationFrame = fn => { frames.set(++key, fn); return key; };
    window.cancelAnimationFrame = token => { if (!frames.delete(token)) cancel.call(window, token); };
    const draw = (ms: number) => {
      const pending = [...frames.values()];
      frames.clear();
      for (const fn of pending) fn(ms);
    };
    try {
      await scene.openPlayground();
      const { __fogPlayground: pg, __stand: { car } } = window as unknown as TrialWindow;
      const trial = pg.list().find(c => c.id === id);
      if (trial?.par !== 107 || !pg.start(id)) throw Error("Expected the 107-second Ferry trial");
      let now = Math.ceil(performance.now());
      for (let i = 0; i < 100 && pg.phase() === "count"; i++) draw(now += 100);
      if (pg.phase() !== "run") throw Error("The trial never reached GO");
      const count = trial.par * fps;
      for (let i = 1; i <= count; i++) {
        const point = pg.route(id, trial.course.start + (trial.course.length + 0.01) * i / count);
        car.x = point.x; car.z = point.z; car.heading = point.heading;
        draw(now + i * 1000 / fps);
      }
      if (pg.phase() !== "result") throw Error("Trial did not finish");
      return pg.state().t;
    } finally {
      window.requestAnimationFrame = original;
      window.cancelAnimationFrame = cancel;
    }
  }, { fps, id });
  expect(elapsed).toBeCloseTo(107, 8);
  const card = page.locator(".pg-result");
  await expect(card.locator(".medal")).toHaveText("gold");
  await expect(card.locator(".score")).toHaveText("1,000");
  await expect(card.locator(".detail")).toHaveText("1:47.0 · par 1:47");
  await page.reload();
  const saved = await page.evaluate(id => JSON.parse(localStorage.getItem("fog-city-playground.v1") ?? "{}").bests?.[id], id);
  expect(saved).toMatchObject({ medal: "gold", score: 1000, detail: "1:47.0 · par 1:47", tries: 1 });
  expect(errors).toEqual([]);
});
