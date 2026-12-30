import { expect, test, type Page } from "@playwright/test";

// One whole taxi fare in the shipped game: booked from the menu, the rider picked up at the kerb,
// let out at the destination, and the fare in the wallet, once.
// The cab is put at the booked pickup and drop-off stops (window.__waterfront.placeCar) and the sim is
// run by advance(), so the test does not drive the streets between them: with no time lost and
// nothing hit on the way, the fare pays its quote to the cent.

type Stop = { x: number; z: number; heading: number; s: number };
type Wallet = { cents: number; rides: number; recent: Record<string, number> };
type Info = {
  mode: string; simTick: number; phase?: string; tripId?: string;
  fareQuote?: number; fareValue?: number;
  earnings: Wallet;
  lastReceipt: { amount: number; quote: number; metres: number; depleted: boolean; damage: number; late: number } | null;
  passenger?: { state: string } | null;
  booking: { pickup: string; drop: string; pickupPoint: Stop; dropPoint: Stop } | null;
  car: { x: number; z: number; speed: number };
};
type Hooks = { info(): Info; advance(n: number): number; placeCar(x: number, z: number, heading: number, speed?: number): boolean };

const info = (page: Page) =>
  page.evaluate(() => {
    const i = (window as unknown as { __waterfront: Hooks }).__waterfront.info();
    return { mode: i.mode, simTick: i.simTick, phase: i.phase, tripId: i.tripId, fareQuote: i.fareQuote, fareValue: i.fareValue,
      earnings: i.earnings, lastReceipt: i.lastReceipt, passenger: i.passenger?.state, booking: i.booking, car: i.car };
  });
const placeAt = (page: Page, stop: Stop) =>
  page.evaluate(([x, z, heading]) => (window as unknown as { __waterfront: Hooks }).__waterfront.placeCar(x!, z!, heading!, 0), [stop.x, stop.z, stop.heading]);
const dollars = (cents: number) => "$" + (cents / 100).toFixed(2);
// The game loops (waterfront/loops: a career rank, a gig, flow tips, streets driven, a relic, a rider's request,
// a happening) pay lines of their own, as the fare run's tips do; the first fare brings rank 2 ('rank:2').
// The fare's money is the rest.
const LOOP_LINE = /^(rank|gig|flow|streets|relic|request|happening|regular|lost|grip|viewer|angel|cold|pitch|discovery|humbled|mixer|bigtip):/;

// Check the rendered game's active encounter lists, not just the rule that decides visibility.
async function encounters(page: Page) {
  return page.evaluate(() => {
    type Loops = { module(id: string): { info(): { ready: boolean; sky: unknown[]; live: unknown[] } } | null };
    const info = (window as unknown as { __fogLoops?: Loops }).__fogLoops?.module("silly")?.info();
    return info?.ready ? { sky: info.sky.length, ground: info.live.length } : null;
  });
}

test("a fare booked from the menu, picked up and dropped off pays its quote into the wallet once", async ({ page }) => {
  test.setTimeout(600_000);
  await page.goto("/waterfront/?view=marina&weather=clear&quality=low&perf=1&events=off", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => (window as unknown as { __waterfront?: Hooks }).__waterfront?.info().mode === "intro", null, { timeout: 600_000 });
  // (under the software renderer a frame takes seconds: click from the page, not with the pointer)
  await page.evaluate(() => (document.getElementById("drive") as HTMLButtonElement).click());
  await page.waitForFunction(() => (window as unknown as { __waterfront: Hooks }).__waterfront.info().mode === "driver", null, { timeout: 600_000 });
  const start = await info(page);
  expect(start.earnings).toMatchObject({ cents: 0, rides: 0, recent: {} });
  expect(start.booking).toBeNull();

  // Driver mode precedes the deferred encounter module. It indexes 300 road edges per
  // rendered frame, then loads the shapes and compiles the shader on the software renderer.
  await expect.poll(() => encounters(page), {
    message: "the street encounter stage finished loading", timeout: 420_000,
  }).not.toBeNull();
  // Require a populated sky before booking, so a missing or disabled module cannot pass.
  await expect.poll(async () => (await encounters(page))?.sky ?? 0, { timeout: 120_000 }).toBeGreaterThan(0);

  // ---- Booking: the menu's "Start taxi fare".
  await page.evaluate(() => (document.getElementById("fare") as HTMLButtonElement).click());
  const booked = await info(page);
  expect(booked.phase).toBe("pickup");
  const { pickupPoint, dropPoint } = booked.booking!;
  const tripId = booked.tripId!, quote = booked.fareQuote!;
  expect(tripId).toBeTruthy();
  // The quote is the flag fall and $1.25 per 100 m of the booked route (taximeter.mjs quoteRide).
  const metres = Math.abs(dropPoint.s - pickupPoint.s);
  expect(metres).toBeGreaterThan(100);
  expect(quote).toBe(1250 + Math.round(metres * 1.25));
  expect(booked.fareValue).toBe(quote);
  // On screen: where the rider is and how far. The fare run's panel (waterfront/sticky) waits for the ride itself
  // (it stands in for the trip meter, which keeps the price).
  await expect(page.locator("#direction")).toContainText("Pickup", { timeout: 60_000 });
  await expect(page.locator("#sticky-fare")).toBeHidden();
  await expect(page.locator("#trip-label")).toHaveText("Fare offered", { timeout: 60_000 });
  await expect(page.locator("#trip-price")).toHaveText(dollars(quote));

  // ---- Pickup: the cab stands at the booked stop; the rider walks up and gets in.
  // (the rider's own model loads in real time before they can board: poll, running the sim a little each time)
  expect(await placeAt(page, pickupPoint)).toBe(true);
  await page.waitForFunction(() => {
    const w = (window as unknown as { __waterfront: Hooks }).__waterfront;
    if (w.info().phase === "pickup") w.advance(30);
    return w.info().phase !== "pickup";
  }, null, { timeout: 420_000, polling: 250 });
  const aboard = await info(page);
  expect(aboard.phase).toBe("drop");
  expect(aboard.passenger).toBe("boarded");
  expect(aboard.tripId).toBe(tripId);
  expect(aboard.fareValue).toBe(quote);
  expect(aboard.earnings, "nothing is paid at the pickup").toMatchObject({ cents: 0, rides: 0 });
  await expect(page.locator("#trip-label")).toHaveText("Fare remaining", { timeout: 60_000 });

  await expect.poll(() => encounters(page), { timeout: 60_000 }).toEqual({ sky: 0, ground: 0 });

  // ---- Drop-off: the cab stands at the destination; the rider gets out and the meter pays.
  expect(await placeAt(page, dropPoint)).toBe(true);
  // (the receipt is read on the tick it is written: the next booking clears it)
  const receipt = await page.evaluate(() => {
    const w = (window as unknown as { __waterfront: Hooks }).__waterfront;
    for (let i = 0; i < 360 && !w.info().lastReceipt; i++) w.advance(5);
    const i = w.info();
    return { receipt: i.lastReceipt, phase: i.phase, tripId: i.tripId };
  });
  expect(receipt).toEqual({ receipt: { amount: quote, quote, metres: expect.any(Number), depleted: false, damage: 0, late: 0 }, phase: "complete", tripId });
  expect(receipt.receipt!.metres).toBeLessThan(20);

  // ---- Payout: the fare is in the wallet under the booking's id, and it is one ride.
  await expect.poll(async () => (await info(page)).earnings.recent[tripId], { timeout: 60_000 }).toBe(quote);
  // The fare run's tips for the ride (waterfront/sticky) are their own line, "sticky:<trip>", and the loops' lines
  // are theirs (LOOP_LINE); nothing else is paid.
  const wallet = async () => {
    const e = (await info(page)).earnings;
    const tips = e.recent["sticky:" + tripId] ?? 0;
    const loops = Object.entries(e.recent).reduce((sum, [k, v]) => sum + (LOOP_LINE.test(k) ? v : 0), 0);
    return { cents: e.cents - tips - loops, rides: e.rides, fare: e.recent[tripId], tips, others: Object.keys(e.recent).filter((k) => k !== tripId && k !== "sticky:" + tripId && !LOOP_LINE.test(k)) };
  };
  expect(await wallet()).toEqual({ cents: quote, rides: 1, fare: quote, tips: expect.any(Number), others: [] });
  await expect(page.locator("#ride-count")).toHaveText("1 ride", { timeout: 60_000 });

  // ---- Once: ten more seconds of the game (the rider walks off, the next booking comes in) pay nothing more.
  await page.evaluate(() => (window as unknown as { __waterfront: Hooks }).__waterfront.advance(600));
  const later = await wallet();
  expect(later).toEqual({ cents: quote, rides: 1, fare: quote, tips: expect.any(Number), others: [] });
  expect(later.tips).toBeGreaterThanOrEqual(0);
  const end = await info(page);
  // (the paid booking is over, or the next one has already taken its place)
  if (end.tripId === tripId) expect(end.phase).toBe("complete");
  await expect.poll(async () => (await encounters(page))?.sky ?? 0, { timeout: 60_000 }).toBeGreaterThan(0);
  // The meter on screen shows the wallet.
  await expect.poll(() => page.evaluate(() => {
    const cents = (window as unknown as { __waterfront: Hooks }).__waterfront.info().earnings.cents;
    return document.getElementById("earnings")!.textContent === "$" + (cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }), { timeout: 60_000 }).toBe(true);
});
