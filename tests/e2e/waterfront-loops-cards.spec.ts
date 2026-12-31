import { expect, test, type Page } from "@playwright/test";
import { paintedOver } from "./painted-over.ts";
import { fullDriveScreen, misplaced, onFootScreen, PHONE_CONTROLS, PHONE_SCREENS, phoneHolder, TABLET_SCREENS } from "./phone-screens.ts";

// The loops' cards, notes and Career panel (waterfront/loops): one card at a time, each thing told once, short pages.
// (Owner, 2026-12-24: "Way too much text and stuff going on on this screen. Remove whatever we don't need. Esp for a
// mobile game".) The shipping page, its styles and the real loops; only the 3D game is replaced, by a stand-in for the
// state the loops read. No WebGL and no city, so it is quick.
const standIn = `
  import { attachLoops } from '/waterfront/loops/index.js';
  import { emitGameEvent } from '/waterfront/game-events.mjs';
  const $ = (id) => document.getElementById(id);
  $('intro').style.display = 'none';
  $('hud').hidden = false;
  document.body.classList.add('playing', 'city-ready', 'city-shown');
  const [roads, districts, boundary] = await Promise.all(['roads', 'districts', 'boundary'].map((name) => fetch('/tiles/sf/' + name + '.json').then((r) => r.json())));
  const car = { x: -2890, y: 4, z: -1790, heading: 4.5, speed: 0, steer: 0, hits: 0, lateral: 0, yawRate: 0, vy: 0, grounded: true, airTicks: 0, grip: 1, pitch: 0, roll: 0, sinceContact: 600, impactSpeed: 0, landingSpeed: 0, personBumps: 0, nearMisses: 0 };
  const game = { mode: 'driver', car, walking: null, riding: null, vehicle: 'taxi', fare: null, cameraMode: 'chase', autopilot: false, vehicles: [], weather: 'clear', simTick: 0 };
  let wallet = { cents: 0, rides: 0, recent: {} }, raceOn = false;
  const meter = {
    read: () => ({ ...wallet, available: true }),
    async adjust(id, cents) { if (!Object.hasOwn(wallet.recent, id)) wallet = { ...wallet, cents: wallet.cents + cents, recent: { ...wallet.recent, [id]: cents } }; },
  };
  // (?with=missions: the missions too, in a street without traffic. Once __stand.fault is set, each frame of theirs fails.)
  const params = new URLSearchParams(location.search), granted = [];
  const street = params.get('with') !== 'missions' ? {} : {
    traffic: { streets: [], vehicles: [], wayAt: () => null, scene() {} }, knocks: {},
    night: { here: () => false, on() { if (window.__stand?.fault) throw new Error('planted'); return false; }, begin: () => false, ended() {} },
  };
  if (street.night) globalThis.fogCityProgress = { grant: (...what) => { granted.push(what.join(' ')); }, drive() {} };
  attachLoops({
    ...street,
    $, scene: { add() {}, remove() {}, children: [] }, camera: { position: { x: car.x, y: 8, z: car.z + 12 }, matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] } }, renderer: null,
    roads, world: null, ground: () => 0, race: { locked: () => raceOn, racing: () => raceOn, paused: () => false, ...(street.night && { startRematch: () => true }) }, meter,
    params, storage: localStorage, menu(open) { $('options').hidden = !open; },
    touchScreen: matchMedia('(pointer: coarse)'), geography: { world: null, roads, districts, boundary }, audio: () => null,
    get: () => ({ ...game, menuOpen: !$('options').hidden }), act: { place: () => true, travel: () => true }, peopleNear: () => [],
  });
  // (the sim's clock: a tick a frame, and as many more as a test asks for)
  const clock = () => { game.simTick++; requestAnimationFrame(clock); };
  requestAnimationFrame(clock);
  window.__stand = { game, granted, fault: false, emit: emitGameEvent, tick: (n) => { game.simTick += n; }, race: (on) => { raceOn = on; } };
`;

const SHAPES = {
  "a computer": { viewport: { width: 1280, height: 720 } },
  "a phone held sideways": { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true },
  "a phone held upright": { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
};

/** Open the page with the loops on and the first notes gone. */
async function openLoops(page: Page, search = "") {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.route("**/waterfront/main.js*", (route) => route.fulfill({ contentType: "text/javascript", body: standIn }));
  await page.goto("/waterfront/" + search);
  await page.waitForFunction(() => Boolean((window as any).__stand && (window as any).__fogLoops), null, { timeout: 60_000 });
  await page.evaluate(() => {
    const w = window as any;
    const frame = () => new Promise((done) => requestAnimationFrame(done));
    w.__frames = async (n: number) => { while (n-- > 0) await frame(); };
    /** The cards of the left column that show, with their words and what is cut off. */
    w.__cards = () => [...document.querySelectorAll<HTMLElement>("#loops-hud .loops-col > *")]
      .filter((n) => !["hud-notes", "flow-chain"].includes(n.id) && n.getClientRects().length > 0 && getComputedStyle(n).visibility !== "hidden")
      .map((n) => ({
        id: n.id, text: n.innerText.replace(/\s+/g, " ").trim(),
        cut: [...n.querySelectorAll<HTMLElement>("*")].filter((e) => !e.children.length && e.getClientRects().length && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== "visible").map((e) => e.textContent),
      }));
    /** Every note made since the last call (each one that shows is taken away, so that the next one comes). */
    w.__notes = async () => {
      const said: string[] = [], { notes } = w.__fogLoops;
      for (let i = 0; i < 80; i++) {
        await frame();
        const { showing, waiting } = notes.info();
        if (showing) { said.push(showing.title + " · " + showing.line); notes.dismiss(); } else if (!waiting && i > 3) break;
      }
      // (on a phone held sideways the cards come back once the last note has faded out)
      while (document.querySelector("#hud-notes .note.out")) await frame();
      return said;
    };
  });
  // (the modules start a few a frame)
  await page.evaluate(async () => { const w = window as any; await w.__frames(30); await w.__notes(); });
  return errors;
}

/** What a test does with the open page: read a card and the notes, let time pass, ask a module, put the cab somewhere. */
const handsOn = (page: Page) => ({
  card: (id: string) => page.evaluate(async (id) => { const w = window as any; await w.__frames(3); return w.__cards().find((c: { id: string }) => c.id === id) ?? null; }, id),
  notes: (): Promise<string[]> => page.evaluate(() => (window as any).__notes()),
  /** The card once it shows, or null when it does not within a minute and a quarter of the game's time. */
  shows: (id: string) => page.evaluate(async (id) => {
    const w = window as any, up = () => w.__cards().find((c: { id: string }) => c.id === id) ?? null;
    for (let k = 0; k < 11 && !up(); k++) { w.__stand.tick(420); await w.__frames(3); }
    return up();
  }, id),
  /** (the loops take at most ten seconds of the game's time a frame) */
  tick: (n: number) => page.evaluate(async (n) => { const w = window as any; for (; n > 0; n -= 420) { w.__stand.tick(Math.min(n, 420)); await w.__frames(3); } }, n),
  /** (and three frames, so that what it did is on the screen: a card's time counts only there) */
  call: (module: string, name: string, arg?: string) => page.evaluate(async ([m, f, a]) => { const w = window as any, out = w.__fogLoops.module(m)[f!](a); await w.__frames(3); return out; }, [module, name, arg] as const),
  carTo: (x: number, z: number) => page.evaluate(([x, z]) => { Object.assign((window as any).__stand.game.car, { x, z, speed: 0 }); }, [x, z] as const),
});

type AnyScreen = (typeof PHONE_SCREENS)[number];
/**
 * The count of the gnomes hit covers nothing in each of these screens, with each card of the loops in turn and with a message, Dax's words and the name of the
 * story's next chapter. (On a phone held sideways it lay on a mission's call, on one held upright on the money and the buttons: issue 948.)
 */
async function gnomeCount(page: Page, screens: readonly AnyScreen[], hold: (screen: AnyScreen) => Promise<unknown>) {
  await fullDriveScreen(page);
  const ids: string[] = await page.evaluate(async () => {
    const w = window as any, { CARDS } = await import("/waterfront/loops/front.mjs" as string), { createTally } = await import("/waterfront/silly/tally.js" as string);
    w.__tally = createTally(document);
    // (the call of a mission: this page has no missions)
    if (!document.getElementById("mission-offer")) document.querySelector("#loops-hud .loops-col[data-slot=left]")!.insertAdjacentHTML("beforeend", '<button id="mission-offer" type="button" class="lp-tap" data-calm="now" style="min-height:52px;pointer-events:auto" hidden></button>');
    document.getElementById("hud")!.insertAdjacentHTML("beforeend", '<button id="sticky-next" data-story="getaway">Next: Getaway driver</button>');
    document.getElementById("notice")!.textContent = "Pick up on North Point Street";
    document.getElementById("race-caption")!.innerHTML = "<small>BAY FM</small>Bay FM traffic. A hot pink Spider wants a race. Honk if you dare.";
    for (const n of document.querySelectorAll<HTMLElement>("#loops-hud .loops-col > *")) if (n.id !== "hud-notes") { n.hidden = true; if (n.id !== "flow-chain") n.replaceChildren("Getaway driver: lose the pie trucks"); }
    return ["", "notice", "race-caption", ...new Set((CARDS as { id: string }[]).map((c) => c.id).filter((id) => document.getElementById(id)))];
  });
  expect(ids).toContain("mission-offer");
  for (const screen of screens) {
    await hold(screen);
    for (const id of ids) {
      const at = await page.evaluate(async (id) => {
        const w = window as any, card = id ? document.getElementById(id)! : null;
        w.__tally.hide(); if (card) card.hidden = false;
        await w.__frames(3);
        w.__tally.show(1_234, 33_252);
        await w.__frames(2);
        for (const a of document.getAnimations()) a.finish();
        const b = document.getElementById("gnome-tally")!.getBoundingClientRect();
        return { top: b.top, bottom: b.bottom, words: w.__tally.shown() };
      }, id);
      const where = `${screen[0]} x ${screen[1]}, ${id || "no card"}`;
      expect(at.words, where).toBe("1,234 of 33,252 gnomes hit");
      expect((await misplaced(page, screen, "#gnome-tally, #loops-hud .loops-col > :not(#hud-notes), #notice, #race-caption, #sticky-next")).filter((w) => w.includes("#gnome-tally")), where).toEqual([]);
      if (id === "mission-offer") await page.locator("#mission-offer").click({ trial: true, timeout: 3_000 }); // (the call can be pressed all the while)
      // (at the top: over the cars ahead, never among them)
      expect(at.bottom - screen[2], where).toBeLessThan(Math.max(120, screen[1] * 0.33));
      await page.evaluate((id) => { if (id) document.getElementById(id)!.hidden = true; }, id);
    }
  }
}
test("the count of gnomes hit covers nothing in the windows of a computer", async ({ page }) => {
  const errors = await openLoops(page);
  await gnomeCount(page, [[1920, 1080, 0, 0, 0, 0], [1280, 720, 0, 0, 0, 0], [1160, 700, 0, 0, 0, 0], [1000, 620, 0, 0, 0, 0], [900, 700, 0, 0, 0, 0]] as unknown as readonly AnyScreen[], (s) => page.setViewportSize({ width: s[0], height: s[1] }));
  expect(errors).toEqual([]);
});
for (const [name, screens] of [["seven phones", PHONE_SCREENS], ["five tablets", TABLET_SCREENS]] as const) {
  test.describe(name, () => {
    test.use({ viewport: { width: screens[0]![0], height: screens[0]![1] }, isMobile: true, hasTouch: true });
    test(`the count of gnomes hit covers nothing on ${name}`, async ({ page }) => {
      const errors = await openLoops(page);
      await gnomeCount(page, screens, await phoneHolder(page));
      expect(errors).toEqual([]);
    });
  });
}

for (const [shape, use] of Object.entries(SHAPES)) {
  test.describe(shape, () => {
    test.use(use);

    test("one card of the loops shows at a time, in the order of the list", async ({ page }) => {
      const errors = await openLoops(page);
      const got = await page.evaluate(async () => {
        const w = window as any, { CARDS } = await import("/waterfront/loops/front.mjs" as string);
        type Card = { id: string; with?: string; on?: boolean };
        const nodes = [...document.querySelectorAll<HTMLElement>("#loops-hud .loops-col > *")].filter((n) => !["hud-notes", "flow-chain"].includes(n.id));
        // (no cable car here, so no card of its grip, and no challenge markers)
        const want = (CARDS as Card[]).filter((c) => document.getElementById(c.id)), lastGame = want.map((c) => Boolean(c.on)).lastIndexOf(true);
        for (const n of nodes) { n.hidden = true; if (!n.textContent?.trim()) n.append("x"); }
        const order: string[] = [];
        for (let i = 0; i < want.length; i++) {
          // (all that are left have something to say: one at a time shows, and then it goes)
          for (const c of want.slice(i)) { const n = document.getElementById(c.id)!; n.hidden = false; if (c.with) n.classList.add(c.with); }
          await w.__frames(3);
          order.push(w.__cards().map((c: { id: string }) => c.id).join("+"));
          const c = want[i]!, n = document.getElementById(c.id)!;
          if (c.with) n.classList.remove(c.with);
          if (!want.slice(i + 1).some((k) => k.id === c.id)) n.hidden = true;
          await w.__frames(3);
          // (the last thing that the player took up is over: a quiet minute, in which nothing of the city offers itself)
          if (i === lastGame) for (let k = 0; k < 9; k++) { w.__stand.tick(420); await w.__frames(3); }
        }
        return { order, want: want.map((c) => c.id) };
      });
      expect(got.want.length).toBeGreaterThan(12);
      expect(got.order).toEqual(got.want);
      expect(errors).toEqual([]);
    });

    // (The list after a race, "What next?", stands where the left column is, and it stays until it is answered. The line of a gig
    // lay on its first rows, just when the race had paid that gig; the story's "Next: Getaway driver" lay on its last ones.)
    test("after a race the cards, the notes and the story's next line wait until the list is closed", async ({ page }) => {
      const errors = await openLoops(page), list = page.locator("#race-end-choice"), note = page.locator("#hud-notes .note:not(.out)"), next = page.locator("#sticky-next");
      const cards = () => page.evaluate(async () => { const w = window as any; await w.__frames(3); return w.__cards().map((c: { id: string }) => c.id); });
      await page.evaluate(() => {
        const n = document.getElementById("viewer-card")!; n.replaceChildren("An offer"); n.hidden = false;
        document.getElementById("hud")!.insertAdjacentHTML("beforeend", '<button id="sticky-next" data-story="getaway">Next: Getaway driver</button>');
      });
      expect(await cards()).toEqual(["viewer-card"]);
      await expect(next).toBeVisible();
      await page.evaluate(async () => {
        const { attachRaceEnd } = await import("/waterfront/race-end/view.js" as string), w = window as any;
        w.__end = attachRaceEnd({ parent: document.getElementById("hud") });
        w.__end.offer({ key: "race 1", stays: true, choices: ["Next race", "Race again"].map((label, i) => ({ id: "c" + i, group: "next", label, note: "Level 7", run() {} })) });
        w.__fogLoops.notes.note({ title: "Gig done", line: "Win a race" });
      });
      await expect(list).toBeVisible();
      expect({ cards: await cards(), note: await note.isVisible(), next: await next.isVisible() }).toEqual({ cards: [], note: false, next: false }); // (asked once: a note goes by itself)
      await page.evaluate(() => (window as any).__end.press("Escape"));
      await expect(list).toHaveCount(0);
      await expect(note).toBeVisible(); // (nothing is lost: the note first, then the card)
      expect(await page.evaluate(() => (window as any).__notes())).toEqual(["Gig done \u00b7 Win a race"]);
      expect(await cards()).toEqual(["viewer-card"]);
      await expect(next).toBeVisible();
      // (the tip for the next time, "Press T for more races", stands between the money and the column of the cards; it is for a keyboard or a controller, so not on a phone)
      const lines = await page.evaluate(() => [".shift-meter", "#race-end-tip", '#loops-hud .loops-col[data-slot="left"]'].map((q) => {
        const box = document.querySelector(q)?.getBoundingClientRect(); return box ? [Math.round(box.top), Math.round(box.bottom)] as const : null; }));
      if (shape === "a computer") { expect(lines[1]![0]).toBeGreaterThanOrEqual(lines[0]![1]); expect(lines[1]![1]).toBeLessThanOrEqual(lines[2]![0]); }
      // (the box of a gun in hand stands at the tip's place: the tip goes)
      if (shape === "a computer") { await page.evaluate(() => document.body.classList.add("gun-out")); await expect(page.locator("#race-end-tip")).toBeHidden(); await page.evaluate(() => document.body.classList.remove("gun-out")); }
      expect(errors).toEqual([]);
    });

    // (Seen by a robot: with a rider booked "Getaway driver" lay for eight seconds on the money and the career star. The owner wants his money on the screen all the time.)
    test("with a rider on the way or aboard a card stands beneath the money, not over it", async ({ page }) => {
      const errors = await openLoops(page);
      const [money, card] = await page.evaluate(async () => {
        document.body.classList.add("drive-hud"); // (what the game sets for a fare or a shift: sticky/index.js)
        const card = document.getElementById("request-card")!; card.replaceChildren("Could we go by the water?"); card.hidden = false; card.dataset.calm = "now"; // (as while the rider says it; a mission's offer has the same place)
        await (window as any).__frames(3);
        return [".shift-meter", "#request-card"].map((q) => {
          const n = document.querySelector<HTMLElement>(q)!, { left, top, right, bottom } = n.getBoundingClientRect();
          return { shown: n.checkVisibility({ visibilityProperty: true }), left, top, right, bottom };
        });
      });
      expect([money!.shown, card!.shown]).toEqual([true, true]);
      expect(card!.left < money!.right && card!.right > money!.left && card!.top < money!.bottom && card!.bottom > money!.top, JSON.stringify([money, card])).toBe(false);
      expect(errors).toEqual([]);
    });

    test("the menu opens above a note and the cards", async ({ page }) => {
      const errors = await openLoops(page);
      await page.evaluate(async () => {
        const w = window as any;
        w.__fogLoops.notes.note({ title: "Relic found", line: "7 of 50", kind: "relic", priority: 2 });
        await w.__frames(3);
      });
      await expect(page.locator("#hud-notes")).toContainText("Relic found");
      await page.evaluate(async () => { document.getElementById("options")!.hidden = false; await (window as any).__frames(3); });
      expect(await paintedOver(page, "#options")).toEqual([]);
      await expect(page.locator("#hud-notes")).toContainText("Relic found");
      // (a race takes the screen: nothing of the street stands on the dark screen before the grid)
      await page.evaluate(async () => { const w = window as any; document.getElementById("options")!.hidden = true; w.__stand.race(true); await w.__frames(3); });
      await expect(page.locator("#hud-notes")).not.toContainText("Relic found");
      expect(errors).toEqual([]);
    });

    test("the Career panel: every page is short, and names no key on a phone", async ({ page }) => {
      const errors = await openLoops(page), phone = shape !== "a computer";
      await page.evaluate(async () => {
        const w = window as any;
        for (let i = 0; i < 9; i++) w.__stand.emit("fare", { cents: 2450 + i * 100, metres: 900 + i * 200, mode: "drive", tripId: "t" + i });
        w.__stand.emit("race", { won: true, place: 1, of: 8, course: "marina", metres: 2000 });
        await w.__frames(3);
        w.__fogLoops.panel.open();
        await w.__frames(2);
      });
      const pages: string[] = await page.evaluate(() => (window as any).__fogLoops.module("career").info().page.pages);
      expect(pages.length).toBeGreaterThan(12);
      for (const id of pages) {
        const seen = await page.evaluate(async (id) => {
          const w = window as any;
          w.__fogLoops.panel.open(id);
          await w.__frames(2);
          const body = document.querySelector<HTMLElement>("#career-panel .cp-body")!;
          return { words: body.innerText.match(/\S+/g)?.length ?? 0, wide: body.scrollWidth > body.clientWidth + 1, text: body.innerText.replace(/\s+/g, " ") };
        }, id);
        expect(seen.words, id + ": " + seen.text).toBeLessThan(110);
        expect(seen.wide, id + " is wider than the panel").toBe(false);
        if (phone) expect(seen.text, id).not.toMatch(/\b(?:press|hold|key) [A-Z]\b|\b[A-Z] · /i);
      }
      expect(errors).toEqual([]);
    });

    // (a happening, the owner of a lost item: waterfront/loops/offer.mjs)
    for (const [what, module, start, id] of [["a happening", "happenings", ["startNow", "driveby"], "hap-card"], ["a lost item", "lostfound", ["leave", "napkin-deck"], "lost-line"]] as const) {
      test(what + " far away makes an offer for a few seconds, then its card goes until the player wants it", async ({ page }) => {
        const errors = await openLoops(page), { card, notes, tick, call, carTo } = handsOn(page);
        // the map's waypoint
        await page.evaluate(() => {
          const w = window as any;
          w.__way = null;
          w.__fogPlayground = { setWaypoint: (p: { x: number; z: number }) => (w.__way = { x: p.x, z: p.z }), waypoint: () => w.__way, clearWaypoint: () => { w.__way = null; } };
        });
        const clearWay = () => page.evaluate(() => { (window as any).__way = null; });
        await call(module, start[0], start[1]);
        await notes();
        const info = await call(module, "info"), place = info.live ?? info.carried;
        const lasts = async () => { const now = await call(module, "info"); return now.live ? now.live.state === "live" : Boolean(now.carried); };

        await tick(420); // (its story, or "Left behind", comes first)
        const offer = await card(id);
        expect(offer.text, "what it pays, and the way").toMatch(/\+\$\d.*\bGo\b/);
        expect(offer.text, "no clock").not.toMatch(/\d:\d\d/);
        expect(offer.cut).toEqual([]);
        await tick(900);
        expect(await card(id), "the offer is over").toBeNull();
        expect(await lasts(), "the thing itself goes on").toBe(true);

        await carTo(place.x + 200, place.z);
        await notes(); // (what else is on that street: a delivery's light)
        expect((await card(id))?.text, "near: how far, and the way").toMatch(/\d (?:ft|mi)\b.*\bGo\b/);
        await carTo(place.x + 900, place.z);
        expect(await card(id), "away again").toBeNull();

        await carTo(place.x + 200, place.z);
        await card(id);
        if (shape === "a computer") await page.locator("#" + id).click(); else await page.locator("#" + id).tap();
        expect(await page.evaluate(() => (window as any).__way), "a tap sets the waypoint").not.toBeNull();
        await carTo(place.x + 900, place.z);
        await tick(1300);
        const taken = await card(id);
        expect(taken?.text, "taken: it stays, with the clock").toMatch(/\d:\d\d/);
        expect(taken.text, "(the way is on the waypoint's own line)").not.toMatch(/\bGo\b|\d (?:ft|mi)\b/);
        await clearWay();
        await tick(30);
        expect(await card(id), "the player let it go").toBeNull();
        expect(await lasts()).toBe(true);
        expect(errors).toEqual([]);
      });
    }

    test("each thing is told once: on its card, or in a note while the card cannot show", async ({ page }) => {
      const errors = await openLoops(page), phone = shape !== "a computer";
      const { card, shows, notes, tick, call, carTo } = handsOn(page);

      await test.step("a happening", async () => {
        const h = await call("happenings", "startNow", "driveby");
        let c = await card("hap-card");
        expect(c.text).toContain(h.title);
        if (!phone) expect(c.text, "its story").toContain(".");
        expect((await notes()).filter((n) => n.includes(h.title))).toEqual([]);
        await tick(420);
        c = await card("hap-card");
        if (!phone) expect(c.text).toContain("Get there");
        await notes();
        await carTo(h.x, h.z);
        c = await card("hap-card");
        expect(c.text, "made it: the pay").toMatch(/\+\$\d/);
        expect((await notes()).filter((n) => /made it/i.test(n))).toEqual([]);
        await tick(420);
      });
      await test.step("a slow zone says how slow", async () => {
        const h = await call("happenings", "startNow", "slow");
        await carTo(h.zone.start[0], h.zone.start[1]);
        await tick(420);
        const c = await card("hap-card");
        expect(c.text).toMatch(/under 15/i);
        expect(c.cut).toEqual([]);
        await tick(600); for (let i = 0; i < 40 && await card("hap-card"); i++) await tick(600);
      });
      await test.step("a lost item", async () => {
        await notes();
        await call("lostfound", "leave", "vibe-ring");
        expect(await card("lost-line"), "a minute's rest after the slow zone").toBeNull();
        let c = await shows("lost-line");
        expect(c.text).toContain("Left behind: Smart ring");
        await call("lostfound", "keep");
        c = await card("lost-line");
        expect(c.text).toContain("on your shelf");
        expect((await notes()).filter((n) => n.includes("Smart ring")), "in no note, the first time either").toEqual([]);
        await tick(420);
        await call("lostfound", "leave", "napkin-deck");
        expect(await card("lost-line"), "a minute's rest after that one").toBeNull();
        c = await shows("lost-line");
        expect(c.text).toContain("Left behind: Napkin pitch deck");
        expect(c.cut).toEqual([]);
        expect((await notes()).filter((n) => n.includes("Napkin"))).toEqual([]);
        // a fare's calm screen hides the line: a note says it when the calm is over
        await page.evaluate(() => document.body.classList.add("drive-hud"));
        expect(await card("lost-line")).toBeNull();
        await call("lostfound", "keep");
        await page.evaluate(() => (window as any).__frames(3));
        await tick(420);
        expect((await notes()).filter((n) => n.includes("Napkin")), "not in the calm").toEqual([]);
        await page.evaluate(() => document.body.classList.remove("drive-hud"));
        await expect.poll(async () => (await notes()).filter((n) => n.includes("Napkin")).length, { timeout: 20_000 }).toBe(1);
      });
      expect(errors).toEqual([]);
    });
  });
}

test.describe("phones of every size", () => {
  test.use(SHAPES["a phone held upright"]);

  test("no card and no note is under the notch, past an edge or on the game's own buttons", async ({ page }) => {
    const errors = await openLoops(page), hold = await phoneHolder(page), wrong: string[] = [];
    await fullDriveScreen(page);
    const cards = await page.evaluate(() => {
      // (the longest a line gets: a rider, a place and what it pays)
      const list = [...document.querySelectorAll<HTMLElement>("#loops-hud .loops-col > *")].filter((n) => n.id !== "hud-notes");
      for (const n of list) if (!n.textContent?.trim()) n.append("Dolores leaves the napkin deck at the Ferry Building, +$30");
      return list.map((n) => n.id);
    });
    expect(cards.length).toBeGreaterThan(6);
    for (const screen of PHONE_SCREENS) {
      await hold(screen);
      for (const id of cards) {
        await page.evaluate(async ([id, cards]) => {
          for (const other of cards) document.getElementById(other)!.hidden = other !== id;
          await (window as any).__frames(2);
        }, [id, cards] as const);
        wrong.push(...await misplaced(page, screen, "#loops-hud .loops-col > *"));
      }
      await page.evaluate(async (cards) => {
        const w = window as any;
        for (const id of cards) document.getElementById(id)!.hidden = true;
        w.__fogLoops.notes.note({ title: "Curb-scrape silver paint is yours", line: "In the garage", label: "New rank 4 · Hill starter", kind: "rank", priority: 2 });
        await w.__frames(3);
        await Promise.all(document.querySelector("#hud-notes .note")!.getAnimations().map((slide) => slide.finished));
      }, cards);
      wrong.push(...await misplaced(page, screen, "#hud-notes .note"));
      await page.evaluate(() => (window as any).__notes());
    }
    expect([...new Set(wrong)]).toEqual([]);
    expect(errors).toEqual([]);
  });

  // (The name of the story's next chapter and the points of a chain have the same place at the right edge. On each other, neither could be read.)
  test("the points of a chain and the name of the next chapter never lie on each other", async ({ page }) => {
    const errors = await openLoops(page), hold = await phoneHolder(page), next = page.locator("#sticky-next"), chain = page.locator("#flow-chain"), wrong: string[] = [];
    await fullDriveScreen(page);
    await page.evaluate(async () => {
      const { STICKY_CSS } = await import("/waterfront/sticky/index.js" as string);
      document.head.append(Object.assign(document.createElement("style"), { textContent: STICKY_CSS }));
      document.body.insertAdjacentHTML("beforeend", '<div id="sticky-layer"><button id="sticky-next" type="button">\u25b8 <b>Runaway robotaxi</b></button></div>');
      document.querySelector("#flow-chain .fl-mult")!.textContent = "\u00d74";
      document.querySelector("#flow-chain .fl-pts b")!.textContent = "2,150";
      document.querySelector("#flow-chain .fl-msg b")!.textContent = "Chain lost";
      document.querySelector("#flow-chain .fl-msg span")!.textContent = "2,150 pts gone";
    });
    for (const screen of [...PHONE_SCREENS, ...TABLET_SCREENS]) {
      await hold(screen);
      for (const state of ["", "live", "bust"]) {
        await page.evaluate(async (state) => { const node = document.getElementById("flow-chain")!; node.hidden = !state; node.dataset.state = state; await (window as any).__frames(2); }, state);
        await (state ? expect(chain) : expect(next)).toBeVisible();
        wrong.push(...(await misplaced(page, screen, "#flow-chain, #sticky-next")).map((what) => `${what}, chain ${state || "over"}`));
      }
    }
    expect([...new Set(wrong)]).toEqual([]);
    expect(errors).toEqual([]);
  });

  // (A story voice that is heard shows its speaker's name and no words: race/index.js. An offer went away for it each time, and the
  // controller's X found none.)
  test("a voice that is only heard takes no offer away, and its name lies on none", async ({ page }) => {
    const errors = await openLoops(page), hold = await phoneHolder(page);
    // (any offer: the one of a lookout, as wide as a card can be)
    await page.evaluate(() => { const n = document.getElementById("viewer-card")!; n.replaceChildren("An offer"); n.style.cssText = "width:270px;height:55px;box-sizing:border-box"; n.hidden = false; });
    const says = (words: string | null) => page.evaluate(async (words) => {
      const w = window as any, box = document.getElementById("race-caption")!;
      box.hidden = words === null;
      box.className = "narrator" + (words ? "" : " name-only");
      box.replaceChildren(Object.assign(document.createElement("small"), { textContent: "BAY FM" }), words ?? "");
      await w.__frames(3);
      return w.__cards().map((c: { id: string }) => c.id);
    }, words);
    for (const screen of PHONE_SCREENS) {
      await hold(screen);
      const at = `${screen[0]} × ${screen[1]}`;
      expect(await says(null), at).toEqual(["viewer-card"]);
      expect(await says(""), at + ", a name").toEqual(["viewer-card"]);
      await expect(page.locator("#race-caption")).toBeVisible();
      expect(await misplaced(page, screen, "#viewer-card, #race-caption"), at).toEqual([]);
      expect(await says("Dax wants his money back."), at + ", words").toEqual([]);
    }
    expect(errors).toEqual([]);
  });

  test("no card and no note cuts its words off", async ({ page }) => {
    const errors = await openLoops(page), hold = await phoneHolder(page), cut: string[] = [];
    await fullDriveScreen(page);
    for (const screen of PHONE_SCREENS) {
      await hold(screen);
      cut.push(...await page.evaluate(async () => {
        const load = (file: string) => import("/waterfront/" + file as string), out: string[] = [];
        const [lost, { ITEMS }, happening, { KINDS, fill }, grip, { cueText }, regular, { CAST }, { TUNE, chunks }, { RELICS }] = await Promise.all(["lost-found/card.js", "lost-found/items.mjs", "happenings/card.js", "happenings/kinds.mjs",
          "gripman/card.js", "gripman/text.mjs", "regulars/card.js", "regulars/cast.mjs", "regulars/rules.mjs", "relics/relics.mjs"].map(load));
        // (a left column of the test's own: the loops write in the real one)
        const real = document.getElementById("loops-hud")!, layer = real.cloneNode() as HTMLElement, column = real.querySelector("[data-slot=left]")!.cloneNode() as HTMLElement;
        layer.className = ""; layer.hidden = false; layer.append(column); real.style.display = "none"; document.body.append(layer);
        const look = (card: HTMLElement) => {
          column.replaceChildren(card); card.hidden = false;
          if (!card.offsetHeight) out.push(`#${card.id} does not show at ${innerWidth} × ${innerHeight}`);
          for (const e of card.querySelectorAll<HTMLElement>("*")) if (e.getClientRects().length && getComputedStyle(e).overflowX !== "visible" && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 2)) out.push(`#${card.id} at ${innerWidth} × ${innerHeight}: ${e.textContent}`);
        };
        let n = 0;
        for (const item of ITEMS) for (const view of [{ away: 1200 }, { news: true }, { left: 900 }, { state: "kept" }]) {
          const card = lost.createCard();
          card.frame({ state: "carry", item, ...view, c: { n: ++n, left: 18000, cents: 1900, ...view } });
          look(card.node);
        }
        for (const kind of ["driveby", "slow", "photo", "hotspot", "rush"]) for (const [title] of KINDS[kind].lines) {
          const card = happening.createCard();
          card.frame({ n: ++n, kind, state: "live", title: fill(title, { sight: "Golden Gate Bridge", challenge: "Waterfront postcards" }), left: 9000, cents: 3000, x: 0, z: 0, r: 300 }, { car: { x: 1300, z: 0, speed: 0 } });
          look(card.node);
        }
        for (const [kind, cues] of [["stop", ["", "now", "coast", "short", "board", "ready"]], ["letgo", ["", "now", "coast", "short", "late"]], ["bell", ["", "ring"]]] as const) for (const cue of cues) {
          const card = grip.createCard();
          card.show(cueText({ goal: { kind, name: "North Point St", need: 300, boarded: 0, on: 12, off: 8 }, d: 80, cue }, { to: 2000, s: 0 }, { touch: true }), { lever: true });
          look(card.node);
        }
        const rider = regular.createCard(), rides: any[] = CAST.flatMap((r: any) => r.rides), says = (words: any) => rider.show({ name: "", tone: "gold", shape: "hex", glyph: "?", sub: "", answers: null, share: 1, ...words }, ++n);
        for (const ride of rides) {
          for (const line of chunks(ride.ask, matchMedia(regular.NARROW).matches ? TUNE.narrow : TUNE.wide)) { says({ mode: "line", text: line }); look(rider.node); }
          says({ mode: "ask", text: ride.ask, answers: ride.answers.map((a: any) => a.text) }); look(rider.node);
        }
        // the deliveries and the mixer: one short line each, in a strip that is never higher than the first one's 55 px
        const [cold, { RUNS, CEO_CALLS, EVENTS, bumpLine, endRun, eventLine, orderLine, startRun }, mixer, { ENDS, PITCHES }] = await Promise.all(["cold-chain/card.js", "cold-chain/runs.mjs", "mixer/card.js", "mixer/lines.mjs"].map(load));
        const crate = cold.createCard(), party = mixer.createCard();
        const strip = (card: HTMLElement, line: string) => {
          look(card);
          if (card.offsetHeight > (innerWidth > 700 ? 55 : 64)) out.push(`#${card.id} is ${card.offsetHeight} px high at ${innerWidth} × ${innerHeight}: "${line}"`);
          const words = card.innerText.replace(/[^\p{L}\s]/gu, " ").match(/\p{L}{2,}/gu) ?? [];
          if (words.length > 9) out.push(`#${card.id} says ${words.length} words: "${card.innerText}"`);
        };
        for (const r of Object.values(RUNS) as any[]) {
          const orders = new Set<string>([r.go, bumpLine("landing", 12.4), "To the car: 60 s", ...CEO_CALLS.map((call: string) => `CEO: “${call}”`), ...EVENTS[r.id].flat().map(([words, heat]: [string, number]) => eventLine(r.id, words, heat))]);
          for (let t = 15; t < 105; t++) for (const rate of [-20, 0, 20]) for (const speed of [0, 25]) orders.add(orderLine(r.id, t, rate, speed));
          const ends = [100, 80, 60, 0].map((share) => { const s = startRun(r.id); s.ticks = 6000; s.good = 60 * share; s.utilSum = 600000; return endRun(s, { delivered: true }); });
          ends.push(endRun(startRun(r.id), { why: "ruined" })); // (the only end without pay that has a last word)
          const views = [{ state: "offer", line: r.card, meta: "up to $90", button: r.button },
            ...[...orders].map((line) => ({ state: "run", temp: "221°F", arrow: "▲▲", line, clock: "+9:59", late: true, scale: { key: r.id, stops: [[0, 1, "#96f3d1"]] }, needle: .5 })),
            ...ends.map((e) => ({ state: "over", temp: e.grade ?? "–", line: e.line, clock: e.cents ? "+$90" : "No pay" }))];
          for (const view of views) { crate.frame({ tone: "#fff", label: "", meta: "", ...view }); strip(crate.node, view.line); }
        }
        const night = { touch: true, left: 93, cornersLeft: 3, pitch: null, line: "", cents: 0, paid: false };
        for (const view of [{ state: "offer" }, { state: "far" }, ...["unseen", "looking", "spotted"].map((status) => ({ state: "run", status })), { state: "run", status: "cornered", pitch: { line: PITCHES[0], share: .4 } },
          ...(Object.values(ENDS).flat() as string[]).map((line) => ({ state: "over", line, cents: 8000, paid: true }))]) { party.frame({ ...night, ...view }); strip(party.node, party.info().line); }
        party.dispose();
        // a mission's offer, with a name and a goal as long as a mission may have them (missions/table.mjs LIMITS)
        const [missions, { MISSIONS, LIMITS }] = await Promise.all(["missions/hud.js", "missions/table.mjs"].map(load)), play = missions.createHud({ act: {} });
        const long = (words: string, most: number) => { while (words.length > most) words = words.slice(0, words.lastIndexOf(" ")); return words; };
        for (const row of [...MISSIONS, { ...MISSIONS[0], name: long("Skateboard down the hill", LIMITS.name), goal: long("Take the gold to the old pier now", LIMITS.goal) }]) { play.offer({ row, text: row.goal }); strip(play.nodes.offer, row.goal); }
        for (const node of [play.nodes.layer, play.nodes.card, play.nodes.sheet]) node.remove();
        const note = document.createElement("div"), noteLayer = document.getElementById("hud-notes")!;
        noteLayer.id = ""; note.id = "hud-notes"; note.innerHTML = '<div class="note"><i class="glyph">R</i><div><small></small><b></b><span>It still works.</span></div></div>';
        for (const { name } of RELICS) { note.querySelector("small")!.textContent = "Relic · 12 of 50 · +$250"; note.querySelector("b")!.textContent = name; look(note); }
        note.remove(); noteLayer.id = "hud-notes"; layer.remove(); real.style.display = "";
        return out;
      }));
    }
    expect([...new Set(cut)]).toEqual([]);
    expect(errors).toEqual([]);
  });

  test("a guest at the mixer: the pitch shows whole, clear of the edges and the Menu, over the walking controls", async ({ page }) => {
    const errors = await openLoops(page), hold = await phoneHolder(page), wrong: string[] = [];
    await fullDriveScreen(page);
    await onFootScreen(page);
    await page.evaluate(async () => {
      const load = (file: string) => import("/waterfront/" + file as string);
      const [{ createCard }, { PITCHES }] = await Promise.all(["mixer/card.js", "mixer/lines.mjs"].map(load));
      const line = PITCHES.reduce((a: string, b: string) => (b.length > a.length ? b : a));
      createCard().frame({ state: "run", touch: true, left: 88, status: "cornered", cornersLeft: 2, pitch: { line, share: .4 }, line: "", cents: 0, paid: false });
    });
    for (const screen of PHONE_SCREENS) {
      await hold(screen);
      wrong.push(...await misplaced(page, screen, "#mixer-hold .mh-in"));
      // (the player stands and listens: the walking controls are away, the Menu is not)
      const left = await page.evaluate((controls) => [...document.querySelectorAll<HTMLElement>(controls)].filter((n) => n.checkVisibility({ checkVisibilityCSS: true })).map((n) => n.id || n.className), PHONE_CONTROLS);
      for (const id of ["touch-interact", "jump"]) if (left.includes(id)) wrong.push(`#${id} shows under a guest at ${screen[0]} × ${screen[1]}`);
      if (!left.includes("menu")) wrong.push(`no Menu at ${screen[0]} × ${screen[1]}`);
    }
    expect([...new Set(wrong)]).toEqual([]);
    expect(errors).toEqual([]);
  });
});

// (A part of the loops that fails three times is switched off for the session. When the missions went that way, what they had begun
// stayed for good: the car stood under a start card that nobody took away, no race and no rider came, and the list after a race
// waited for the last card of the story.)
test("missions that are switched off after errors of their own hold nothing back", async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem("fogcity.story.v1", JSON.stringify({ tries: {}, won: { getaway: true, robotaxi: true, bomb: true, heist: true, "robot-night": true } })); });
  /** What the rest of the game hears when it asks the missions, and which of their cards are on the screen. */
  const held = () => page.evaluate(async () => {
    const w = window as any;
    await w.__frames(8);
    const m = w.__fogMissions, cards = ["mission-hud", "mission-card", "mission-result", "mission-offer", "story-end"].filter((id) => document.getElementById(id)?.getClientRects().length);
    return { mission: m?.live?.() ?? null, carHeld: Boolean(m?.holds?.()), ending: Boolean(m?.story.ending()), cards };
  });
  const free = { mission: null, carHeld: false, ending: false, cards: [] };

  // The start card of a mission is up.
  const errors = await openLoops(page, "?with=missions");
  expect(await page.evaluate(() => {
    const w = window as any, at = w.__fogMissions.list().find((m: { id: string }) => m.id === "getaway").spots[0];
    Object.assign(w.__stand.game.car, { x: at.x, z: at.z, heading: at.heading, speed: 0 });
    return w.__fogMissions.play("getaway");
  })).toBe(true);
  expect(await held()).toMatchObject({ mission: "getaway", carHeld: true });
  await page.evaluate(() => { (window as any).__stand.fault = true; });
  expect(await held(), "a mission was on").toEqual(free);
  // (nor does a key begin one that nobody plays on)
  await page.keyboard.press("y");
  expect(await held(), "key Y").toEqual(free);
  expect(await page.evaluate(() => (document.getElementById("menu-story") as HTMLElement | null)?.hidden ?? true), "the Menu's button of the story").toBe(true);

  // The story is won: its last card waits until the picture of the finish has gone. Or it is won once the missions are off.
  const win = () => page.evaluate(() => { document.body.classList.add("finish-show"); (window as any).__stand.emit("race", { won: true, place: 1, of: 8, course: "marina", metres: 2000, rematch: "dax" }); });
  const fail = () => page.evaluate(() => { (window as any).__stand.fault = true; });
  for (const [when, first, then] of [["before", win, fail], ["after", fail, win]] as const) {
    errors.push(...await openLoops(page, "?with=missions"));
    await first();
    expect(await held()).toEqual(when === "before" ? { ...free, ending: true } : free);
    await then();
    expect(await held(), "won " + when).toEqual(free);
    await page.evaluate(() => { document.body.classList.remove("finish-show"); });
    expect(await held(), "no card comes any more").toEqual(free);
    expect(await page.evaluate(() => (window as any).__stand.granted), "the car that the player won is given all the same").toContain("car dax-spider story");
  }
  expect(errors).toEqual([]);
});

// (The last race of the story ends at its own ring, and that ring began it again by itself: once the last card had gone, or once the player
// sat in the car that they had won, for it is put down beside theirs.)
test("after the last card of the story the last race does not begin again by itself", async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem("fogcity.story.v1", JSON.stringify({ tries: {}, won: { getaway: true, robotaxi: true, bomb: true, heist: true, "robot-night": true } })); });
  const errors: string[] = [];
  for (const button of ["Drive his car", "Drive on"]) {
    errors.push(...await openLoops(page, "?with=missions"));
    const began = await page.evaluate(async (button) => {
      const w = window as any, { car } = w.__stand.game, began: string[] = [];
      const ring = w.__fogMissions.list().find((m: { id: string }) => m.id === "last-race").spots[0];
      w.__fogPlayground = { travel: (_: unknown, name: string) => { began.push(name); return true; } };
      /** So far from the ring, 8 m a step: no jump, for a ring that the player is put down in begins nothing anyway. */
      const to = async (metres: number) => { for (let left; Math.abs(left = ring.x + metres - car.x) > 0.01;) { car.x += Math.sign(left) * Math.min(8, Math.abs(left)); await w.__frames(2); } await w.__frames(4); };
      // (the race has the car, and is won some metres from its ring, or in it)
      Object.assign(car, { x: ring.x + 60, z: ring.z, speed: 0 }); await w.__frames(5);
      w.__stand.race(true); await to(button === "Drive on" ? 3 : 11);
      w.__stand.race(false); w.__stand.emit("race", { won: true, place: 1, of: 2, course: "hills", metres: 2800, rematch: "dax" });
      const card = () => document.querySelector<HTMLElement>("div#story-end");
      for (let i = 0; i < 200 && !card(); i++) { w.__stand.tick(10); await w.__frames(1); }
      // (his car stands beside the player's, in the ring, and a moment after the press they sit in it)
      w.fogCityProgress.drive = async () => { await w.__frames(20); await to(4); return true; };
      [...card()!.querySelectorAll("button")].find((b) => b.textContent!.startsWith(button))!.click();
      for (let i = 0; i < 90; i++) { w.__stand.tick(5); await w.__frames(1); }
      const itself = began.length;
      // (who leaves the ring and comes back to it wants the race)
      await to(30); await to(3); w.__stand.tick(30); await w.__frames(10);
      return { itself, back: began.slice(itself) };
    }, button);
    expect.soft(began, button).toEqual({ itself: 0, back: ["The last race"] });
  }
  expect(errors).toEqual([]);
});

// (The ring of the first mission stands where the first race ends. A car that waited there for its booked rider, or rolled to them through it,
// began the mission, and the ride was gone, while the screen said "Passenger boarding, stay stopped".)
test("no mission begins by itself while the car is near its booked rider", async ({ page }) => {
  const errors = await openLoops(page, "?with=missions");
  const began = await page.evaluate(async () => {
    const w = window as any, { game } = w.__stand, { car } = game, began: Record<string, string | null> = {};
    const ring = w.__fogMissions.list().find((m: { id: string }) => m.id === "getaway").spots[0];
    /** So far from the ring, 8 m a step: no jump, for a ring that the player is put down in begins nothing anyway. */
    const to = async (metres: number) => { for (let left; Math.abs(left = ring.x + metres - car.x) > 0.01;) { car.x += Math.sign(left) * Math.min(8, Math.abs(left)); await w.__frames(2); } await w.__frames(4); };
    Object.assign(car, { x: ring.x + 40, z: ring.z, heading: ring.heading, speed: 2 }); await w.__frames(5);
    game.fare = { phase: "pickup" };
    for (const [name, metres] of [["gets in", 3], ["ahead", 50], ["just passed", -25], ["a block away", 90]] as [string, number][]) {
      game.rider = { x: ring.x, z: ring.z + metres };
      await to(2); w.__stand.tick(60); await w.__frames(8);
      began[name] = w.__fogMissions.live() ?? null;
      await to(40);
    }
    return began;
  });
  // (a rider farther away holds nobody: whoever comes to a ring on the way to them wants its mission)
  expect(began).toEqual({ "gets in": null, ahead: null, "just passed": null, "a block away": "getaway" });
  expect(errors).toEqual([]);
});
