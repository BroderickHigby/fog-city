import { expect, test, type Page } from "@playwright/test";

// Two whole races in the shipped game, from the Start race button to the money in the wallet.
//  1. Ferry Building to Marina Boulevard, driven by the race's own test driver (race/autopilot.mjs) from the
//     grid over every checkpoint to the line: the player wins the $1,000 stake from Dax and a purse.
//  2. The Fisherman's Wharf sprint with the taxi left standing on the grid: the field finishes, the race
//     ends 45 s after the first car in, the player is last: a ladder race (race/ladder.mjs) pays by place,
//     and last place costs $1,000, with no Dax wager and no purse.
// The sim is run by window.__waterfront.advance, so a race takes seconds. (The game's own frames also step
// the sim in real time between two calls: a page call reads a moment, not a frozen game.)
// The game loops (waterfront/loops: a career rank, a gig, flow tips, streets driven, a relic, a rider's request,
// a happening) pay lines of their own into the same wallet (the win brings career ranks, 'rank:2' and 'rank:3').
// The race's money is the rest.

const STAKE_CENTS = 100_000; // waterfront/race/state.mjs
const PURSE = [50_000, 25_000, 10_000, 5_000, 0, 0, 0, 0]; // waterfront/race/field.mjs, by position
const FIELD = 24;

type Wallet = { cents: number; rides: number; recent: Record<string, number> };
type RaceInfo = {
  phase: string; raceId: number; races: number; wins: number; losses: number;
  winner: string | null; how: string | null; deltaCents: number; raceSeconds: number;
  banner: string | null; balanceBefore: number;
  events: { type: string }[];
  player: { best: number; gate: number };
  course: { id: string; start: number; finish: number };
  field: { crossed: Record<string, number>; result: { order: string[]; position: number; purse: number } | null };
};
type Hooks = {
  // (phase and target: the booked fare's, undefined with no fare)
  info(): { mode: string; race: RaceInfo; earnings: Wallet; phase?: string; target?: unknown };
  advance(n: number): number;
  raceTest(options: { autopilot: { race: boolean; seed: string } | null }): unknown;
};
type Snapshot = { race: RaceInfo; wallet: Wallet };

const LOOP_LINE = /^(rank|gig|flow|streets|relic|request|happening|regular|lost|grip|viewer|angel|cold|pitch|discovery|humbled|mixer|bigtip):/;
const loopCents = (w: Wallet) => Object.entries(w.recent).reduce((sum, [k, v]) => sum + (LOOP_LINE.test(k) ? v : 0), 0);
/** The wallet without the loops' lines: the race money. */
const raceMoney = (w: Wallet) => w.cents - loopCents(w);
const raceLines = (w: Wallet) => Object.entries(w.recent).filter(([k]) => !LOOP_LINE.test(k));

const snapshot = (page: Page): Promise<Snapshot> =>
  page.evaluate(() => {
    const info = (window as unknown as { __waterfront: Hooks }).__waterfront.info();
    return { race: info.race, wallet: info.earnings };
  });

/** Run the sim until the race is in one of `phases` (at most `seconds` of game time). */
async function runUntil(page: Page, phases: string[], seconds: number): Promise<Snapshot> {
  for (let left = seconds * 60; left > 0; left -= 600) {
    const done = await page.evaluate((want) => {
      const w = (window as unknown as { __waterfront: Hooks }).__waterfront;
      for (let i = 0; i < 60 && !want.includes(w.info().race.phase); i++) w.advance(10);
      return want.includes(w.info().race.phase);
    }, phases);
    if (done) break;
  }
  const s = await snapshot(page);
  expect(phases, `the race reached one of ${phases.join(", ")} within ${seconds} s of game time`).toContain(s.race.phase);
  return s;
}

/** Press Start race and choose a course from the list by its name. */
async function startRace(page: Page, courseName: string): Promise<Snapshot> {
  // (under the software renderer a frame takes seconds: click from the page, not with the pointer)
  // The taxi stands where the last race left it. When a rider waves at that curb, the game books the rider
  // after 0.85 s (waterfront/hail-dwell.mjs), as it does for a player, and with a fare booked the button reads
  // "Start race · finish your fare first". So cancel such a fare with the Cancel fare button, as a player does,
  // and run the sim while the rider gets out. (CI 50430874705: the race 1 finish on Marina Boulevard was by a
  // waving rider, the rider got in during the wallet checks, and the button stayed off for the whole wait.)
  // A cancel costs nothing: the wallet checks below still hold.
  // (each check and its click are in one call: no frame runs between them. So a Cancel fare click never books
  // a fare, and no rider is booked between the button coming on, its click and the course's click. The race
  // is read in the same call too: on a slow runner the grid had already turned to the countdown by the next
  // read, CI Dec 4)
  const got: { state?: string; at?: Snapshot } = {};
  await expect.poll(async () => {
    const r = await page.evaluate((name) => {
      const w = (window as unknown as { __waterfront: Hooks }).__waterfront;
      const start = document.getElementById("race-start") as HTMLButtonElement;
      if (!start.hidden && !start.disabled) {
        start.click();
        const b = [...document.querySelectorAll<HTMLButtonElement>("#race-courses button")].find((x) => x.textContent!.includes(name));
        b?.click();
        const info = w.info();
        return { state: b ? "picked" : "no such course", at: { race: info.race, wallet: info.earnings } };
      }
      const fare = document.getElementById("fare") as HTMLButtonElement;
      if (w.info().target && !fare.disabled) fare.click();
      else w.advance(30);
      return { state: start.hidden ? "(hidden)" : start.textContent ?? "", at: undefined };
    }, courseName);
    got.state = r.state;
    got.at = r.at;
    return r.state;
  }, { message: "the Start race button came on and was pressed", timeout: 120_000, intervals: [500] }).toMatch(/^(picked|no such course)$/);
  expect(got.state, `the course list offers "${courseName}"`).toBe("picked");
  return got.at!;
}

const walletText = (cents: number) => "$" + (cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** The meter on screen shows the whole wallet (the loops' lines too). */
const meterShowsWallet = (page: Page) => page.evaluate(() => {
  const cents = (window as unknown as { __waterfront: Hooks }).__waterfront.info().earnings.cents;
  return document.getElementById("earnings")!.textContent === "$" + (cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
});

test("a race won from the grid to the line pays the stake and a purse; a race lost takes the stake, each once", async ({ page }) => {
  test.setTimeout(600_000);
  // (raceCars: under the software renderer the game would give this slow machine a smaller field)
  // (rockets off: race 1 replays a winning grid from the field table, whose races have no rockets; a rival's
  // rocket changes that race. Rockets in a race are tested in waterfront-rockets.spec.ts)
  await page.goto("/waterfront/?view=ferry&weather=clear&quality=low&perf=1&raceCars=24&rockets=0", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => (window as unknown as { __waterfront?: Hooks }).__waterfront?.info().mode === "intro", null, { timeout: 600_000 });
  await page.evaluate(() => (document.getElementById("drive") as HTMLButtonElement).click());
  await page.waitForFunction(() => (window as unknown as { __waterfront: Hooks }).__waterfront.info().mode === "driver", null, { timeout: 600_000 });
  const before = await snapshot(page);
  expect(before.wallet).toMatchObject({ cents: 0, rides: 0, recent: {} });
  expect(before.race).toMatchObject({ phase: "idle", races: 0 });

  // ---- Race 1: Ferry Building to Marina Boulevard, driven by the race's test driver.
  // Replay a winning grid from the field table. The driver still has to earn its NOS, pass Dax
  // and cross every checkpoint under the normal race rules.
  // (field:39: in the browser the driver wins it outright, 5 runs of 5, and comes second on the roads before these.
  // The place changes from run to run, as real frames fall between the test's steps. field:25, second in the field
  // table, came second, third or fourth in the browser: CI job 164097722099. field:9 came fourth: CI job 162564125592.)
  await page.evaluate(() => (window as unknown as { __waterfront: Hooks }).__waterfront.raceTest({ autopilot: { race: true, seed: "field:39" } }));
  const grid = await startRace(page, "Ferry Building to Marina Boulevard");
  expect(grid.race).toMatchObject({ phase: "grid", raceId: 1, course: { id: "opening" }, balanceBefore: 0 });

  const go = await runUntil(page, ["racing"], 60);
  expect(go.race.events.map((e) => e.type)).toEqual(expect.arrayContaining(["accept", "grid", "honk", "go"]));
  expect(go.wallet.cents, "nothing is paid before the line").toBe(0);

  const won = await runUntil(page, ["banner"], 300);
  const r1 = won.race, result1 = r1.field.result!;
  expect(r1).toMatchObject({ winner: "player", how: "line", deltaCents: STAKE_CENTS, races: 1, wins: 1, losses: 0 });
  // The car drove the whole course: every checkpoint, then the line, in a time a car can do.
  expect(r1.player.best).toBeGreaterThanOrEqual(r1.course.finish);
  expect(r1.field.crossed.player).toBeCloseTo(r1.raceSeconds, 1);
  expect(r1.raceSeconds).toBeGreaterThan(30);
  expect(r1.raceSeconds).toBeLessThan(300);
  expect(result1.order).toHaveLength(FIELD);
  expect(result1.order[result1.position - 1]).toBe("player");
  expect(result1.order.indexOf("race:dax")).toBeGreaterThan(result1.position - 1);
  // The winning drive must also earn a podium purse.
  expect(result1.position).toBeLessThanOrEqual(3);
  const purse1 = PURSE[result1.position - 1]!;
  expect(result1.purse).toBe(purse1);
  const place1 = ["1st", "2nd", "3rd"][result1.position - 1]!;
  // (a rival within 0.3 s at the line adds the photo finish: race/moves.mjs)
  expect(r1.banner!.replace(/ Photo finish: 0\.\d\d s\.$/, "")).toBe(`${place1} of ${FIELD}. You won. Dax pays $1,000. Purse +$${purse1 / 100}.`);
  await expect(page.locator("#race-count")).toHaveText(r1.banner!, { timeout: 60_000 });
  await expect(page.locator("#race-count")).toHaveClass("banner won");

  // The race ends by itself (this course's result is a short notice that asks nothing); the stake
  // and the purse are in the wallet, one line each.
  const after1 = await runUntil(page, ["idle"], 30);
  expect(after1.race.events.map((e) => e.type)).toContain("end");
  const wallet1 = STAKE_CENTS + purse1;
  await expect.poll(async () => raceMoney((await snapshot(page)).wallet), { timeout: 60_000 }).toBe(wallet1);
  const paid1 = (await snapshot(page)).wallet;
  expect(raceLines(paid1).map(([k]) => k.replace(/^race:[^:]+:/, "")).sort()).toEqual(["1:leg1", "1:purse"]);
  expect(raceLines(paid1).map(([, v]) => v).sort((a, b) => a - b)).toEqual([purse1, STAKE_CENTS]);
  expect(paid1.rides, "race money is not a ride").toBe(0);
  await expect.poll(() => meterShowsWallet(page), { timeout: 60_000 }).toBe(true);

  // ---- Race 2: the Fisherman's Wharf sprint, the taxi left standing on the grid.
  await page.evaluate(() => (window as unknown as { __waterfront: Hooks }).__waterfront.raceTest({ autopilot: null }));
  const grid2 = await startRace(page, "Fisherman's Wharf sprint");
  expect(grid2.race).toMatchObject({ phase: "grid", raceId: 2, course: { id: "wharf" } });
  expect(grid2.race.balanceBefore - loopCents(grid2.wallet), "the balance before race 2, the loops' lines apart").toBe(wallet1);

  const lost = await runUntil(page, ["banner"], 600);
  const r2 = lost.race, result2 = r2.field.result!;
  expect(r2).toMatchObject({ winner: "dax", how: "line", deltaCents: -STAKE_CENTS, races: 2, wins: 1, losses: 1 });
  expect(r2.field.crossed.player, "the standing taxi never crossed the line").toBeUndefined();
  expect(Object.keys(r2.field.crossed).length, "cars of the field finished").toBeGreaterThan(0);
  expect(result2).toMatchObject({ position: FIELD, purse: 0 });
  expect(result2.order.at(-1)).toBe("player");
  // (a ladder race pays by place, race/ladder.mjs: last place costs $1,000, as the lost stake did)
  expect(r2.banner).toBe(`24th of ${FIELD}. You pay $1,000.`);
  await expect(page.locator("#race-count")).toHaveText(r2.banner!, { timeout: 60_000 });
  await expect(page.locator("#race-count")).toHaveClass("banner lost");

  // The result card: the place, the ladder level, what the place costs and the balance.
  const wallet2 = wallet1 - STAKE_CENTS;
  await runUntil(page, ["result"], 10);
  await expect.poll(async () => raceMoney((await snapshot(page)).wallet), { timeout: 60_000 }).toBe(wallet2);
  await expect(page.locator("#race-card")).toBeVisible({ timeout: 60_000 });
  await expect(page.locator("#race-card-title")).toHaveText("24th OF 24");
  await expect(page.locator("#race-card-text")).toHaveText("Fisherman's Wharf sprint. Level 5. You pay $1,000.");
  // (the Balance row is the whole wallet, the loops' lines too: read with it in one look. A loop can pay in the very
  // frame of that look, and the card is drawn again in the next one: so look until the two agree, as for the meter)
  const readCard = () => page.locator("#race-card-lines > div").evaluateAll((divs) => ({
    rows: divs.map((d) => [d.querySelector("span")!.textContent, d.querySelector("b")!.textContent]),
    wallet: (window as unknown as { __waterfront: Hooks }).__waterfront.info().earnings,
  }));
  let card = await readCard();
  await expect.poll(async () => {
    card = await readCard();
    return card.rows.find(([k]) => k === "Balance")?.[1] === walletText(card.wallet.cents);
  }, { timeout: 60_000 }).toBe(true);
  expect(raceMoney(card.wallet)).toBe(wallet2);
  expect(card.rows).toEqual(expect.arrayContaining([["Prize", "−$1,000"], ["Balance", walletText(card.wallet.cents)], ["24. You", expect.any(String)]]));
  expect(card.rows.map(([k]) => k), "a ladder race has no Dax wager row").not.toContain("Race");
  expect(card.rows.map(([k]) => k), "a ladder race has no purse row").not.toContain("Purse");

  // The card goes by itself; the stake was taken once and nothing else moved.
  await runUntil(page, ["idle"], 30);
  await page.evaluate(() => (window as unknown as { __waterfront: Hooks }).__waterfront.advance(300));
  const end = (await snapshot(page)).wallet;
  expect(raceMoney(end)).toBe(wallet2);
  expect(end.rides).toBe(0);
  expect(raceLines(end).map(([k]) => k.replace(/^race:[^:]+:/, "")).sort()).toEqual(["1:leg1", "1:purse", "2:leg1"]);
  expect(raceLines(end).reduce((a, [, v]) => a + v, 0)).toBe(wallet2);
  await expect(page.locator("#race-card")).toBeHidden({ timeout: 60_000 });
  await expect.poll(() => meterShowsWallet(page), { timeout: 60_000 }).toBe(true);
});
