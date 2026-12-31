import { expect, test, type Page } from "@playwright/test";
import { fullDriveScreen, misplaced, PHONE_CONTROLS, PHONE_SCREENS, phoneHolder } from "./phone-screens.ts";

// The Playground's own screens (waterfront/playground): the line that offers a challenge at its marker, the run box with its
// Stop button, the result card and the city map, on a computer and on a phone. (Owner, 2026-12-24: "Way too much text and
// stuff going on on this screen. Remove whatever we don't need. Esp for a mobile game". Issues 489 and 491.) The page, its
// styles, the city's streets and the Playground are the real ones; the 3D game is a stand-in (waterfront-playground.scene.js).
type Challenge = { id: string; kind: string; name: string; start: { x: number; z: number } };
type W = {
  __fogPlayground: {
    list(): Challenge[]; phase(): string; holdsTrialStart(): boolean; stop(): void; openMap(): void; closeMap(): void; state(): { t: number; last: { failed?: string } | null };
    setWaypoint(at: { id: string } | { x: number; z: number }): unknown; clearWaypoint(): void; start(id: string): unknown;
    waypoint(): { id: string | null; x: number; z: number; name: string } | null; goal(): { label: string; metres: number; side: number } | null; hopping(): boolean; currentId(): string | null;
    padCard(press: { a?: boolean; b?: boolean; x?: boolean }): boolean;
    map(): { open: boolean; size: [number, number]; project(x: number, z: number): { x: number; y: number }; look(x: number, z: number, k?: number): void };
  };
  __stand: {
    stand(x: number, z: number): boolean; first: string; heldThen: string[]; car: { x: number; z: number; speed: number; personBumps: number };
    game: { mode: string; fare: { phase: "pickup" | "drop"; tripId: number } | null; walking: { x: number; z: number } | null; racing: boolean; autopilot: { x: number; z: number } | null };
  };
};

const SHAPES = {
  "a computer": { viewport: { width: 1280, height: 720 } },
  "a phone held sideways": { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true },
  "a phone held upright": { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
};

async function openGame(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  // (a frame of the playground that throws is caught in the page, which says so in the console)
  page.on("console", (message) => { if (message.type() === "error" && message.text().startsWith("playground")) errors.push(message.text()); });
  await page.route("**/waterfront/main.js*", (route) => route.fulfill({ contentType: "text/javascript", body: "" }));
  await page.goto("/waterfront/");
  await page.evaluate(async () => { await (await import(new URL("/tests/e2e/waterfront-playground.scene.js", location.href).href)).openPlayground(); });
  return errors;
}

/** What a player can read in `sel` now, and its box; null when it does not show. */
const seen = (page: Page, sel: string) => page.evaluate((sel) => {
  const root = document.querySelector<HTMLElement>(sel);
  if (!root?.checkVisibility()) return null;
  const words: string[] = [], walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const text = walk.currentNode.textContent!.trim(), parent = walk.currentNode.parentElement!;
    if (text && parent.checkVisibility({ contentVisibilityAuto: true })) words.push(...text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)));
  }
  const r = root.getBoundingClientRect();
  return { words: words.length, text: words.join(" "), left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
}, sel);
const middle = (r: { left: number; top: number; width: number; height: number }) => [r.left + r.width / 2, r.top + r.height / 2] as const;
const phase = (page: Page, want: string) => page.waitForFunction((want) => (window as unknown as W).__fogPlayground.phase() === want, want, { timeout: 60_000 });
/** Put the car `dx` metres from the first time trial's marker, at `speed` (m/s), and give the phase a few frames later. */
const drive = (page: Page, dx: number, speed = 0) => page.evaluate(async ({ dx, speed }) => {
  const { __fogPlayground: pg, __stand: { first, car, stand } } = window as unknown as W, c = pg.list().find((c) => c.id === first)!;
  stand(c.start.x + dx, c.start.z); car.speed = speed;
  for (let i = 0; i < 4; i++) await new Promise((done) => requestAnimationFrame(done));
  return pg.phase();
}, { dx, speed });

test("the trial hold follows GO, Retry and Stop and leaves other challenges alone", async ({ page }) => {
  const errors = await openGame(page);
  const held = () => page.evaluate(() => (window as unknown as W).__fogPlayground.holdsTrialStart());
  expect(await page.evaluate(() => {
    const { __fogPlayground: pg, __stand } = window as unknown as W;
    pg.start(__stand.first);
    // (the 3 is on screen as soon as the phase says "count", not a frame later: a check read in between found nothing)
    return [pg.holdsTrialStart(), document.querySelector<HTMLElement>("#pg-count")!.checkVisibility()];
  })).toEqual([true, true]);
  await phase(page, "run");
  expect(await held()).toBe(false);
  // GO changes the phase. The first timed sample records the initial bump count.
  await page.waitForFunction(() => (window as unknown as W).__fogPlayground.state().t > 0);
  await page.evaluate(() => { (window as unknown as W).__stand.car.personBumps++; });
  await phase(page, "result");
  expect(await page.evaluate(() => {
    document.querySelector<HTMLButtonElement>(".pg-result .go")!.click();
    return (window as unknown as W).__fogPlayground.holdsTrialStart();
  })).toBe(true);
  expect(await page.evaluate(() => {
    const { __fogPlayground: pg, __stand } = window as unknown as W;
    pg.stop();
    const stopped = pg.holdsTrialStart();
    pg.start(pg.list().find(c => c.kind === "trap")!.id);
    return [stopped, pg.phase(), pg.holdsTrialStart(), __stand.game.racing];
  })).toEqual([false, "count", false, false]);
  expect(await page.evaluate(() => {
    const { __fogPlayground: pg, __stand } = window as unknown as W;
    pg.stop();
    pg.start(__stand.first);
    const held = pg.holdsTrialStart();
    __stand.game.racing = true;
    return [held, pg.holdsTrialStart()];
  })).toEqual([true, false]);
  await phase(page, "free");
  expect(errors).toEqual([]);
});

// Issue 904: at two starts of the menu the car stands beside a challenge. Its line had the controller's X from the first moment, and X calls the first rider.
test("a drive that begins at a marker is not about it: X is for a rider until the player comes back, or picks the challenge on the map", async ({ page }) => {
  const errors = await openGame(page);
  /** X on the controller: true when a challenge took it. */
  const x = () => page.evaluate(() => (window as unknown as W).__fogPlayground.padCard({ x: true }));
  /** The start menu, and a new drive `dx` metres from the first time trial's marker. */
  const begin = (dx: number) => page.evaluate(async (dx) => {
    const { __fogPlayground: pg, __stand: { first, game, stand } } = window as unknown as W, c = pg.list().find((c) => c.id === first)!;
    for (const mode of ["intro", "driver"]) {
      game.mode = mode; stand(c.start.x + dx, c.start.z);
      for (let i = 0; i < 4; i++) await new Promise((done) => requestAnimationFrame(done));
    }
    return pg.phase();
  }, dx);
  expect(await begin(3)).toBe("free");
  expect(await seen(page, "#pg-offer")).toBeNull();
  expect(await x(), "no challenge takes X").toBe(false);
  expect([await drive(page, 20), await drive(page, 3)], "a few yards on and back: its marker is not left yet").toEqual(["free", "free"]);
  expect([await drive(page, 26), await drive(page, 3)], "82 feet away, and back").toEqual(["free", "intro"]);
  expect(await x()).toBe(true);
  await phase(page, "count");
  await page.evaluate(() => (window as unknown as W).__fogPlayground.stop());
  // picked on the map from the place where the drive began: it offers itself there
  expect(await begin(3)).toBe("free");
  await page.evaluate(() => { const { __fogPlayground: pg, __stand } = window as unknown as W; pg.setWaypoint({ id: __stand.first }); });
  await phase(page, "intro");
  // a mission is called out there, and its line takes the place of the marker's: a press that comes before anybody can have read it begins the challenge
  const called = (unread: boolean) => page.evaluate((unread) => Object.assign(window, { __fogLoops: { onScreen: () => false }, __fogMissions: { unread: () => unread } }), unread);
  await called(false);
  expect(await x(), "the mission's line has stood for a while: X is not the marker's").toBe(false);
  await called(true);
  expect(await x()).toBe(true);
  await phase(page, "count");
  expect(errors).toEqual([]);
});

for (const [shape, use] of Object.entries(SHAPES)) {
  test.describe(shape, () => {
    test.use(use);
    const phone = "hasTouch" in use, { width, height } = use.viewport;

    test("a challenge is one line at the edge, gone when the car drives past", async ({ page }) => {
      const errors = await openGame(page), key = phone ? "" : " Y";
      expect(await drive(page, 3, 16), "at 36 mph").toBe("free");
      expect(await drive(page, 8, 8), "slowly").toBe("intro");
      const rolls = (await seen(page, "#pg-offer"))!;
      expect(rolls.text).toBe("Time trial Play" + key);
      expect(await drive(page, 14, 16), "driving on").toBe("intro");
      expect(await drive(page, 30, 16)).toBe("free");
      expect(await seen(page, "#pg-offer")).toBeNull();
      // (a car that stands has a driver who reads one line more; a phone held sideways has no room for it)
      expect(await drive(page, 3)).toBe("intro");
      const line = (await seen(page, "#pg-offer"))!, more = shape === "a phone held sideways" ? "" : " Par [\\d:]+ [\\d.]+ mi";
      expect(line.text).toMatch(new RegExp(`^Time trial${more} Play${key}$`));
      expect(line.left >= 0 && line.top >= 0 && line.right <= width && line.bottom <= height).toBe(true);
      if (phone) expect(line.height).toBeGreaterThanOrEqual(44);
      // (the player's car is under the middle of the screen: nothing stands on it, and there is no card)
      expect(line.right < width * 0.36 || line.bottom < height * 0.45, JSON.stringify(line)).toBe(true);
      expect(await seen(page, ".pg-card")).toBeNull();
      expect(errors).toEqual([]);
    });

    test("one press starts a challenge and one ends it, with no card; only a run to its end has one, and that goes by itself", async ({ page }) => {
      const errors = await openGame(page);
      expect(await drive(page, 3)).toBe("intro");
      await page.mouse.click(...middle((await seen(page, "#pg-offer"))!));
      await phase(page, "count");
      expect((await seen(page, "#pg-count"))!.text).toMatch(/^[123] Race to the finish!$/);
      await phase(page, "run");
      await expect(page.locator("#pg-run")).toBeVisible();

      // The box is written every frame: its button must stay the same one from the start of a press to its end.
      const box = (await seen(page, "#pg-run"))!, stop = (await seen(page, "#pg-run .quit"))!, arrow = (await seen(page, "#pg-arrow .lab"))!;
      expect(box.words, box.text).toBeLessThan(16);
      // (the screen of a fare: what the run needs, and the cash, which is always at the top)
      expect(await seen(page, ".shift-meter"), "the cash").not.toBeNull();
      for (const id of ["#place", "#act-prompt"]) expect(await seen(page, id), id).toBeNull();
      if (phone) {
        expect(Math.min(stop.width, stop.height)).toBeGreaterThanOrEqual(44);
        expect(await seen(page, "#navcard")).toBeNull();
        expect(arrow.left >= box.right || arrow.top >= box.bottom, "the arrow's label is clear of the box").toBe(true);
      }
      await page.mouse.click(...middle(stop), { delay: 120 });
      await phase(page, "free");
      await expect(page.locator(".shift-meter")).toBeVisible(); // (back with the next frame)
      // (the car stands at its marker still, and that offers nothing now)
      const frames = () => page.evaluate(async () => { for (let i = 0; i < 4; i++) await new Promise((done) => requestAnimationFrame(done)); return (window as unknown as W).__fogPlayground.phase(); });
      expect(await frames()).toBe("free");
      for (const id of ["#pg-run", ".pg-card", "#pg-offer"]) expect(await seen(page, id), id).toBeNull();
      // The other ways out: the key X, the controller's X held down, and driving away.
      const start = async () => { await page.evaluate(() => { const w = window as unknown as W; w.__fogPlayground.start(w.__stand.first); }); await phase(page, "run"); expect(await frames()).toBe("run"); };
      await start(); await page.keyboard.press("x"); await phase(page, "free");
      // (one short press on the controller is a habit, it takes a rider: it says what to do, and the run goes on)
      const pad = (ms: number) => page.evaluate(async (ms) => {
        const buttons = Array.from({ length: 17 }, (_, i) => ({ pressed: i === 2, touched: i === 2, value: Number(i === 2) }));
        navigator.getGamepads = () => [{ connected: true, axes: [0, 0, 0, 0], buttons } as unknown as Gamepad];
        const taken = (window as unknown as W).__fogPlayground.padCard({ x: true });
        await new Promise((done) => setTimeout(done, ms));
        buttons[2] = { pressed: false, touched: false, value: 0 };
        return taken;
      }, ms);
      await start(); expect(await pad(150)).toBe(true); expect(await frames()).toBe("run");
      const hold = (await seen(page, "#hold-stop"))!;
      expect(hold.text).toBe("Hold X to stop");
      expect(hold.left >= 0 && hold.right <= width && hold.bottom <= height).toBe(true);
      expect(await pad(1_500)).toBe(true); await phase(page, "free");
      expect(await seen(page, "#hold-stop")).toBeNull();
      await page.evaluate(() => { delete (navigator as { getGamepads?: unknown }).getGamepads; });
      await start(); await page.evaluate(() => { (window as unknown as W).__stand.car.x += 300; });
      expect(await frames(), "a detour").toBe("run");
      await page.evaluate(() => { (window as unknown as W).__stand.car.x += 300; });
      expect(await frames(), "far away").toBe("free");
      expect(await seen(page, ".pg-card")).toBeNull();

      await start(); await page.evaluate(() => { (window as unknown as W).__stand.car.personBumps++; });
      await phase(page, "result");
      const end = (await seen(page, ".pg-card"))!;
      expect(end.text).toBe((await page.evaluate(() => { const w = window as unknown as W; return w.__fogPlayground.list().find((c) => c.id === w.__stand.first)!.name; })) + " People first You touched someone. " + (phone ? "Retry Drive on" : "Retry Y Drive on X"));
      expect(end.left >= 0 && end.top >= 0 && end.right <= width && end.bottom <= height).toBe(true);
      if (!phone) expect(end.left, "beside the car").toBeGreaterThan(width * 0.55);
      await page.waitForTimeout(5_500);
      expect(await frames(), "it waits for a car that stands").toBe("result");
      await page.evaluate(() => { (window as unknown as W).__stand.car.x += 20; });
      expect(await frames(), "the car drives on").toBe("free");
      expect(await seen(page, ".pg-card")).toBeNull();
      expect(errors).toEqual([]);
    });

    test("the city map: few words, and the place picked shows its buttons at once", async ({ page }) => {
      const errors = await openGame(page);
      // (the small map is the button, and says so: with its key, or on a phone with the sign of a map alone)
      expect((await seen(page, "#pg-open"))!.text).toBe(phone ? "" : "M Map");
      await page.mouse.click(...middle((await seen(page, "#map"))!));
      await page.waitForFunction(() => (window as unknown as W).__fogPlayground.map().size[0] > 0);
      const open = (await seen(page, "#pg-map"))!;
      expect(open.words, open.text).toBeLessThan(60);
      expect([open.left, open.top, open.width, open.height]).toEqual([0, 0, width, height]);
      // (everything is on it, in a folded list)
      const { ids, listed } = await page.evaluate(() => ({ ids: (window as unknown as W).__fogPlayground.list().map((c) => c.id), listed: [...document.querySelectorAll<HTMLElement>("#pg-map .item[data-id]")].map((e) => e.dataset.id) }));
      expect(ids.length).toBeGreaterThan(100);
      expect(ids.filter((id) => !listed.includes(id))).toEqual([]);

      /** The picked place's card: its name, and its buttons all in sight and big enough. */
      const picked = async (name: string) => {
        await expect(page.locator("#pg-map .sel .name")).toHaveText(name);
        const buttons = await page.evaluate(() => {
          const side = document.querySelector("#pg-map .side")!.getBoundingClientRect();
          return [...document.querySelectorAll<HTMLElement>("#pg-map .sel button")].map((b) => {
            const r = b.getBoundingClientRect(), top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            return { text: b.textContent, width: r.width, height: r.height, top: r.top, inSight: r.top >= side.top && r.bottom <= Math.min(side.bottom, innerHeight) && r.right <= innerWidth && b.contains(top) };
          });
        });
        // (one big button that begins, and two equal smaller ones side by side below it)
        expect(buttons.map((b) => b.text)).toEqual(["Start now", "Jump there", "Drive there", "×"]);
        const [start, jump, drive] = buttons as [(typeof buttons)[0], (typeof buttons)[0], (typeof buttons)[0]];
        expect(start.height).toBeGreaterThan(jump.height);
        expect(start.width).toBeGreaterThan(jump.width + drive.width);
        expect([drive.width, drive.height, drive.top]).toEqual([jump.width, jump.height, jump.top]);
        for (const b of buttons) { expect(b.inSight, b.text + " is in sight").toBe(true); if (phone) expect(b.height, b.text!).toBeGreaterThanOrEqual(44); }
      };
      // a pin on the map
      const pin = await page.evaluate(async () => {
        const w = window as unknown as W, pg = w.__fogPlayground, c = pg.list().find((c) => c.id === w.__stand.first)!;
        pg.map().look(c.start.x, c.start.z, 0.7);
        // (the map knows where its pins are once it has drawn them there)
        for (let i = 0; i < 2; i++) await new Promise((done) => requestAnimationFrame(done));
        return { name: c.name, ...pg.map().project(c.start.x, c.start.z) };
      });
      if (phone) await page.touchscreen.tap(pin.x, pin.y); else await page.mouse.click(pin.x, pin.y);
      await picked(pin.name);
      // a place in the folded list, far down in it
      await page.locator("#pg-map summary", { hasText: "All places" }).click();
      const row = page.locator("#pg-map .item[data-id]").last(), name = (await row.locator("span").first().textContent())!;
      await row.click();
      await picked(name);
      const go = (await seen(page, "#pg-map .sel button.go"))!;
      await page.mouse.click(...middle(go), { delay: 60 });
      await phase(page, "count");
      expect(await seen(page, "#pg-map")).toBeNull();
      expect(errors).toEqual([]);
    });

    // (Owner, 2026-12-24: "if I press jump there, it should just allow me to jump to that place", "none of Drive Me There and
    // Start Now don't really work": a booked pickup stopped all three buttons.)
    test("a place's buttons work whatever holds the player", async ({ page }) => {
      const errors = await openGame(page);
      const goal = await page.evaluate(() => { const w = window as unknown as W, c = w.__fogPlayground.list().find((c) => c.id === w.__stand.first)!; return { id: c.id, ...c.start }; });
      const holds = {
        "a booked pickup": () => { (window as unknown as W).__stand.game.fare = { phase: "pickup", tripId: 1 }; },
        "a rider on board": () => { (window as unknown as W).__stand.game.fare = { phase: "drop", tripId: 2 }; },
        "a race": () => { (window as unknown as W).__stand.game.racing = true; },
        "a walk": () => { const { game, car } = (window as unknown as W).__stand; game.walking = { x: car.x + 3, z: car.z }; },
        "a challenge": () => { const { __fogPlayground: pg } = window as unknown as W; pg.start(pg.list().find((c) => c.kind === "photo")!.id); },
      };
      const now = () => page.evaluate(({ x, z }) => {
        const { __fogPlayground: pg, __stand: { car, game } } = window as unknown as W;
        return { off: Math.round(Math.hypot(car.x - x, car.z - z)), map: pg.map().open, fare: game.fare, racing: game.racing, phase: pg.phase(), id: pg.currentId(), drives: game.autopilot && [game.autopilot.x, game.autopilot.z] };
      }, goal);
      const press = async (button: string) => {
        await page.evaluate(() => (window as unknown as W).__fogPlayground.openMap());
        await page.waitForFunction(() => (window as unknown as W).__fogPlayground.map().size[0] > 0);
        await page.evaluate((id) => document.querySelector<HTMLElement>(`#pg-map .item[data-id="${id}"]`)!.click(), goal.id);
        await page.mouse.click(...middle((await seen(page, `#pg-map .sel button.${button}`))!), { delay: 60 });
        // (a sign at once: the loading picture with the name of the place, or the car that drives)
        expect(await page.evaluate(() => { const w = window as unknown as W; return w.__fogPlayground.hopping() || Boolean(w.__stand.game.autopilot); }), button).toBe(true);
        await page.waitForFunction(() => !(window as unknown as W).__fogPlayground.hopping());
      };
      for (const [hold, start] of Object.entries(holds)) for (const button of ["go", "jump", "drive"]) {
        await page.evaluate(({ x, z }) => { const { stand, game } = (window as unknown as W).__stand; stand(x + 900, z + 400); game.walking = game.autopilot = null; }, goal);
        await phase(page, "free");
        await page.evaluate(start);
        await press(button);
        const what = `${button} from ${hold}`, end = await now();
        expect([end.map, end.fare, end.racing], what).toEqual([false, null, false]);
        if (button === "drive") expect(end.drives, what).toEqual([goal.x, goal.z]);
        else expect(end.off, what).toBeLessThan(2);
        // (it was over before the car was moved: a race, a challenge or a fare can't be won by a jump)
        expect(await page.evaluate(() => (window as unknown as W).__stand.heldThen), what).toEqual([]);
        if (button === "go") { expect([end.phase, end.id], what).toEqual(["count", goal.id]); await page.keyboard.press("x"); }
      }
      expect(errors).toEqual([]);
    });

    // (Owner: "once I've added a point on the map, you should have like the purple line ... the objective should update".)
    test("a point set on the map is the goal at once, and the booked pickup goes away", async ({ page }) => {
      const errors = await openGame(page);
      await page.evaluate(() => { (window as unknown as W).__stand.game.fare = { phase: "pickup", tripId: 1 }; });
      // M and L open it and close it again
      for (const key of ["m", "l"]) for (const open of [true, false]) {
        await page.keyboard.press(key);
        expect(await page.evaluate(() => (window as unknown as W).__fogPlayground.map().open)).toBe(open);
      }
      await page.mouse.click(...middle((await seen(page, "#map"))!));
      await page.waitForFunction(() => (window as unknown as W).__fogPlayground.map().size[0] > 0);
      const at = await page.evaluate(async () => {
        const { __fogPlayground: pg, __stand: { car } } = window as unknown as W;
        pg.map().look(car.x, car.z + 300, 0.4);
        for (let i = 0; i < 2; i++) await new Promise((done) => requestAnimationFrame(done));
        return pg.map().project(car.x + 40, car.z + 420);
      });
      if (phone) await page.touchscreen.tap(at.x, at.y); else await page.mouse.click(at.x, at.y);
      const card = (await seen(page, "#pg-map .sel .row"))!;
      expect(card.text).toBe("Jump there Drive there");
      await page.evaluate(async () => { (window as unknown as W).__fogPlayground.closeMap(); for (let i = 0; i < 3; i++) await new Promise((done) => requestAnimationFrame(done)); });
      const shown = await page.evaluate(() => {
        const { __fogPlayground: pg, __stand: { game } } = window as unknown as W, mini = document.querySelector<HTMLCanvasElement>("#pg-mini")!;
        const { data } = mini.getContext("2d")!.getImageData(0, 0, mini.width, mini.height);
        let purple = 0;
        for (let i = 0; i < data.length; i += 4) if (data[i + 3]! > 200 && data[i + 2]! > 200 && data[i]! > 130 && data[i]! < 200 && data[i + 1]! < 130) purple++;
        return { fare: game.fare, goal: pg.goal(), purple };
      });
      expect(shown.fare).toBeNull();
      expect(shown.goal!.metres).toBeGreaterThan(200);
      expect(shown.goal!.label).toMatch(/\w/);
      expect(shown.purple).toBeGreaterThan(300);
      // (a fare taken after it leads again; the point stays on the map)
      await page.evaluate(async () => { (window as unknown as W).__stand.game.fare = { phase: "pickup", tripId: 2 }; for (let i = 0; i < 2; i++) await new Promise((done) => requestAnimationFrame(done)); });
      expect(await page.evaluate(() => { const pg = (window as unknown as W).__fogPlayground; return [pg.goal(), Boolean(pg.waypoint())]; })).toEqual([null, true]);
      expect(errors).toEqual([]);
    });
  });
}

test.describe("phones of every size", () => {
  test.use(SHAPES["a phone held upright"]);

  test("nothing of a challenge is under the notch, past an edge or on the game's own buttons", async ({ page }) => {
    const errors = await openGame(page), hold = await phoneHolder(page), wrong: string[] = [];
    await fullDriveScreen(page);
    const everyPhone = async (what: string, pieces: string, controls?: string) => {
      for (const screen of PHONE_SCREENS) {
        await hold(screen);
        wrong.push(...(await misplaced(page, screen, pieces, controls)).map((fault) => `${what}: ${fault}`));
      }
    };
    await everyPhone("a drive", "#pg-open", PHONE_CONTROLS.replace("#navcard, ", ""));
    const { every, photo } = await page.evaluate(() => {
      const list = (window as unknown as W).__fogPlayground.list();
      return { every: [...new Set(list.map((c) => c.kind))].map((kind) => list.find((c) => c.kind === kind)!), photo: list.find((c) => c.kind === "photo")! };
    });
    await page.evaluate((id) => { (window as unknown as W).__fogPlayground.setWaypoint({ id }); }, photo.id);
    await page.waitForFunction(() => (window as unknown as W).__fogPlayground.goal());
    await everyPhone("a waypoint", "#pg-open, #pg-arrow .lab", PHONE_CONTROLS.replace("#navcard, ", ""));
    // (a street name that takes two lines, and an offer of the city, as large as they come: loops/hud.js)
    await page.evaluate(async () => {
      const { createHud } = await import("/waterfront/loops/hud.js" as string);
      createHud().layer.hidden = false;
      const card = document.createElement("div");
      card.id = "a-card"; card.style.cssText = "width:270px;height:55px;background:#123";
      document.querySelector("#loops-hud .loops-col[data-slot=left]")!.append(card);
      document.getElementById("street")!.textContent = "Martin Luther King Jr Dr";
    });
    await everyPhone("a waypoint and an offer", "#pg-open, #pg-arrow .lab, #a-card", PHONE_CONTROLS.replace("#navcard, ", ""));
    await page.evaluate(() => { document.getElementById("loops-hud")!.remove(); });
    await page.evaluate(() => (window as unknown as W).__fogPlayground.clearWaypoint());
    // The line at the marker, of every kind.
    expect(every.length).toBeGreaterThan(8);
    for (const c of every) {
      await page.evaluate((c) => { (window as unknown as W).__stand.stand(c.start.x, c.start.z); }, c);
      await page.waitForFunction((id) => { const pg = (window as unknown as W).__fogPlayground; return pg.phase() === "intro" && pg.currentId() === id; }, c.id);
      await everyPhone(c.kind, "#pg-offer");
      await page.evaluate(() => { const { stand, car } = (window as unknown as W).__stand; stand(car.x + 400, car.z); });
      await phase(page, "free");
    }
    await page.evaluate((id) => { (window as unknown as W).__fogPlayground.start(id); }, photo.id);
    await phase(page, "run");
    await page.addStyleTag({ content: "#pg-toast{opacity:1!important}" });
    await page.evaluate(() => { document.getElementById("pg-toast")!.textContent = "Ferry Building clock tower: 2 to go"; });
    await everyPhone("a run", "#pg-run, #pg-arrow .lab, #pg-toast");
    await expect(page.locator("#pg-count")).toBeHidden();
    const count = (number: string, task: string | null) => page.evaluate(({ number, task }) => {
      const box = document.getElementById("pg-count")!, [no, what] = [...box.children] as [HTMLElement, HTMLElement];
      no.textContent = number; what.hidden = task === null; what.textContent = task;
      box.hidden = false; document.getElementById("pg-toast")!.hidden = true;
    }, { number, task });
    await count("3", "Full speed past the camera!"); // (the longest; the run box and the arrow come with GO)
    await everyPhone("the countdown", "#pg-count, #pg-count small");
    await count("GO!", null);
    await everyPhone("the start of a run", "#pg-run, #pg-arrow .lab, #pg-count");
    await page.evaluate(() => { (window as unknown as W).__stand.car.personBumps++; });
    await phase(page, "result");
    await everyPhone("the result", ".pg-card", "#hud nav button, #touch .thumbstick");
    expect(wrong).toEqual([]);
    expect(errors).toEqual([]);
  });
});
