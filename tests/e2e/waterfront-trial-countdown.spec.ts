import { expect, test } from "@playwright/test";

// Real car and input handlers. Run fixed steps within one Playground frame so a
// slow GPU cannot turn the countdown into a test of how often a frame is drawn.
type Game = {
  __fogPlayground: {
    list(): { id: string; kind: string }[];
    start(id: string): boolean;
    state(): { phase: string; t: number };
    stop(): void;
  };
  __waterfront: {
    advance(n: number): void;
    info(): {
      mode: string;
      car: { x: number; z: number; speed: number };
      controls: { throttle: number; brake: number };
      race: { m3: { street: { firing: boolean; bursts: number } } };
    };
  };
};

test("a time trial holds the car at the line until GO, including on a second start", async ({ page }) => {
  test.setTimeout(600_000);
  await page.goto("/waterfront/?view=marina&weather=clear&quality=low&perf=1&mute=1&events=off&readyHold=0", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => (window as unknown as Game).__waterfront?.info().mode === "intro", null, { timeout: 420_000 });
  await page.evaluate(() => document.getElementById("drive")!.click());
  await page.waitForFunction(() => (window as unknown as Game).__waterfront.info().mode === "driver", null, { timeout: 90_000 });

  const checks = await page.evaluate(() => {
    const { __waterfront: game, __fogPlayground: pg } = window as unknown as Game;
    const id = pg.list().find(c => c.kind === "trial")!.id;
    function held() {
      const start = game.info().car;
      game.advance(150);
      const { car, controls, race } = game.info();
      return { moved: Math.hypot(car.x - start.x, car.z - start.z), speed: car.speed, throttle: controls.throttle,
        phase: pg.state().phase, time: pg.state().t, bursts: race.m3.street.bursts };
    }
    function cancel() {
      pg.stop();
      game.advance(18);
      const { car, controls } = game.info();
      return { speed: car.speed, throttle: controls.throttle };
    }
    // The standard controller's right trigger.
    pg.start(id);
    const buttons = Array.from({ length: 17 }, (_, i) => ({ pressed: i === 7, touched: i === 7, value: Number(i === 7) }));
    navigator.getGamepads = () => [{ connected: true, axes: [0, 0, 0, 0], buttons } as unknown as Gamepad];
    const pad = held(), padAfter = cancel();
    delete (navigator as { getGamepads?: unknown }).getGamepads;
    // The touch stick's gas axis, already held when the car goes to the line.
    const gas = document.getElementById("drive-stick") as HTMLInputElement;
    gas.value = "100"; gas.dispatchEvent(new Event("input"));
    pg.start(id);
    const touch = held(), touchAfter = cancel();
    gas.value = "0"; gas.dispatchEvent(new Event("input"));
    // Simultaneous acceleration, steering, drift and boost. Release the last
    // two driving restraints before GO without pressing the gas again.
    const key = (key: string, down = true) => window.dispatchEvent(new KeyboardEvent(down ? "keydown" : "keyup", { key, cancelable: true }));
    key("w"); key("d"); key(" "); key("Shift");
    pg.start(id);
    const keys = held();
    key("d", false); key(" ", false);
    const keyboard = held();
    return { pad, padAfter, touch, touchAfter, keys, keyboard };
  });
  for (const held of [checks.pad, checks.touch, checks.keys, checks.keyboard]) {
    expect(held).toEqual({ moved: 0, speed: 0, throttle: 0, phase: "count", time: 0, bursts: 0 });
  }
  for (const released of [checks.padAfter, checks.touchAfter]) {
    expect(released.throttle).toBeGreaterThan(0);
    expect(released.speed).toBeGreaterThan(0);
  }
  const started = await page.waitForFunction(() => {
    const { __fogPlayground: pg, __waterfront: game } = window as unknown as Game;
    if (pg.state().phase !== "run" || pg.state().t <= 0) return false;
    game.advance(12);
    const { car, controls, race } = game.info();
    return { speed: car.speed, throttle: controls.throttle, bursts: race.m3.street.bursts };
  }, null, { timeout: 120_000 });
  expect(await started.jsonValue()).toMatchObject({ bursts: 1 });
  expect(await started.evaluate(s => s && s.speed)).toBeGreaterThan(0);
  expect(await started.evaluate(s => s && s.throttle)).toBeGreaterThan(0);
});
