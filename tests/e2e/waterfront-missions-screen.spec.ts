import { expect, test, type Page } from "@playwright/test";
import { fullDriveScreen, misplaced, PHONE_SCREENS, phoneHolder, TABLET_SCREENS, type PhoneScreen } from "./phone-screens.ts";

// What a mission shows (waterfront/missions/hud.js): the start card, the goal box, the arrow, the result. (Owner, 2026-12-24:
// "it needs to be easy to understand how it works"; "way too much text ... especially for a mobile game".) The shipping page, its styles
// and the real mission screen, with every button of the drive on it; only the 3D game is left out, so it is quick.
const standIn = `
  import { attachBumps } from '/waterfront/bumps/index.js';
  import { createHud } from '/waterfront/missions/hud.js';
  import { MISSIONS } from '/waterfront/missions/table.mjs';
  const $ = (id) => document.getElementById(id);
  $('intro').style.display = 'none';
  $('hud').hidden = false;
  document.body.classList.add('playing', 'city-ready');
  attachBumps({ get: () => ({}) }); // (it puts the cash in a row of its own, as in the game)
  const pressed = [], hud = createHud({ act: Object.fromEntries(['stop', 'retry', 'next', 'close', 'take'].map((k) => [k, () => pressed.push(k)])) });
  const frame = () => { hud.frame({ x: 0, z: 0 }, 0); requestAnimationFrame(frame); };
  requestAnimationFrame(frame);
  window.__screen = { hud, rows: MISSIONS, pressed };
`;
const COMPUTERS = [[1280, 720, 0, 0, 0, 0], [1000, 620, 0, 0, 0, 0]] as unknown as readonly PhoneScreen[], MINE = ["getaway", "robotaxi", "bomb", "heist"];
/** What a thumb needs. (On a phone held upright the start card stands over the small map, for the three seconds that it is up.) */
const THUMBS = "#hud nav button, #touch button, #touch .thumbstick, #meter";

async function open(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.route("**/waterfront/main.js*", (route) => route.fulfill({ contentType: "text/javascript", body: standIn }));
  await page.goto("/waterfront/");
  await page.waitForFunction(() => Boolean((window as any).__screen), null, { timeout: 60_000 });
  await fullDriveScreen(page);
  return errors;
}
/** The start card, then the drive with everything that a mission can show at once, then the result. Each stands still before it is looked at. */
const show = (page: Page, id: string, what: "card" | "drive" | "hot" | "won" | "lost") => page.evaluate(async ({ id, what }) => {
  const { hud, rows } = (window as any).__screen, row = rows.find((r: any) => r.id === id);
  hud.clear(); hud.card(row); hud.goal(row.goal, false);
  if (what !== "card") {
    hud.go(row.go); hud.live(id === "getaway" ? "3 left" : "1:48"); hud.target({ x: 400, z: -900 });
    hud.signs(id === "getaway" ? ["on", "blind", "next", "out"] : []); hud.bar(0.6, what === "hot");
  }
  if (what === "won") hud.result(row, { won: true, title: "You lost them all!", stars: 2, cents: row.pay * 100, lines: ["Four cars, one minute and a half"] }, { next: rows.find((r: any) => r.id !== id), best: true });
  if (what === "lost") hud.result(row, { won: false, title: "Frosting everywhere!", stars: 0, cents: 4500, lines: ["3 of 4 cars"] }, { next: rows.find((r: any) => r.id !== id) });
  for (const a of document.getAnimations()) a.finish();
  for (let i = 0; i < 3; i++) await new Promise((done) => requestAnimationFrame(done));
}, { id, what });
/** The words and buttons that stick out of the box they are in, and buttons that are too small for a thumb. */
const faults = (page: Page, boxes: string) => page.evaluate((boxes) => {
  const wrong: string[] = [];
  for (const box of document.querySelectorAll<HTMLElement>(boxes)) {
    if (!box.checkVisibility()) continue;
    const b = box.getBoundingClientRect();
    for (const n of box.querySelectorAll<HTMLElement>("*")) {
      if (!n.checkVisibility() || n.closest("svg")) continue;
      // (a button's place for the thumb may be a little larger than the box that it is in)
      const r = n.getBoundingClientRect(), over = n.tagName === "BUTTON" ? 6 : 1;
      if (r.width && (r.left < b.left - over || r.right > b.right + over || r.top < b.top - over || r.bottom > b.bottom + over)) wrong.push(`"${n.textContent?.slice(0, 30)}" sticks out of ${box.id || box.className}`);
      if (n.tagName === "BUTTON" && (r.width < 44 || r.height < 44)) wrong.push(`the button "${n.textContent}" is ${Math.round(r.width)} by ${Math.round(r.height)}`);
    }
  }
  return wrong;
}, boxes);

async function look(page: Page, screens: readonly PhoneScreen[], hold: (s: PhoneScreen) => Promise<void>) {
  for (const screen of screens) {
    await hold(screen);
    for (const id of MINE) {
      const at = `${id} at ${screen[0]} × ${screen[1]}`;
      await show(page, id, "card");
      expect(await misplaced(page, screen, "#mission-card", THUMBS), at).toEqual([]);
      expect(await faults(page, "#mission-card"), at).toEqual([]);
      await show(page, id, "drive");
      await expect(page.locator(".shift-meter")).toBeVisible();
      expect(await misplaced(page, screen, "#mission-hud .box, #mission-hud .arrow"), at).toEqual([]);
      expect(await faults(page, "#mission-hud .box"), at).toEqual([]);
      for (const end of ["won", "lost"] as const) {
        await show(page, id, end);
        // (it covers the drive for a moment, but never the money: that always shows, issue 579)
        await expect(page.locator(".shift-meter")).toBeVisible();
        expect(await misplaced(page, screen, "#mission-result", ".shift-meter"), `${at}, ${end}`).toEqual([]);
        expect(await faults(page, "#mission-result"), `${at}, ${end}`).toEqual([]);
      }
    }
  }
}

test("a mission's cards on a computer: nothing cut off, nothing on a button, eight words at most", async ({ page }) => {
  const errors = await open(page);
  const goals = await page.evaluate((mine) => (window as any).__screen.rows.filter((r: any) => mine.includes(r.id)).map((r: any) => r.goal), MINE);
  expect(goals).toHaveLength(MINE.length);
  for (const goal of goals) expect(goal.split(/\s+/).length, goal).toBeLessThanOrEqual(8);
  const hold = (s: PhoneScreen) => page.setViewportSize({ width: s[0], height: s[1] });
  await look(page, COMPUTERS, hold);
  // The result stands beside the car, which is drawn in the middle: it shows what became of it (a cake, or frosting all over).
  for (const screen of COMPUTERS) {
    await hold(screen);
    for (const end of ["won", "lost"] as const) {
      await show(page, "bomb", end);
      expect((await page.locator("#mission-result").boundingBox())!.x, `${end} at ${screen[0]}`).toBeGreaterThan(screen[0] * 0.6);
    }
  }
  expect(errors).toEqual([]);
});

// (seen by the robots, 2026-12-30: "Level 9 · 1st $3,000 · 2nd $500 · 3rd $200 · 4th or worse you pay" lay under the rocket box for its last third)
/** The longest line of a race's start as the game writes it (race/index.js, notice), and the windows it is looked at in: in a narrow one it was a column of single words. */
const START_LINE = "Level 9 · 1st $3,000 · 2nd $500 · 3rd $200 · 4th or worse you pay · W gas · S brake · A D steer · Space drift · Shift boost · R reset";
const WINDOWS = [[1920, 1080], [1728, 1117], [1512, 860], [1440, 900], [1280, 720], [1270, 700], [1100, 700], [1000, 620], [960, 1000], [900, 700], [821, 700], [760, 700], [700, 600], [600, 480]] as const;
test("in a race on a computer the line with the prizes and the rocket box cover nothing of each other", async ({ page }) => {
  const errors = await open(page);
  await page.evaluate(async (line) => {
    const { createRocketHud } = await import("/waterfront/race/rockets/hud.js" as string), rockets = createRocketHud({ parent: document.getElementById("hud") });
    rockets.show(true); rockets.update({ rounds: 8, most: 8, reload: 0 }, true); rockets.health(100);
    const notice = document.getElementById("notice")!;
    notice.hidden = false; notice.textContent = line;
  }, START_LINE);
  for (const [width, height] of WINDOWS) {
    await page.setViewportSize({ width, height });
    const box = async (id: string) => (await page.locator(id).boundingBox())!, at = `${width} x ${height}`;
    const notice = await box("#notice"), rockets = await box("#race-rockets"), map = await box("#map"), speed = await box("#meter");
    expect(rockets.width, at).toBeGreaterThan(200);
    expect(notice.x + notice.width <= rockets.x || notice.y + notice.height <= rockets.y, `beside the rocket box or over it, ${at}`).toBe(true);
    expect(notice.x, at).toBeGreaterThanOrEqual(map.x + map.width);
    expect(notice.x + notice.width, at).toBeLessThanOrEqual(speed.x);
    expect(notice.height, `the line in two or three rows, ${at}`).toBeLessThan(width < 960 ? 75 : 50);
  }
  expect(errors).toEqual([]);
});

// (seen by the robots, 2026-12-30: "HIT! Dax flipped" lay on Dax's words for 24 seconds of a race with many rockets)
/** All that a race with rockets shows at the top middle: the place, Dax's words, the next turn, the way back, a rocket's hit, the warning of a rocket. */
const RACE_TOP = ["#race-status", "#race-caption", "#race-turn", "#race-recovery", "#race-rockets-line", "#race-rockets-incoming"];
/** One moment of such a race, and what lies on something else then or stands too low. A player wants an empty list. */
const raceTop = (page: Page, now: { says: string | null; turn: boolean; back: boolean }, low: number) => page.evaluate(async ({ now, low, RACE_TOP }) => {
  const w = window as any, $ = (id: string) => document.getElementById(id)!, frames = async (n: number) => { for (let i = 0; i < n; i++) await new Promise((done) => requestAnimationFrame(done)); };
  if (!w.__top) {
    const { createRocketHud } = await import("/waterfront/race/rockets/hud.js" as string), { placeTurnLines } = await import("/waterfront/race/waypoints-view.js" as string);
    const rockets = createRocketHud(), lines = Object.entries({ "race-turn": "↱ Right · 400 ft", "race-recovery": "Back to the course" }).map(([id, textContent]) => Object.assign(document.createElement("div"), { id, textContent }));
    $("race-route").append(...lines);
    $("race-place").textContent = "2nd of 8"; $("race-clock").textContent = "0:11.5 · 3.5 mi"; $("race-status").hidden = false; rockets.show(true);
    const frame = () => { placeTurnLines(document, ...lines); rockets.update({ rounds: 5, most: 8, reload: 0 }, true); rockets.below(); requestAnimationFrame(frame); }; // (in the order of main.js)
    requestAnimationFrame(frame); w.__top = rockets;
  }
  // (the hit comes first, the rest follows while its line stands there)
  w.__top.line({ kind: "hit", text: "HIT! Lark Ainsley flipped" }); w.__top.incoming("BOOST to dodge", 0.8);
  const says = $("race-caption"); says.hidden = !now.says;
  says.replaceChildren(Object.assign(document.createElement("small"), { textContent: "DAX" }), Object.assign(document.createElement("span"), { className: "dax-role", textContent: "Robot-car billionaire · beat him to the line" }), now.says ?? "");
  $("race-turn").hidden = !now.turn; $("race-recovery").hidden = !now.back;
  await frames(12);
  const boxes = RACE_TOP.map((q) => ({ q, node: document.querySelector(q)! })).filter(({ node }) => node.checkVisibility({ visibilityProperty: true, opacityProperty: true })).map(({ q, node }) => ({ q, b: node.getBoundingClientRect() }));
  const wrong = boxes.flatMap(({ q, b }, i) => boxes.slice(i + 1).filter(({ b: c }) => b.left < c.right - 1 && c.left < b.right - 1 && b.top < c.bottom - 1 && c.top < b.bottom - 1).map((other) => `${other.q} on ${q}`));
  for (const { q, b } of boxes) if (b.left < 0 || b.right > innerWidth || b.top < 0 || b.bottom > innerHeight * low) wrong.push(`${q} at ${[b.left, b.top, b.right, b.bottom].map(Math.round).join(" ")}`);
  for (const q of ["#race-rockets-line", "#race-rockets-incoming"]) if (!boxes.some((k) => k.q === q)) wrong.push(`${q} does not show`);
  return wrong;
}, { now, low, RACE_TOP });
const RACE_MOMENTS = [null, "Okay, that was rude.", "Okay, that rocket was rude, and I will remember it at the next light. Hold my oat milk."].flatMap((says) => [{ says, turn: false, back: false }, { says, turn: true, back: false }, { says, turn: true, back: true }]);
async function raceTops(page: Page, screens: readonly PhoneScreen[], hold: (screen: PhoneScreen) => Promise<unknown>, low: number) {
  for (const screen of screens) {
    await hold(screen);
    for (const now of RACE_MOMENTS) expect(await raceTop(page, now, low), `${screen[0]} x ${screen[1]}, ${JSON.stringify(now)}`).toEqual([]);
  }
}

test("in a race on a computer a rocket's hit and the warning of a rocket cover neither Dax's words nor the way", async ({ page }) => {
  const errors = await open(page);
  // (what stands lower than about half the window hides the cars ahead: with long words and all six at once the smallest window needs 56 percent)
  await raceTops(page, [...COMPUTERS, [1920, 1080, 0, 0, 0, 0]] as unknown as readonly PhoneScreen[], (s) => page.setViewportSize({ width: s[0], height: s[1] }), 0.56);
  expect(errors).toEqual([]);
});

// (the row of controls at the bottom and the line with the prizes come from two changes: together they must leave each other room. "Hold RB to drift" lay
// on the rocket box in a window of 1280 x 720, seen by the robots on 2026-12-30)
test("in a race on a computer the row of controls, the hint of a button, the line with the prizes, the rocket box and the speed cover nothing of each other", async ({ page }) => {
  const errors = await open(page);
  await page.evaluate(async (line) => {
    const { createRocketHud } = await import("/waterfront/race/rockets/hud.js" as string), { createControlBar } = await import("/waterfront/control-hints/bar.js" as string);
    const { createControlHints } = await import("/waterfront/control-hints/view.js" as string), w = window as any, parent = document.getElementById("race-count")?.parentElement ?? document.body;
    w.__rockets = createRocketHud(); w.__rockets.show(true); w.__rockets.update({ rounds: 8, most: 8, reload: 0 }, true); w.__rockets.health(100);
    w.__bar = createControlBar({ parent }); w.__hints = createControlHints({ parent, device: () => w.__held });
    document.getElementById("notice")!.textContent = line;
  }, START_LINE);
  for (const [width, height] of WINDOWS) {
    await page.setViewportSize({ width, height });
    for (const device of ["pad", "keys"]) for (const line of [true, false]) for (const hint of [true, false]) {
      const wrong = await page.evaluate(({ device, line, hint }) => {
        const w = window as any, car = { x: 0, z: 0, speed: 27, yawRate: 0.9, grounded: true, sinceContact: 999 }; // (at full lock at 60 mph: "Hold RB to drift")
        w.__held = device; w.__bar.update({ show: true, race: true, rockets: true }, device);
        w.__hints.hide(); if (hint) w.__hints.update({ driving: true, dt: 1, car, steer: 1, throttle: 1, brake: 0, drifting: false });
        document.getElementById("notice")!.hidden = !line;
        const boxes = ["#control-bar", "#race-rockets", "#meter", "#map", "#notice", "#control-hint"].map((q) => ({ q, node: document.querySelector(q)! })).filter(({ node }) => node?.checkVisibility()).map(({ q, node }) => ({ q, b: node.getBoundingClientRect() }));
        const wrong = boxes.flatMap(({ q, b }, i) => boxes.slice(i + 1).filter(({ b: c }) => b.left < c.right - 1 && c.left < b.right - 1 && b.top < c.bottom - 1 && c.top < b.bottom - 1).map((other) => `${other.q} on ${q}`));
        for (const { q, b } of boxes) if (b.left < 0 || b.right > innerWidth || b.bottom > innerHeight) wrong.push(`${q} at ${[b.left, b.top, b.right, b.bottom].map(Math.round).join(" ")}`);
        // (under 900 px the rocket box and the row have no room beside the small map: there it is about the line and the hint)
        return boxes.length === 4 + Number(line) + Number(hint) ? wrong.filter((w) => innerWidth >= 900 || /#notice|#control-hint/.test(w)) : ["only " + boxes.map((k) => k.q).join(" ")];
      }, { device, line, hint });
      expect(wrong, `${width} x ${height}, ${device}${line ? ", with the line" : ""}${hint ? ", with the hint" : ""}`).toEqual([]);
    }
  }
  expect(errors).toEqual([]);
});

// (a robot rode the game with the simulated trainer, issue 488: half of the race's result and its button lay under the ride card, and the word for a move that paid did for a whole race)
test("on a computer, with a smart trainer, the race's result, its button and its own words stand clear of the ride card", async ({ page }) => {
  const errors = await open(page);
  await page.evaluate(async () => {
    const { createTrainerHud } = await import("/waterfront/trainer/hud.js" as string), { createBoostHud } = await import("/waterfront/race/hud-boost.js" as string);
    createBoostHud((id: string) => document.getElementById(id));
    (window as any).__ride = createTrainerHud();
  });
  for (const [width, height] of WINDOWS.filter(([w, h]) => w >= 1000 && h >= 700)) {
    await page.setViewportSize({ width, height });
    const wrong = await page.evaluate(() => {
      const wrong: string[] = [], $ = (id: string) => document.getElementById(id)!, card = $("race-card");
      const box = (q: string) => { const n = document.querySelector(q)!; return n.checkVisibility() ? n.getBoundingClientRect() : null; };
      const cardWidth: number[] = [];
      // (its hints as long as main.js writes them: the longest name of a race, and the race that steers for the rider)
      for (const [now, steering, hint] of [["race", "auto", "Auto steering \u00b7 steer any time to take over"], ["race", "you", ""], ["result", "auto", "Next race \u00b7 Golden Gate Park to Lake Merced in 10 s \u00b7 stop pedalling to stay here"], ["result", "you", "Keep pedalling: Next race \u00b7 Golden Gate Park to Lake Merced"]]) {
        const at = `${now}, ${steering} at the wheel`, race = now === "race";
        (window as any).__ride.hint(hint);
        (window as any).__ride.update({ watts: 221, cadence: 88, heartRate: 131, speed: 8, grade: 0.001, log: { seconds: 174, meters: 1580, kj: 38 }, ftp: 220, units: "mi", active: true, carSpeed: 73, gear: 0, resist: "GEAR 0", steering });
        $("race-pay").hidden = $("race-nos-hint").hidden = !race; $("race-pay").textContent = "Passed Ana \u00b7 7th";
        $("race-nos-hint").innerHTML = "<span class=\"can\"></span><span>Grab the NOS</span><span>\u00b7</span><kbd>Shift</kbd><em>to use it</em>";
        card.hidden = race; card.classList.toggle("result", !race); $("race-actions").hidden = race;
        $("race-card-title").textContent = "1st OF 8"; $("race-card-text").textContent = "Ferry Building to the Marina. You beat Dax: he pays $1,000.";
        $("race-card-lines").innerHTML = Array.from({ length: 14 }, (_, i) => `<div><span>Line ${i + 1}</span><b>+8.6 s</b></div>`).join("");
        for (const a of document.getAnimations()) a.finish();
        const ride = box("#trainer-hud")!, seen = (race ? ["#race-pay", "#race-nos-hint", "#meter"] : ["#race-card", "#race-back", "#meter"]).map((q) => ({ q, b: box(q) }));
        if (race) cardWidth.push(ride.width);
        for (const { q, b } of seen) {
          if (!b) wrong.push(`${at}: ${q} is not there`);
          else if (b.left < ride.right - 1 && ride.left < b.right - 1 && b.top < ride.bottom - 1 && ride.top < b.bottom - 1) wrong.push(`${at}: ${q} under the ride card`);
          else if (b.top < 0 || b.bottom > innerHeight || b.right > innerWidth) wrong.push(`${at}: ${q} off the screen`);
        }
        // (the button is inside the result, and at least the money and the first times can be read)
        if (!race && ($("race-back").getBoundingClientRect().bottom > card.getBoundingClientRect().bottom || $("race-card-lines").clientHeight < 180)) wrong.push(`${at}: the result has too little room`);
      }
      if (Math.max(...cardWidth) > 264) wrong.push(`the ride card is ${cardWidth.map(Math.round).join(" and ")} wide`);
      return wrong;
    });
    expect(wrong, `${width} x ${height}`).toEqual([]);
  }
  expect(errors).toEqual([]);
});

test.describe("phones", () => {
  test.use({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true });
  test("a mission's cards on seven phones: in the safe part of the screen, nothing cut off, on none of the controls", async ({ page }) => {
    const errors = await open(page);
    await look(page, PHONE_SCREENS, await phoneHolder(page));
    expect(errors).toEqual([]);
  });
  test("in a race on seven phones a rocket's hit and the warning of a rocket cover neither Dax's words nor the way", async ({ page }) => {
    const errors = await open(page);
    await raceTops(page, PHONE_SCREENS, await phoneHolder(page), 0.75);
    expect(errors).toEqual([]);
  });
  test("with directions on, the name of a district stands clear of the box with the next turn on seven phones", async ({ page }) => {
    await nameUnderTheTurn(page, PHONE_SCREENS, await phoneHolder(page));
  });
});

test.describe("tablets", () => {
  test.use({ viewport: { width: 1180, height: 820 }, isMobile: true, hasTouch: true });
  test("a mission's cards on five tablets: in the safe part of the screen, nothing cut off, on none of the controls", async ({ page }) => {
    const errors = await open(page);
    await look(page, TABLET_SCREENS, await phoneHolder(page));
    expect(errors).toEqual([]);
  });
  test("in a race on five tablets a rocket's hit and the warning of a rocket cover neither Dax's words nor the way", async ({ page }) => {
    const errors = await open(page);
    await raceTops(page, TABLET_SCREENS, await phoneHolder(page), 0.52);
    expect(errors).toEqual([]);
  });
});

test("Bomb on board: too slow turns the speed red and it is the largest number, and a retry of the last part says its own speed", async ({ page }) => {
  await open(page);
  const speed = () => page.evaluate(() => { const m = document.getElementById("meter")!, n = document.getElementById("speed")!; return { tall: n.getBoundingClientRect().height, back: getComputedStyle(m).backgroundColor, bar: getComputedStyle(document.querySelector("#mission-hud .bar i")!).backgroundColor }; });
  const plain = await speed();
  await show(page, "bomb", "drive");
  const fast = await speed();
  expect(fast.tall).toBeGreaterThan(plain.tall * 1.3);
  expect(fast.back).toBe(plain.back);
  await show(page, "bomb", "hot");
  const slow = await speed();
  expect(slow.back).toBe("rgb(216, 41, 26)");
  expect(slow.bar).toBe("rgb(255, 74, 56)");
  // The end of the mission gives the speedometer back.
  await page.evaluate(() => (window as any).__screen.hud.clear());
  expect(await speed()).toMatchObject({ tall: plain.tall, back: plain.back });

  await show(page, "bomb", "card");
  await expect(page.locator("#mission-card b")).toHaveText("Stay above 50!");
  await page.evaluate(() => (window as any).__screen.hud.goal("Stay above 70!", false));
  await expect(page.locator("#mission-card b")).toHaveText("Stay above 70!");
});

test("while the start card says where to go, the arrow points and says nothing", async ({ page }) => {
  await open(page);
  const arrow = page.locator("#mission-hud .arrow");
  await page.evaluate(() => {
    const { hud, rows } = (window as any).__screen;
    hud.clear(); hud.card(rows.find((r: any) => r.id === "heist"), "Dax hides his gold on Alcatraz"); hud.target({ x: 400, z: -900, label: "Pier 33" });
  });
  await expect(arrow).toBeVisible();
  await expect(page.locator("#mission-card b")).toHaveText("Get to Pier 33!");
  expect(await arrow.textContent()).toBe("");
  await page.evaluate(() => (window as any).__screen.hud.go("GO!"));
  await expect(arrow).toHaveText(/^Pier 33 · 0\.6 mi$/);
});

/** The game's own name of a district on the page; the function that comes back drives so many seconds through one. */
async function districtNames(page: Page) {
  await page.evaluate(async () => {
    const load = (file: string) => import(file), { createDistrictName } = await load("/waterfront/district-name/index.js"), { NAME_WAITS_FOR } = await load("/waterfront/district-name/rules.mjs");
    const names = createDistrictName(document.getElementById("hud")); let t = 0;
    (window as any).__name = (district: string, seconds: number) => { for (let k = 0; k < seconds * 10; k++) names.frame({ name: district, at: { x: 0, z: 0 }, t: t += 0.1, quiet: Boolean(document.querySelector(NAME_WAITS_FOR)) }); };
  });
  return (district: string, seconds: number) => page.evaluate(([d, s]) => (window as any).__name(d, s), [district, seconds] as const);
}

// (Seen in the running game: "The Marina" in large letters under "Dax's engineer quits. Help her run!" for up to three seconds.)
test("the name of a district goes when a mission's start card comes, and waits for its end", async ({ page }) => {
  await open(page);
  const name = page.locator("#district-name"), card = page.locator("#mission-card"), drive = await districtNames(page);
  await drive("Marina", 2);
  await expect(name).toBeVisible();
  await show(page, "heist", "card");
  await drive("Marina", 0.1);
  await expect(card).toBeVisible();
  await expect(name).toBeHidden();
  // Into the next district under the card: its name comes when the card is gone.
  await drive("Presidio", 5);
  await expect(name).toBeHidden();
  await page.evaluate(() => (window as any).__screen.hud.go("GO!"));
  await expect(card).toBeHidden();
  await drive("Presidio", 0.2);
  await expect(name).toHaveText("The Presidio");
  await expect(name).toBeVisible();
});

// (the end of a race is often a new district: its name lay over the list "What next?" and over the result)
test("the name of a district waits for the end of the list and of the card after a race", async ({ page }) => {
  await open(page);
  const name = page.locator("#district-name"), list = page.locator("#race-end-choice"), drive = await districtNames(page);
  await page.evaluate(async () => {
    const { attachRaceEnd } = await import("/waterfront/race-end/view.js" as string);
    (window as any).__end = attachRaceEnd({ parent: document.getElementById("hud") });
    (window as any).__end.offer({ key: "race 1", stays: true, choices: [{ id: "next", group: "next", label: "Next race", run() {} }, { id: "again", group: "next", label: "Race again", run() {} }] });
    document.getElementById("race-card")!.hidden = false;
  });
  await expect(list).toBeVisible();
  await drive("Outer Richmond", 5);
  await expect(name).toBeHidden();
  await page.evaluate(() => (window as any).__end.close());
  await expect(list).toHaveCount(0);
  await drive("Outer Richmond", 0.2);
  await expect(name).toBeHidden(); // (the result stands there still)
  await page.evaluate(() => { document.getElementById("race-card")!.hidden = true; });
  await drive("Outer Richmond", 0.2);
  await expect(name).toHaveText("Outer Richmond");
  await expect(name).toBeVisible();
});

/** The game's own city map on this page, with its directions from the Ferry Building to Fisherman's Wharf: the arrow, its label and the next turn. */
async function directions(page: Page) {
  await page.evaluate(async () => {
    const load = (file: string) => import(file), { attachPlayground } = await load("/waterfront/playground/index.js");
    const [roads, districts, boundary] = await Promise.all(["roads", "districts", "boundary"].map((name) => fetch(`/tiles/sf/${name}.json`).then((r) => r.json())));
    const car = { x: 97, y: 3, z: 170, heading: 5.6, speed: 9 };
    attachPlayground({
      scene: { add() {}, remove() {}, children: [] }, camera: { position: { x: car.x, y: 8, z: car.z + 12 }, getWorldDirection: (v: object) => Object.assign(v, { x: 0, y: 0, z: -1 }) },
      roads, world: null, ground: () => 0, race: { locked: () => false }, geography: { world: null, roads, districts, boundary },
      get: () => ({ mode: "driver", car, walking: null, riding: null, fare: null, menuOpen: false, cameraMode: "chase", autopilot: false }),
    });
    (window as any).__fogPlayground.directionsTo("fishermans-wharf");
  });
  await expect(page.locator("#pg-turn")).toBeVisible();
}
/** A new district on each of these screens: its name stands under the box with the next turn, clear of it. Both are all on the screen and on none of the controls. */
/** A district for each screen of a test (a name comes once in ten minutes). */
const DISTRICTS = ["Financial District/South Beach", "Golden Gate Park", "Presidio Heights", "Bernal Heights", "Noe Valley", "Chinatown", "Potrero Hill"];
async function nameUnderTheTurn(page: Page, screens: readonly PhoneScreen[], hold: (s: PhoneScreen) => Promise<void>) {
  const errors = await open(page), drive = await districtNames(page);
  await directions(page);
  await page.evaluate(() => { document.getElementById("touch-interact")!.hidden = true; }); // (as while the car rolls)
  expect(DISTRICTS.length).toBeGreaterThanOrEqual(screens.length);
  for (const [k, screen] of screens.entries()) {
    await hold(screen);
    await drive(DISTRICTS[k]!, 2);
    await expect(page.locator("#district-name")).toBeVisible();
    await page.evaluate(() => document.fonts.ready); // (the game has a second and a half for the name's own letters; here all that time passes at once)
    const at = await page.evaluate(() => {
      const words = document.createRange(); words.selectNodeContents(document.getElementById("district-name")!);
      const [name, turn] = [words.getBoundingClientRect(), document.getElementById("pg-turn")!.getBoundingClientRect()];
      const at = (r: DOMRect) => [r.top, r.bottom, r.left, r.right].map(Math.round), on = [name, turn].map((mine) => [...document.querySelectorAll<HTMLElement>("#touch button, #touch .thumbstick, #navcard, #meter, .shift-meter, #hud nav button")].filter((n) => {
        const r = n.getBoundingClientRect();
        return n.checkVisibility() && r.width > 0 && r.left < mine.right && r.right > mine.left && r.top < mine.bottom && r.bottom > mine.top;
      }).map((n) => n.id || n.innerText));
      return { said: document.getElementById("pg-turn")!.innerText.replace(/\s+/g, " "), turn: at(turn), name: at(name), on };
    }), where = `${DISTRICTS[k]} at ${screen[0]} × ${screen[1]}: ${JSON.stringify(at)}`;
    expect(at.name[0], where).toBeGreaterThanOrEqual(at.turn[1]!);
    expect(at.on, where).toEqual([[], []]);
    for (const box of [at.name, at.turn]) {
      expect(box[2], where).toBeGreaterThanOrEqual(0);
      expect(box[3], where).toBeLessThanOrEqual(screen[0]);
    }
    await drive(DISTRICTS[k]!, 4); // (it has faded before the next screen)
  }
  expect(errors).toEqual([]);
}

// (seen by a robot on its way to a sight: "North Beach" lay for four seconds under "In 930 ft, turn right onto Jefferson St")
test("with directions on, the name of a district stands clear of the box with the next turn", async ({ page }) => {
  await nameUnderTheTurn(page, COMPUTERS, (s) => page.setViewportSize({ width: s[0], height: s[1] }));
});

// (seen by a robot: "The Marina" stood there already when the directions began, and lay under their box until it faded)
test("directions that begin while the name of a district is up send it beneath their box", async ({ page }) => {
  await open(page);
  const drive = await districtNames(page), edges = () => page.evaluate(() => ["district-name", "pg-turn"].map((id) => document.getElementById(id)!.getBoundingClientRect()).map((r) => [Math.round(r.top), Math.round(r.bottom)] as const));
  await drive("Marina", 2);
  await expect(page.locator("#district-name")).toBeVisible();
  await directions(page);
  await drive("Marina", 0.1);
  await expect(page.locator("#district-name")).toBeVisible();
  const [name, turn] = await edges();
  expect(name![0], JSON.stringify([name, turn])).toBeGreaterThanOrEqual(turn![1]);
});

test("the buttons of a mission do what they say", async ({ page }) => {
  await open(page);
  await show(page, "getaway", "drive");
  await page.getByRole("button", { name: "Stop the mission" }).click();
  await show(page, "getaway", "lost");
  await page.getByRole("button", { name: "Retry" }).click();
  await show(page, "getaway", "won");
  await page.getByRole("button", { name: /^Next: / }).click();
  await page.getByRole("button", { name: "Drive on" }).click();
  expect(await page.evaluate(() => (window as any).__screen.pressed)).toEqual(["stop", "retry", "next", "close"]);
});

// (Issue 518: a card with two buttons gave the controller only the big one, so "Again" beside "Next: ..." needed the mouse.)
test("with a controller in hand each button of the result wears its own: A the big one, Y the other", async ({ page }) => {
  const errors = await open(page);
  const texts = () => page.locator("#mission-result .row button").allTextContents(), caps = page.locator("#mission-result .btn-cap");
  const press = (what: string) => page.evaluate((w) => (window as any).__screen.hud.press(w), what);
  const has = (what: string) => page.evaluate((w) => (window as any).__screen.hud.has(w), what);
  await show(page, "getaway", "won");
  await expect(caps).toHaveCount(0); // (the keys: as it was)
  const hold = (down: boolean) => page.evaluate((pressed) => {
    navigator.getGamepads = () => [{ connected: true, axes: [0, 0, 0, 0], buttons: [{ pressed, value: Number(pressed) }] } as unknown as Gamepad];
  }, down);
  await hold(true); // (the player takes it up while the card stands there)
  await expect(caps).toHaveText(["Y", "A"]);
  await hold(false);
  expect(await texts()).toEqual(["Again Y", expect.stringMatching(/^Next: .+ A$/)]);
  await expect(page.locator("#mission-result button.main")).toHaveText(/^Next: .+ A$/);
  expect(await has("second")).toBe(true); // (a press of Y from a car that still drives is the card's: pad-buttons.mjs cardY)
  expect([await press("second"), await press("main")]).toEqual([true, true]);
  // Lost: "Retry" is the big one, and the next mission stands beside it.
  await show(page, "getaway", "lost");
  await expect(caps).toHaveText(["A", "Y"]);
  expect([await press("main"), await press("second")]).toEqual([true, true]);
  // One button only: Y has nothing to press, and stays the door of the car.
  await page.evaluate(() => { const { hud, rows } = (window as any).__screen; hud.clear(); hud.card(rows[0]); hud.result(rows[0], { won: false, title: "Caught!", stars: 0, cents: 0, lines: [] }); });
  await expect(caps).toHaveText(["A"]);
  expect([await has("main"), await has("second")]).toEqual([true, false]);
  expect(await press("second")).toBe(false);
  expect(await page.evaluate(() => (window as any).__screen.pressed)).toEqual(["retry", "next", "retry", "next"]);
  // The keys again: the buttons say their words alone.
  await page.keyboard.press("Shift");
  await expect(caps).toHaveCount(0);
  expect(await texts()).toEqual(["Retry"]);
  expect(errors).toEqual([]);
});

// (the box of Dax's chase stood where the row of controls has been since 2026-12-30: it lay on the row for the whole chase, seen by the robots after a lost race to the Marina, issue 947)
test("on a computer the box of Dax's chase, the row of controls, a message, the radio's line, the hint of a button, the map and the speed cover nothing of each other", async ({ page }) => {
  const errors = await open(page);
  await page.evaluate(async () => {
    const { chaseHud } = await import("/waterfront/race/story.js" as string), { createControlBar } = await import("/waterfront/control-hints/bar.js" as string);
    const { createControlHints } = await import("/waterfront/control-hints/view.js" as string), w = window as any, parent = document.getElementById("race-count")?.parentElement ?? document.body;
    w.__bar = createControlBar({ parent }); w.__hints = createControlHints({ parent, device: () => w.__held });
    w.__chase = chaseHud(document, () => { w.__out = (w.__out ?? 0) + 1; }); document.body.append(w.__chase.box);
    document.getElementById("notice")!.textContent = "Pick up on North Point Street";
    document.getElementById("bayfm-line")!.textContent = "Bay FM. We're headed out to the waterfront. ".repeat(3);
  });
  for (const [width, height] of WINDOWS.filter(([w]) => w >= 900)) {
    await page.setViewportSize({ width, height });
    const wrong = await page.evaluate(() => {
      const w = window as any, car = { x: 0, z: 0, speed: 27, yawRate: 0.9, grounded: true, sinceContact: 999 }, wrong: string[] = []; // (at full lock at 60 mph: "Hold RB to drift")
      const all = ["#control-bar", "#race-chase", "#notice", "#bayfm-line", "#control-hint", "#meter", "#map"];
      for (const device of ["pad", "keys"]) for (const [words, button] of [["Run! Make Fort Point and the $1,000 is forgotten", ""], ["Lose Dax · 1,250 ft back · 1:44", "Pull over"], ["Catch Dax · 1,250 ft ahead · 1:44", "Let him go"]]) for (const now of [0, 1, 2, 3, 4, 5, 6, 7]) {
        const line = Boolean(now & 1), hint = Boolean(now & 2), radio = Boolean(now & 4), at = `${device}, "${words}"${line ? ", a message" : ""}${hint ? ", a hint" : ""}${radio ? ", the radio" : ""}`;
        w.__held = device; w.__hints.hide(); if (hint) w.__hints.update({ driving: true, dt: 1, car, steer: 1, throttle: 1, brake: 0, drifting: false });
        w.__bar.update({ show: true }, device, w.__hints.info().kind);
        document.getElementById("notice")!.hidden = !line; document.getElementById("bayfm-line")!.hidden = !radio;
        w.__chase.box.hidden = false; w.__chase.text.textContent = words; w.__chase.out.textContent = button; w.__chase.out.hidden = !button;
        const boxes = all.map((q) => ({ q, node: document.querySelector(q)! })).filter(({ node }) => node?.checkVisibility()).map(({ q, node }) => ({ q, b: node.getBoundingClientRect() }));
        // (with the radio's words the hint waits: its button is lit in the row)
        if (boxes.length !== 4 + Number(line) + Number(hint && !radio) + Number(radio)) wrong.push(`${at}: there are ${boxes.map((k) => k.q).join(" ")}`);
        if (hint !== Boolean(document.querySelector("#control-bar .cb-chip.hot"))) wrong.push(`${at}: the button of the hint is ${hint ? "not " : ""}lit`);
        boxes.forEach(({ q, b }, i) => {
          // (a long line of the radio reaches the small map in a window of 960, also without the chase)
          for (const { q: other, b: c } of boxes.slice(i + 1)) if (b.left < c.right - 1 && c.left < b.right - 1 && b.top < c.bottom - 1 && c.top < b.bottom - 1 && !(innerWidth < 1000 && q === "#bayfm-line" && other === "#map")) wrong.push(`${at}: ${other} on ${q}`);
          if (b.left < 0 || b.right > innerWidth || b.top < innerHeight * 0.4 || b.bottom > innerHeight) wrong.push(`${at}: ${q} at ${[b.left, b.top, b.right, b.bottom].map(Math.round).join(" ")}`);
        });
      }
      return wrong;
    });
    expect(wrong, `${width} x ${height}`).toEqual([]);
    await page.locator("#race-chase-out").click();
  }
  expect(await page.evaluate(() => (window as any).__out), "the button of the box answers in each window").toBe(WINDOWS.filter(([w]) => w >= 900).length);
  expect(errors).toEqual([]);
});

// (while a passenger speaks the messages stand in a stack of their own near the bottom: since the row of controls came, on 2026-12-30, that stack lay under it, seen by a robot at the end of a boarding, issue 488)
test("on a computer, while a passenger speaks, a message and the radio's line stand over the row of controls and the passenger's words over both", async ({ page }) => {
  const errors = await open(page);
  await page.evaluate(async () => {
    const { createControlBar } = await import("/waterfront/control-hints/bar.js" as string);
    (window as any).__bar = createControlBar({ parent: document.getElementById("ride-stack")!.parentElement });
  });
  // (in a window narrower than 760 the row itself breaks into three lines and stands taller than the place that every message leaves for it, also without a passenger)
  for (const [width, height] of WINDOWS.filter(([w]) => w >= 760)) {
    await page.setViewportSize({ width, height });
    const wrong = await page.evaluate(() => {
      const wrong: string[] = [], $ = (id: string) => document.getElementById(id)!, all = ["#lively-caption", "#bayfm-line", "#notice", "#control-bar", "#map", "#meter"];
      $("lively-caption").innerHTML = "<b>Tourist</b><span>\u201cFirst time in San Francisco! The scenic way, please. Slowly.\u201d</span>";
      for (const device of ["pad", "keys"]) for (const now of [0, 1, 2, 3]) {
        const line = Boolean(now & 1), radio = Boolean(now & 2), at = `${device}${line ? ", a message" : ""}${radio ? ", the radio" : ""}`;
        (window as any).__bar.update({ show: true, driving: true, canGun: true, canDrift: true, boost: true }, device);
        $("notice").hidden = !line; $("notice").textContent = line ? "Passenger boarding \u00b7 stay stopped" : "";
        $("bayfm-line").hidden = !radio; $("bayfm-line").textContent = radio ? "Bay FM traffic. A hot pink Spider wants a race. Honk if you dare." : "";
        const boxes = all.map((q) => ({ q, node: document.querySelector(q)! })).filter(({ node }) => node?.checkVisibility()).map(({ q, node }) => ({ q, b: node.getBoundingClientRect() }));
        if (boxes.length !== 4 + Number(line) + Number(radio)) wrong.push(`${at}: there are ${boxes.map((k) => k.q).join(" ")}`);
        boxes.forEach(({ q, b }, i) => {
          for (const { q: other, b: c } of boxes.slice(i + 1)) if (b.left < c.right - 1 && c.left < b.right - 1 && b.top < c.bottom - 1 && c.top < b.bottom - 1) wrong.push(`${at}: ${other} on ${q}`);
          if (b.left < 0 || b.right > innerWidth || b.top < 0 || b.bottom > innerHeight) wrong.push(`${at}: ${q} at ${[b.left, b.top, b.right, b.bottom].map(Math.round).join(" ")}`);
        });
      }
      return wrong;
    });
    expect(wrong, `${width} x ${height}`).toEqual([]);
  }
  expect(errors).toEqual([]);
});
