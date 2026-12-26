import { expect, test, type Page } from "@playwright/test";
import { fullDriveScreen, misplaced, PHONE_CONTROLS, PHONE_SCREENS, phoneHolder, type PhoneScreen } from "./phone-screens.ts";

// The bump meter of a taxi ride (issue 585, waterfront/bumps): how many cars the player has bumped into with this passenger
// aboard, what the passenger makes of it, and the tip. The shipping page, its styles and the real meter; only the 3D game is
// left out: the test says what the car touches.
const standIn = `
  import { attachBumps } from '/waterfront/bumps/index.js';
  const $ = (id) => document.getElementById(id);
  $('intro').style.display = 'none';
  $('hud').hidden = false;
  // Match showGame() in main.js so the page stops updating the loading percentage.
  document.body.classList.add('playing', 'city-ready', 'city-shown');
  const game = { mode: 'driver', walking: null, fare: null };
  let tick = 0;
  // (the street's sound: what the passenger says is written down, and a short sound is made of tones on an audio context that nobody hears)
  const heard = [], fetched = [], paper = new OfflineAudioContext(1, 44100, 44100), tone = paper.createOscillator.bind(paper);
  Object.defineProperty(paper, 'state', { value: 'running' });
  paper.createOscillator = () => { if (heard.at(-1)?.tick !== tick) heard.push({ tick, sound: true }); return tone(); };
  const sound = {
    context: paper, output: paper.destination, audible: () => true,
    voiceLine(voice, text) { if (game.unrecorded) return false; heard.push({ tick, voice, text }); return true; },
    readyLines(voice, texts) { for (const text of texts) fetched.push({ voice, text }); },
  };
  const bumps = attachBumps({ get: () => game, sound: () => sound, speaking: () => game.talking === true, mood: (trip) => trip.split(':')[0] });
  const north = { heading: 0, speed: 12, lateral: 0 }; // (the game's own car: 12 m/s to the north, which is -z)
  window.__ride = {
    game, bumps, heard, fetched,
    aboard(trip) { game.fare = trip ? { tripId: trip, phase: 'drop' } : null; this.go(3); },
    /** n ticks of the game; touching: the keys of the cars ahead that the player's car leans on in each of them. */
    go(n, touching = []) { for (let i = 0; i < n; i++) bumps.step(touching.map((key) => ({ key, nx: 0, nz: 1 })), north, ++tick); },
    hit(n) { for (let i = 0; i < n; i++) { this.go(1, ['traffic-' + tick]); this.go(4); } },
  };
`;

async function open(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.route("**/waterfront/main.js*", (route) => route.fulfill({ contentType: "text/javascript", body: standIn }));
  await page.goto("/waterfront/");
  await page.waitForFunction(() => Boolean((window as any).__ride), null, { timeout: 60_000 });
  await fullDriveScreen(page);
  await expect(page.locator("#load-bar")).toHaveCount(0);
  return errors;
}
/** What the meter says, the face it shows and its size; null while it is not there. */
const seen = (page: Page) => page.evaluate(() => {
  const box = document.getElementById("bump-meter")!;
  if (!box.checkVisibility()) return null;
  const text = [...box.querySelectorAll<HTMLElement>(".hits, .tip, .what")].filter((n) => n.checkVisibility()).map((n) => n.textContent!.trim()).filter(Boolean).join(" ");
  return { text, face: box.dataset.face, px: parseFloat(getComputedStyle(box).fontSize) };
});
const ride = (page: Page, code: string) => page.evaluate((code) => { new Function("r", code)((window as any).__ride); }, code);

test("it counts the cars that the player hits with a passenger aboard, and the face and the tip follow at once", async ({ page }) => {
  const errors = await open(page);
  expect(await seen(page), "nobody aboard").toBeNull();
  await ride(page, "r.hit(2)");
  expect(await seen(page), "nobody aboard, two bumps").toBeNull();

  // A tourist: the deal first, then every bump takes two dollars off.
  await ride(page, "r.aboard('tourist:1')");
  expect(await seen(page)).toMatchObject({ text: "Bumps −$2", face: "glad" });
  await ride(page, "r.go(1, ['traffic-7'])");
  expect(await seen(page), "in the tick of the bump").toMatchObject({ text: "1 Tip $8", face: "uneasy" });
  await ride(page, "r.go(180, ['traffic-7'])");
  expect(await seen(page), "three seconds along the same car are one bump").toMatchObject({ text: "1 Tip $8" });
  await ride(page, "r.go(70); r.go(1, ['traffic-7'])");
  expect(await seen(page), "the same car again, more than a second later").toMatchObject({ text: "2 Tip $6" });
  await ride(page, "r.go(5, ['cone-3', 'patio:1', 'metro-2', 'wreck'])");
  expect(await seen(page), "a cone, a table, a streetcar and a wreck are no cars").toMatchObject({ text: "2 Tip $6" });
  await ride(page, "r.hit(3)");
  expect(await seen(page)).toMatchObject({ text: "5 Tip $0", face: "angry" });
  await ride(page, "r.hit(2)");
  expect(await seen(page), "never less than nothing").toMatchObject({ text: "7 Tip $0", face: "angry" });
  expect(await page.evaluate(() => [(window as any).__fogBumps.tip("tourist:1"), (window as any).__fogBumps.count("tourist:1")]), "what the ride pays").toEqual([0, 7]);

  // The next one loves a wild ride: a new count, and every bump pays.
  await ride(page, "r.aboard('local:2')");
  expect(await seen(page)).toMatchObject({ text: "Bumps +$2", face: "wild" });
  expect(await page.locator("#bump-meter").innerText(), "nothing is left of the ride before").toBe("Bumps +$2");
  await ride(page, "r.hit(1)");
  expect(await seen(page)).toMatchObject({ text: "1 Tip $2", face: "grin" });
  await ride(page, "r.hit(11)");
  expect(await seen(page), "never more than twenty").toMatchObject({ text: "12 Tip $20", face: "stars" });

  // Without a bump the deal makes way for the count after a few seconds; at the end the box goes, and the ride can still be asked for.
  await ride(page, "r.aboard('foodie:3'); r.go(240)");
  expect(await seen(page)).toMatchObject({ text: "0 Tip $10", face: "glad" });
  await ride(page, "r.hit(1); r.aboard(null); r.go(120)");
  expect(await seen(page), "the passenger is out").toBeNull();
  expect(await page.evaluate(() => [(window as any).__fogBumps.tip("foodie:3"), (window as any).__fogBumps.count("foodie:3")])).toEqual([800, 1]);
  expect(errors).toEqual([]);
});

test("a bump takes only the tip; the box stays a moment for the tip that was paid, and goes at once when nothing is paid", async ({ page }) => {
  const errors = await open(page);
  /** Does the tip answer for these, so that the fare stays? */
  const tipped = (...keys: string[]) => page.evaluate((keys) => (window as any).__fogBumps.tipped(keys.map((key) => ({ key }))) as boolean, keys);
  expect(await tipped("traffic-1"), "nobody aboard").toBe(false);
  await ride(page, "r.aboard('tourist:1'); r.hit(3)");
  expect([await tipped("traffic-1"), await tipped("cone-1", "kerb-4"), await tipped("cone-1"), await tipped()], "a car, a cone and a car, a cone, a wall").toEqual([true, true, false, false]);

  await ride(page, "r.game.fare = { ...r.game.fare, phase: 'complete' }; r.go(30)");
  expect(await seen(page), "paid").toMatchObject({ text: "3 Tip $4" });
  await ride(page, "r.go(90)");
  expect(await seen(page), "two seconds later").toBeNull();

  await ride(page, "r.aboard('tourist:2'); r.hit(3); r.game.fare = { ...r.game.fare, phase: 'complete', depleted: true }; r.go(1)");
  expect(await seen(page), "the fare has run out: they leave and pay nothing").toBeNull();
  await ride(page, "r.aboard('tourist:3'); r.hit(1); r.aboard(null)");
  expect(await seen(page), "let out on the way").toBeNull();
  expect(errors).toEqual([]);
});

test("the passenger shouts at a bump, in one voice for the whole ride; while somebody else speaks a short sound is heard instead", async ({ page }) => {
  const errors = await open(page);
  /** What was heard since the last look, and which lines were fetched for it. */
  const listen = () => page.evaluate(() => { const r = (window as any).__ride; return { heard: r.heard.splice(0) as { voice?: string; text?: string; sound?: true }[], fetched: r.fetched.splice(0) as { voice: string; text: string }[] }; });
  await ride(page, "r.hit(2)");
  expect((await listen()).heard, "nobody aboard").toEqual([]);

  // A careful passenger: another line for each bump until the tip is gone, then they have nothing left to say.
  await ride(page, "r.aboard('tourist:1')");
  const got = await listen();
  expect(got.heard, "getting in").toEqual([]);
  expect(got.fetched, "their lines are there before the first bump").toHaveLength(5);
  await ride(page, "r.hit(7)");
  const shouts = (await listen()).heard;
  expect(shouts.map(({ voice, text }) => ({ voice, text }))).toEqual(got.fetched);
  expect(new Set(shouts.map((s) => s.voice)).size, "one voice").toBe(1);
  expect(new Set(shouts.map((s) => s.text)).size, "five different lines").toBe(5);

  // A wild one has a line for each of the ten bumps that pay, never the same twice in a row.
  await ride(page, "r.aboard('local:2'); r.hit(12)");
  const wild = (await listen()).heard;
  expect(wild).toHaveLength(10);
  expect(new Set(wild.map((s) => s.voice)).size, "one voice").toBe(1);
  expect(wild.filter((s, i) => i > 0 && s.text === wild[i - 1]!.text)).toEqual([]);

  // While Bay FM, Dax or a mission speaks, or when a line has no recording: the short sound.
  await ride(page, "r.aboard('foodie:3'); r.game.talking = true; r.hit(1); r.game.talking = false; r.hit(1); r.game.unrecorded = true; r.hit(1)");
  expect((await listen()).heard.map((s) => (s.sound ? "sound" : "words"))).toEqual(["sound", "words", "sound"]);
  expect(errors).toEqual([]);
});

test("on foot, in Ride along and while nothing happens it leaves the page alone", async ({ page }) => {
  const errors = await open(page);
  await ride(page, "r.aboard('tourist:1'); r.hit(2); r.go(300)");
  const written = await page.evaluate(async () => {
    const r = (window as any).__ride, seen: string[] = [];
    const watch = new MutationObserver((list) => { for (const m of list) seen.push(m.type + " " + ((m.target as Element).id || m.target.nodeName)); });
    watch.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true });
    r.go(600); r.go(200, ["cone-1"]);
    await new Promise((done) => setTimeout(done, 50));
    watch.disconnect();
    return seen;
  });
  expect(written, "800 ticks without a bump change nothing on the page").toEqual([]);
  await ride(page, "r.game.mode = 'tour'; r.hit(2)");
  expect(await seen(page), "Ride along: the game drives").toBeNull();
  await ride(page, "r.game.mode = 'driver'; r.game.walking = {}; r.hit(2)");
  expect(await seen(page), "on foot").toBeNull();
  await ride(page, "r.game.walking = null; r.go(2)");
  expect(await seen(page), "the count goes on where it was").toMatchObject({ text: "2 Tip $6" });
  expect(errors).toEqual([]);
});

/** Each thing it can say, on each screen: at most three words, large numbers, on nothing else. A drive with a passenger has no Photo and no Race button. */
async function look(page: Page, screens: readonly PhoneScreen[], hold: (s: PhoneScreen) => Promise<void>) {
  await page.evaluate(() => { for (const id of ["album-photo-btn", "race-start"]) document.getElementById(id)!.hidden = true; document.getElementById("earnings")!.textContent = "$112,364.06"; });
  const says = [["tourist:a", 0], ["tourist:b", 3], ["local:c", 0], ["local:d", 9], ["local:e", 14]] as const;
  for (const screen of screens) {
    await hold(screen);
    for (const [trip, hits] of says) {
      await ride(page, `r.aboard('${trip}:${screen[0]}'); r.hit(${hits})`);
      await page.evaluate(() => { for (const a of document.getAnimations()) a.finish(); });
      const now = (await seen(page))!, at = `${trip} at ${screen[0]} × ${screen[1]}: ${now.text}`;
      expect(now.text.split(/\s+/).length, at).toBeLessThanOrEqual(3);
      expect(now.px, at).toBeGreaterThanOrEqual(16);
      expect(await misplaced(page, screen, "#bump-meter", PHONE_CONTROLS + ", #gun-hint"), at).toEqual([]);
    }
  }
}
const COMPUTERS = [[1280, 720, 0, 0, 0, 0], [1512, 860, 0, 0, 0, 0]] as unknown as readonly PhoneScreen[], TABLETS = [[1024, 768, 0, 0, 0, 0], [768, 1024, 0, 0, 0, 0]] as unknown as readonly PhoneScreen[];

test("on a computer it stands beside the cash and covers nothing", async ({ page }) => {
  const errors = await open(page);
  await look(page, COMPUTERS, async ([width, height]) => { await page.setViewportSize({ width, height }); });
  expect(errors).toEqual([]);
});

test.describe("phones and tablets", () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 844, height: 390 } });
  test("on every phone and on a tablet it stands beside the cash and covers nothing", async ({ page }) => {
    const errors = await open(page), hold = await phoneHolder(page);
    await look(page, [...PHONE_SCREENS, ...TABLETS], hold);
    expect(errors).toEqual([]);
  });
});
