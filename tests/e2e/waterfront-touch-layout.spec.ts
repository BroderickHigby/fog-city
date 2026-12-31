import { expect, test, type Locator, type Page } from "@playwright/test";
import { paintedOver } from "./painted-over.ts";
import { PHONE_CONTROLS, PHONE_SCREENS, TABLET_SCREENS, fullDriveScreen, misplaced, phoneHolder, type PhoneScreen } from "./phone-screens.ts";

test.use({ isMobile: true, hasTouch: true, deviceScaleFactor: 1 });

// Keep the real grid, Options and More handlers. Stand in for the 3D bootstrap's
// ready state and the race button it inserts once the street graph is ready.
const readyMenu = `
  import { attachMenuClean } from '/waterfront/menu-clean/index.js';
  attachMenuClean();
  const drive = document.getElementById('drive');
  drive.before(Object.assign(document.createElement('button'), { id: 'sticky-intro-race', textContent: 'Start race' }));
  for (const id of ['drive', 'tour', 'fly-start']) document.getElementById(id).disabled = false;
  document.getElementById('load-status').textContent = '';
  document.body.classList.add('city-ready', 'city-shown');
`;

type SafeBounds = { left: number; right: number; top: number; bottom: number };

async function showMarinaRadio(page: Page) {
  await page.evaluate(async () => {
    const guide = await fetch("/waterfront/bay-fm/guide-lines.json").then(r => r.json());
    const line = guide.places.find((item: { id: string }) => item.id === "marina-landfill");
    const toggle = document.getElementById("caption-toggle")!, radio = document.getElementById("bayfm-line")!;
    toggle.hidden = radio.hidden = false;
    toggle.setAttribute("aria-expanded", "true");
    radio.replaceChildren(Object.assign(document.createElement("small"), { textContent: "BAY FM · " + line.place.toUpperCase() }), line.text);
  });
}

/** The Menu as the game has it: folded, with its controls guide. Opened, with every fold open: its words, and the guide's parts. */
async function wholeMenu(page: Page, pad = false) {
  await page.route("**/waterfront/main.js*", route => route.fulfill({
    contentType: "text/javascript",
    body: `
      import { attachMenuClean } from '/waterfront/menu-clean/index.js';
      import { fillControlGuide } from '/waterfront/start-menu.js';
      attachMenuClean();
      fillControlGuide(document.getElementById('pause-keys'), true, false, ${pad});
      document.getElementById('intro').hidden = true;
      document.getElementById('hud').hidden = document.getElementById('options').hidden = false;
      document.querySelectorAll('#options details').forEach(fold => { fold.open = true; });
      document.body.classList.add('playing');
    `,
  }));
  await page.goto("/waterfront/");
  await expect(page.locator("#fare")).toBeVisible();
  return {
    words: (await page.locator("#options").innerText()).replace(/\s+/g, " "),
    folds: await page.locator("#options .mc-fold > summary").allInnerTexts(),
    guide: await page.locator("#pause-keys h3").allInnerTexts(),
  };
}

async function expectInsideSafeArea(locator: Locator, bounds: SafeBounds) {
  const box = await locator.boundingBox();
  expect(box, locator.toString()).toBeTruthy();
  expect(box!.x, locator.toString()).toBeGreaterThanOrEqual(bounds.left);
  expect(box!.x + box!.width, locator.toString()).toBeLessThanOrEqual(bounds.right);
  expect(box!.y, locator.toString()).toBeGreaterThanOrEqual(bounds.top);
  expect(box!.y + box!.height, locator.toString()).toBeLessThanOrEqual(bounds.bottom);
}

test("phone menus and driving controls fit the screen and accept touch in both orientations", async ({ page }) => {
  // Use the shipping page and its styles. Only the 3D bootstrap is replaced for this geometry check.
  await page.route("**/waterfront/main.js*", route =>
    route.fulfill({ contentType: "text/javascript", body: readyMenu }));
  const cdp = await page.context().newCDPSession(page);
  for (const [width, height, top, right, bottom, left] of [
    [320, 568, 0, 0, 0, 0], [390, 844, 44, 0, 34, 0],
    [568, 320, 0, 0, 0, 0], [844, 390, 0, 47, 21, 47],
    [820, 1180, 24, 0, 20, 0], [1180, 820, 24, 0, 20, 0],
  ] as const) {
    await test.step(`${width} × ${height}`, async () => {
      await page.setViewportSize({ width, height });
      await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top, right, bottom, left } });
      await page.goto("/waterfront/");
      const safe = { left, right: width - right, top, bottom: height - bottom };
      expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches)).toBe(true);
      // The grid fills the screen. Its buttons and the scrollable Options panel must fit the safe area.
      async function checkTargets(...selectors: string[]) {
        for (const selector of selectors) {
          const field = page.locator(selector);
          await expect(field).toBeVisible();
          // Center scrollable controls so fractional scroll rounding can't clip a panel edge.
          await field.evaluate(el => el.scrollIntoView({ block: "center" }));
          await expect(field).toBeInViewport({ ratio: 1 });
          await expectInsideSafeArea(field, safe);
          // (a finger needs 44 px)
          expect(Math.round((await field.boundingBox())!.height * 10) / 10, selector).toBeGreaterThanOrEqual(44);
          await field.tap({ trial: true });
        }
      }
      await checkTargets("#sticky-intro-race", "#drive", "#start-options");
      await page.locator("#start-options").tap();
      await expectInsideSafeArea(page.locator("#intro"), safe);
      await checkTargets("#intro-location", "#drive", ".mc-more-btn");
      await page.locator(".mc-more-btn").tap();
      await checkTargets("#tour", ".mc-more-head button");
      await expect(page.locator("#fly-start")).toBeHidden();
      await page.locator(".mc-more-head button").tap();
      await page.getByRole("button", { name: "Back to grid" }).tap();
      await expect(page.locator("#intro-location")).toBeHidden();
      await expect(page.locator("#sticky-intro-race")).toBeVisible();

      await page.evaluate(() => {
        document.getElementById("intro")!.hidden = true;
        document.getElementById("hud")!.hidden = false;
        document.getElementById("race-start")!.hidden = false;
        document.body.classList.add("playing");
      });
      await expect(page.locator("#race-start")).toBeVisible();
      await expect(page.locator("#hail")).toBeVisible();
      for (const selector of ["#hud header", "#hud nav", "#navcard", "#meter"]) {
        await expectInsideSafeArea(page.locator(selector), safe);
      }
      const options = page.locator("#options");
      await options.evaluate(el => el.removeAttribute("hidden"));
      await expectInsideSafeArea(options, safe);
      await options.evaluate(el => el.setAttribute("hidden", ""));
      const wheel = page.getByRole("slider", { name: "Steering" });
      const gas = page.getByRole("slider", { name: "Gas, brake and reverse" });
      const wheelBox = (await wheel.boundingBox())!;
      const gasBox = (await gas.boundingBox())!;
      expect(wheelBox.x + wheelBox.width).toBeLessThan(width / 2);
      expect(gasBox.x).toBeGreaterThan(width / 2);
      // Keep a clear view from the horizon down to the player's car.
      const map = (await page.locator("#navcard").boundingBox())!;
      expect(map.y + map.height).toBeLessThan(wheelBox.y);
      const interact = page.locator("#touch-interact");
      await interact.evaluate(el => { el.textContent = "Get in taxi"; el.removeAttribute("hidden"); });
      await expectInsideSafeArea(interact, safe);
      await interact.tap({ trial: true });
      const controls = page.locator("#touch input:visible, #touch button:visible");
      for (const name of ["Boost", "Drift", "Horn"]) {
        await expect(page.getByRole("button", { name, exact: true })).toBeVisible();
      }
      await expect(page.getByRole("slider", { name: "Steering" })).toBeVisible();
      const problems = await controls.evaluateAll((elements, viewport) => {
        const errors: string[] = [];
        const bounds = elements.map(el => ({
          el, label: el.getAttribute("aria-label") ?? el.id, rect: el.getBoundingClientRect(),
        }));
        for (const { el, label, rect } of bounds) {
          // An overflowing mobile page can expand innerWidth beyond the physical device.
          if (rect.left < viewport.left || rect.top < viewport.top || rect.right > viewport.right || rect.bottom > viewport.bottom) {
            errors.push(`${label} extends outside the screen`);
          }
          if (rect.width < 44 || rect.height < 44) errors.push(`${label} has a touch target smaller than 44 px`);
          if (!el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))) {
            errors.push(`${label} cannot be touched at its center`);
          }
        }
        const instruments = [...document.querySelectorAll("#navcard, #meter")].map(el => ({
          el, label: el.id, rect: el.getBoundingClientRect(),
        }));
        for (const [i, item] of bounds.entries()) {
          for (const neighbor of [...bounds.slice(i + 1), ...instruments]) {
            const a = item.rect, b = neighbor.rect;
            const horizontalGap = Math.max(b.left - a.right, a.left - b.right);
            const verticalGap = Math.max(b.top - a.bottom, a.top - b.bottom);
            if (Math.max(horizontalGap, verticalGap) < 8) errors.push(`${item.label} is within 8 px of ${neighbor.label}`);
          }
        }
        return errors;
      }, safe);
      expect(problems).toEqual([]);

      if (width > height && height <= 480) {
        // A stopped cab can show a fare notice, the fare meter, Get out and Bay FM together.
        await page.evaluate(() => {
          const text = (id: string, value: string) => {
            const el = document.getElementById(id)!;
            el.textContent = value;
            el.hidden = false;
          };
          text("notice", "Pick up on North Point Street");
          text("touch-interact", "Get out");
          text("bayfm-line", "Bay FM. We're headed out to the waterfront. ".repeat(10));
          document.getElementById("trip-meter")!.hidden = false;
          document.getElementById("caption-toggle")!.hidden = false;
        });
        const toggle = page.locator("#caption-toggle");
        const caption = page.locator("#bayfm-line");
        await expect(caption).toBeHidden();
        for (const expanded of [false, true]) {
          await toggle.evaluate((el, state) => el.setAttribute("aria-expanded", String(state)), expanded);
          if (expanded) await expect(caption).toBeVisible();
          for (const target of [toggle, interact, wheel, gas]) await target.tap({ trial: true });
          const panel = (await page.locator("#hud-messages").boundingBox())!;
          const trip = (await page.locator("#trip-meter").boundingBox())!;
          const action = (await interact.boundingBox())!;
          expect(map.x + map.width + 8).toBeLessThanOrEqual(panel.x);
          expect(panel.x + panel.width + 8).toBeLessThanOrEqual(Math.min(trip.x, action.x));
          expect(panel.y + panel.height + 8).toBeLessThanOrEqual(wheelBox.y);
        }
        const box = (await caption.boundingBox())!;
        // Long lines remain reachable inside the caption without covering either stick.
        expect(box.height).toBeGreaterThan(32);
        expect(box.y + box.height + 8).toBeLessThanOrEqual(wheelBox.y);
        expect(await caption.evaluate(el => { el.scrollTop = el.scrollHeight; return el.scrollTop; })).toBeGreaterThan(0);
      }
    });
  }
});

async function mountRaceHud(page: Page) {
  // Drive the real race widgets from course progress without booting the 3D city.
  await page.route("**/waterfront/main.js*", route => route.fulfill({
    contentType: "text/javascript",
    body: `
      import { attachSticky } from '/waterfront/sticky/index.js';
      import { bindTouchDriving } from '/waterfront/touch-driving.mjs';
      import { createStandingsHud } from '/waterfront/race/field-game.js';
      import { createBoostHud } from '/waterfront/race/hud-boost.js';
      import { hintText } from '/waterfront/race/nos-hint.mjs';
      import { createWaypoints } from '/waterfront/race/waypoints-view.js';
      import { attachGhosts } from '/waterfront/ghost/index.js';
      import { makeRoute } from '/waterfront/route.mjs';
      import { FIELD } from '/waterfront/race/field.mjs';
      const $ = id => document.getElementById(id);
      document.body.classList.add('city-ready', 'city-shown', 'playing');
      $('intro').hidden = $('hail').hidden = true;
      $('hud').hidden = $('race-status').hidden = false;
      $('menu').insertAdjacentHTML('beforebegin',
        '<button id="album-photo-btn"><svg viewBox="0 0 24 24"></svg><span>Photo</span></button><button id="mp-open">Multiplayer</button>');
      const query = new URLSearchParams(location.search);
      if (query.has('boost')) {
        attachGhosts({ scene: { add() {} }, race: {} });
        // A right turn 120 m ahead, with an optional detour 45 m off the course.
        const route = makeRoute({ edges: [{ width: 12, points: [[0, 0], [0, -250], [260, -250]] }] });
        const signs = createWaypoints({ scene: { add() {} }, route, ground: () => 0, from: 0, to: route.length });
        addEventListener('test-route', ({ detail: { turn, offCourse } }) => {
          signs.update(0.3, { racing: turn, s: 130, speed: 22, car: offCourse ? { x: 45, z: -130, heading: 0 } : null });
        });
        const boost = createBoostHud($);
        const device = query.get('boost') || 'touch';
        boost.pay('slip', device === 'touch' ? 'Slipstream · +5 a second' : 'Slipstream +5/s');
        boost.hint(hintText('grab', device));
        boost.update(0, { on: true, units: 0, cells: 0, golds: 0, level: 0 });
      }
      const best = Number(query.get('best'));
      attachSticky({ $, race: { info: () => ({ phase: 'racing', course: { id: 'opening' }, player: { best } }) },
        get: () => ({ mode: 'driver', car: { x: 0, z: 0, heading: 0, speed: 15 } }), act: {} });
      window.__touch = bindTouchDriving($('steering'), $('drive-stick'), document.querySelectorAll('#touch [data-key]'), () => {});
      if (query.has('map')) { // (the small map with its button for the city map, as in the game: waterfront/playground)
        const { attachPlayground } = await import('/waterfront/playground/index.js');
        attachPlayground({ get: () => ({ mode: 'driver', car: { x: 0, z: 0, heading: 0, speed: 15 } }), roads: await fetch('/tiles/sf/roads.json').then(r => r.json()),
          race: { locked: () => true }, scene: { add() {} }, camera: { position: { x: 0, z: 0 } }, ground: () => 0 });
      }
      const standings = createStandingsHud();
      addEventListener("test-reset", () => standings.hide());
      standings.update([...FIELD, { name: 'You', player: true }].map((r, i) =>
        ({ ...r, key: r.name, colour: r.paint, gapS: i ? i / 10 : null })));
    `,
  }));
}

test("the Menu names no key of a keyboard on a touch screen", async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  const menu = await wholeMenu(page);
  expect(menu.words).toMatch(/Bay FM off/);
  expect(menu.words).toMatch(/Weather/);
  expect(menu.words).toMatch(/Sound on/);
  expect(menu.words).not.toMatch(/· [A-Z]\b/);
  // (the buttons stand on the screen with their names: the guide is for a connected controller)
  expect(menu.guide).toEqual([]);
  const padMenu = await wholeMenu(page, true);
  expect(padMenu.folds).toContain("Controller");
  expect(padMenu.guide).toEqual(["Controller", "Controller menu"]);
});

test("the position toggles the field without covering the road by default", async ({ page }) => {
  await mountRaceHud(page);
  await page.setViewportSize({ width: 568, height: 320 });
  await page.goto("/waterfront/?best=209&boost");
  const rank = page.locator("#race-status");
  const board = page.locator("#race-standings");
  await rank.evaluate(el => {
    el.querySelector("#race-place")!.textContent = "3rd of 8";
    el.querySelector("#race-gap")!.textContent = "▲ Wes Pemberton 0.2\u00a0s · ▼ Juno Reyes 0.1\u00a0s";
    el.querySelector("#race-clock")!.textContent = "0:08.2 · 2.9 mi";
  });
  await expect(rank).toHaveAttribute("aria-expanded", "false");
  await expect(board).toBeHidden();
  await expect(page.locator("#race-gap")).toBeHidden();
  await expect(page.locator("#race-clock")).toBeVisible();
  expect((await rank.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await rank.tap();
  await expect(rank).not.toBeFocused();
  await expect(rank).toHaveAttribute("aria-expanded", "true");
  await expect(board).toBeVisible();
  await expect(board.locator(":scope > div")).toHaveCount(8);
  await expect(page.locator("#race-gap")).toBeVisible();
  await rank.tap();
  await expect(board).toBeHidden();
  await expect(page.locator("#race-gap")).toBeHidden();
  await rank.tap();
  await page.evaluate(() => window.dispatchEvent(new Event("test-reset")));
  await expect(rank).toBeDisabled();
  await expect(rank).toHaveAttribute("aria-expanded", "false");
  await expect(board).toBeHidden();
});

test("a second finger can open and close the standings while steering", async ({ page }) => {
  await mountRaceHud(page);
  const cdp = await page.context().newCDPSession(page);
  for (const [width, height] of [[390, 844], [844, 390]] as const) {
    await page.setViewportSize({ width, height });
    await page.goto("/waterfront/?best=209&boost");
    const rank = page.locator("#race-status"), stick = page.locator("#steering");
    await expect(rank).toBeEnabled();
    const pad = (await stick.boundingBox())!;
    const steering = { id: 1, x: pad.x + pad.width / 2, y: pad.y + pad.height / 2 };
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [steering] });
    steering.x += 16;
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [steering] });
    const held = Number(await stick.inputValue());
    expect(held).toBeGreaterThan(0);
    for (const open of [true, false]) {
      const box = (await rank.boundingBox())!;
      const tap = { id: 2, x: box.x + box.width / 2, y: box.y + box.height / 2 };
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [steering, tap] });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [tap] });
      await expect(rank).toHaveAttribute("aria-expanded", String(open));
      await expect(page.locator("#race-standings")).toBeVisible({ visible: open });
      expect(Number(await stick.inputValue())).toBe(held);
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(stick).toHaveValue("0");
    await rank.tap();
    await expect(rank).toHaveAttribute("aria-expanded", "true");
  }
});

// (Dec 25, 2026, the test robots on a tablet: the button on the small map lay over the whole screen of a race, so the first
// touch opened the city map and nobody could drive. The small map stands in the row of the race's signs there.)
test("in a race the small map takes only its own touches: sticks, Boost, Drift, Horn, Menu and the road stay free, on tablets and phones", async ({ page }) => {
  await mountRaceHud(page);
  const cdp = await page.context().newCDPSession(page), mapOpen = () => page.evaluate(() => (window as any).__fogPlayground.mapOpen());
  await page.goto("/waterfront/?best=209&boost&map");
  await page.waitForFunction(() => document.querySelector("#pg-open:not([hidden])"));
  for (const [width, height] of [[1024, 768], [768, 1024], [1180, 820], [820, 1180], [390, 844], [320, 568], [844, 390], [568, 320]] as const) await test.step(`${width} × ${height}`, async () => {
    await page.setViewportSize({ width, height });
    await page.evaluate(async () => { for (let i = 0; i < 3; i++) await new Promise((done) => requestAnimationFrame(done)); });
    // Who gets a touch in the middle of each control, and how much of the screen is the map's
    const seen = await page.evaluate(() => {
      const wrong: string[] = [], name = (n: Element | null) => n && (n.id ? "#" + n.id : n.className || n.tagName);
      const controls = [...document.querySelectorAll<HTMLElement>("#touch button, #touch .thumbstick, #hud nav button, #race-status")].filter((n) => n.checkVisibility({ checkVisibilityCSS: true }));
      for (const n of controls) {
        const r = n.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (!hit || !n.contains(hit)) wrong.push(`${name(n)} is under ${name(hit)}`);
      }
      const open = document.getElementById("pg-open")!, map = document.getElementById("navcard")!.getBoundingClientRect(), b = open.getBoundingClientRect(), shows = open.checkVisibility();
      if (shows && (b.left < map.left - 1 || b.top < map.top - 1 || b.right > map.right + 1 || b.bottom > map.bottom + 1)) wrong.push(`#pg-open is ${Math.round(b.width)} by ${Math.round(b.height)}, the small map ${Math.round(map.width)} by ${Math.round(map.height)}`);
      return { wrong, shows, controls: controls.length };
    });
    expect(seen.controls).toBeGreaterThan(6);
    expect(seen.wrong).toEqual([]);
    // Real fingers: the wheel turns and Boost is held, and the road opens nothing
    const wheel = (await page.locator("#steering").boundingBox())!, boost = (await page.locator('#touch [data-key="shift"]').boundingBox())!;
    const thumb = { id: 1, x: wheel.x + wheel.width / 2, y: wheel.y + wheel.height / 2 }, other = { id: 2, x: boost.x + boost.width / 2, y: boost.y + boost.height / 2 };
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [thumb] });
    thumb.x += 16;
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [thumb] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [thumb, other] });
    expect(Number(await page.locator("#steering").inputValue())).toBeGreaterThan(0);
    expect(await page.evaluate(() => (window as any).__touch.has("shift")), "Boost is held").toBe(true);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.touchscreen.tap(width / 2, height * 0.55);
    expect(await mapOpen(), "a touch on the road").toBe(false);
    if (seen.shows) {
      await page.locator("#pg-open").tap();
      expect(await mapOpen(), "a touch on the small map").toBe(true);
      await page.evaluate(() => (window as any).__fogPlayground.closeMap());
    }
  });
});

test("the race clock, rival, route cues, radio and boost tips leave one another and the driving controls clear", async ({ page }) => {
  await mountRaceHud(page);
  const cdp = await page.context().newCDPSession(page);
  // The clock and a long rival name wrap at different widths. Include a notched
  // landscape phone and a tablet, where the desktop race panel used to overflow.
  for (const [width, height, top, side, bottom] of [
    [320, 540, 0, 0, 0], [320, 568, 0, 0, 0], [390, 844, 47, 0, 34], [480, 320, 0, 0, 0], [510, 320, 0, 0, 0],
    [568, 320, 0, 0, 0], [667, 375, 0, 0, 0], [844, 390, 0, 47, 21], [740, 490, 0, 0, 0], [768, 1024, 24, 0, 20], [1180, 820, 24, 0, 20],
  ] as const) {
    await page.setViewportSize({ width, height });
    await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top, left: side, right: side, bottom } });
    await page.goto("/waterfront/?best=209&boost");
    await page.addStyleTag({ url: "/waterfront/album/album.css" });
    await page.addStyleTag({ content: "* { animation: none !important; transition: none !important; }" });
    await page.evaluate(() => {
      const el = (id: string) => document.getElementById(id)!;
      el("race-place").textContent = "3rd of 8";
      el("race-gap").textContent = "▲ Wes Pemberton 0.2\u00a0s · ▼ Juno Reyes 0.1\u00a0s";
      el("race-clock").textContent = "0:08.2 · 2.9 mi to go";
      el("direction").textContent = "TO MARINA BLVD";
      el("earnings").textContent = "$12,345.67";
    });
    const phases = ["countdown", "expanded", "go", "challenge", "parting", "rival", "turn", "recovery", "radio", "exit"] as const;
    for (const withGhost of [false, true]) for (const phase of phases) {
      const launching = phase === "countdown" || phase === "expanded" || phase === "go";
      const countdown = (launching && phase !== "go") || phase === "challenge" || phase === "parting";
      const turn = phase === "turn" || phase === "recovery" || phase === "radio";
      const offCourse = phase === "recovery" || phase === "radio";
      await page.evaluate(({ phase, launching, countdown, turn, offCourse, withGhost }) => {
        const el = (id: string) => document.getElementById(id)!;
        el("hud").classList.toggle("launching", launching);
        el("race-count").className = phase === "go" ? "go" : "digit";
        el("race-count").textContent = phase === "go" ? "Go" : "3";
        // A driver can open the field during the countdown and leave it open through Go.
        const status = el("race-status");
        if ((status.getAttribute("aria-expanded") === "true") !== (phase !== "countdown")) status.click();
        // The ghost shows a 20-character driver name and time on the grid,
        // then just the name until the first split is available.
        const driver = "Ghost: " + "W".repeat(20);
        el("race-ghost").hidden = !withGhost;
        el("race-ghost").textContent = countdown ? driver + " 12:34.56" : phase === "rival" ? driver : "Ghost −12.3 s";
        el("bayfm-line").hidden = true;
        el("caption-toggle").setAttribute("aria-expanded", "false");
        // Race is available once the rider walks away, before the parting line expires.
        el("lively-caption").replaceChildren();
        if (phase === "parting") {
          el("lively-caption").append(Object.assign(document.createElement("b"), { textContent: "Founder on a call" }),
            Object.assign(document.createElement("span"), { textContent: "“Round closed. Smooth ride, smooth raise.”" }));
        }
        // The cab has stopped near Dax. The radio keeps playing until the player exits.
        el("touch-interact").hidden = phase !== "exit";
        el("touch-interact").textContent = "Get out";
        el("notice").textContent = phase === "challenge" || phase === "parting"
          ? "$1,000 on it · Gas · Brake · drag to steer · Drift · Boost"
          : "Auto gas · Pull right stick down to brake";
        el("notice").hidden = !countdown;
        el("race-count").hidden = !countdown && phase !== "go";
        el("race-caption").replaceChildren(Object.assign(document.createElement("small"), { textContent: "DAX · PINK SPIDER" }),
          countdown ? "Three chimes, then Go. Try to keep up." : "Fine. I'm letting you lead. It's called servant leadership.");
        el("race-caption").hidden = launching || phase === "recovery";
        el("race-pay").hidden = el("race-nos-hint").hidden = el("caption-toggle").hidden = countdown || phase === "go";
        window.dispatchEvent(new CustomEvent("test-route", { detail: { turn, offCourse } }));
      }, { phase, launching, countdown, turn, offCourse, withGhost });
      if (phase === "radio" || phase === "exit") await showMarinaRadio(page);
      const label = width + " × " + height + " " + phase + (withGhost ? " with ghost" : "");
      const issues = await page.evaluate(() => {
        const selectors = ["#hud nav", ".shift-meter", "#navcard", "#race-status", "#race-standings", "#race-caption", "#sticky-toast",
          "#race-turn", "#race-recovery", "#race-count", "#notice", "#race-nos-hint", "#race-pay", "#meter", "#caption-toggle", "#bayfm-line",
          "#lively-caption:not(:empty)", "#touch-interact", "#touch button", "#touch .thumbstick"];
        const items = [...document.querySelectorAll(selectors.join(","))].map(el => ({
          id: el.id || el.className || el.textContent, rect: el.getBoundingClientRect(), el,
        })).filter(item => item.rect.width && item.rect.height);
        const issues = [];
        // The starter grid camera puts the taxi's rear plate just above the bottom controls.
        // Keep NOS alongside speed in landscape without shrinking the bottles.
        if (innerHeight <= 480 && innerWidth >= 560) {
          const meter = document.getElementById("meter")!.getBoundingClientRect();
          const bottles = document.querySelectorAll("#race-boost .pips i");
          if (meter.height > 32 || bottles.length !== 4 ||
              [...bottles].some(can => can.getBoundingClientRect().width < 12))
            issues.push(["race instruments", meter.height, bottles.length]);
        }
        const ghost = document.getElementById("race-ghost")!;
        if (!ghost.hidden) {
          const bar = ghost.parentElement!.getBoundingClientRect(), box = ghost.getBoundingClientRect();
          if (!box.width || !box.height || box.left < bar.left || box.top < bar.top || box.right > bar.right ||
              box.bottom > bar.bottom || ghost.scrollWidth > ghost.clientWidth + 1 || ghost.scrollHeight > ghost.clientHeight + 1)
            issues.push(["race-ghost", "outside the status bar or clipped"]);
        }
        for (const [i, { id, rect: a, el }] of items.entries()) {
          if (el.scrollWidth > el.clientWidth + 1 || a.left < 0 || a.right > innerWidth || a.top < 0 || a.bottom > innerHeight)
            issues.push([id, "clipped"]);
          for (const { id: other, rect: b } of items.slice(i + 1))
            if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) issues.push([id, other]);
        }
        return issues;
      });
      expect(issues, label).toEqual([]);
      await expect(page.locator("#race-status")).toBeVisible();
      await expect(page.locator("#earnings"), "the money stays at the top in a race").toBeVisible();
      if (phase === "parting") await expect(page.locator("#lively-caption")).toBeVisible();
      if (countdown) await expect(page.locator("#notice")).toBeVisible();
      if (countdown || phase === "go") await expect(page.locator("#race-count")).toBeVisible();
      else await expect(page.locator("#race-nos-hint")).toBeVisible();
      if (phase !== "countdown") await expect(page.locator("#race-standings")).toBeVisible();
      if (!launching && phase !== "recovery") await expect(page.locator("#race-caption")).toBeVisible();
      if (turn) await expect(page.locator("#race-turn")).toBeVisible();
      if (offCourse) await expect(page.locator("#race-recovery")).toBeVisible();
      if (phase === "exit") {
        await expect(page.locator("#jump")).toBeHidden();
        await page.locator("#touch-interact").tap({ trial: true });
      }
      if (phase === "radio" || phase === "exit") {
        await page.locator("#caption-toggle").tap({ trial: true });
        const transcript = page.locator("#bayfm-line");
        await expect(transcript).toBeVisible();
        expect((await transcript.boundingBox())!.height).toBeGreaterThan(28);
      }
    }
  }
});

test("on foot one stick walks, and only Jump and Run stand beside it", async ({ page }) => {
  await mountRaceHud(page);
  await page.setViewportSize({ width: 480, height: 320 });
  await page.goto("/waterfront/?best=209");
  // The race stays active when the player gets out beside Dax. Match syncWalkingControls.
  await page.evaluate(() => {
    const key = (name: string) => document.querySelector<HTMLButtonElement>(`#touch [data-key="${name}"]`)!;
    document.getElementById("jump")!.hidden = false;
    document.getElementById("meter")!.hidden = document.getElementById("drive-stick")!.parentElement!.hidden = true;
    key("drift").hidden = key("horn").hidden = true;
    key("shift").textContent = "Run";
    key("shift").setAttribute("aria-label", "Run");
  });
  const buttons = page.locator("#touch button:visible"), stick = page.locator(".steer-stick"), knob = stick.locator(".stick-knob");
  const touch = await page.context().newCDPSession(page);
  const thumb = (type: string, points: { x: number; y: number }[]) => touch.send("Input.dispatchTouchEvent", { type: type as "touchStart", touchPoints: points });
  for (const [width, height] of [[480, 320], [509, 320], [510, 320], [844, 390], [390, 844]] as const) {
    await page.setViewportSize({ width, height });
    await expect(buttons).toHaveText(["Run", "Jump"]);
    const pad = (await stick.boundingBox())!;
    let right = pad.x + pad.width;
    for (const name of ["Jump", "Run"]) {
      const button = page.locator("#touch").getByRole("button", { name, exact: true });
      const box = (await button.boundingBox())!;
      expect(box.x, name).toBeGreaterThanOrEqual(right + 8);
      expect(box.x + box.width, name).toBeLessThanOrEqual(width);
      expect(box.y + box.height, name).toBeLessThanOrEqual(height);
      expect(Math.min(box.width, box.height), name).toBeGreaterThanOrEqual(44);
      await button.tap({ trial: true, timeout: 3000 });
      right = box.x + box.width;
    }
    // The knob goes where the thumb goes, up and down too.
    const rest = (await knob.boundingBox())!, x = pad.x + pad.width / 2, y = pad.y + pad.height / 2;
    await thumb("touchStart", [{ x, y }]);
    await thumb("touchMove", [{ x: x + 10, y: y - 40 }]);
    const up = (await knob.boundingBox())!;
    expect(up.y, "the knob goes up").toBeLessThan(rest.y - 10);
    expect(up.x, "and leans with the thumb").toBeGreaterThan(rest.x);
    expect(up.y, "inside its pad").toBeGreaterThanOrEqual(pad.y - 1);
    await thumb("touchEnd", []);
    expect(Math.abs((await knob.boundingBox())!.y - rest.y)).toBeLessThan(1);
  }
});

test("race landmarks leave the standings, map and touch navigation clear", async ({ page }) => {
  await mountRaceHud(page);
  const cdp = await page.context().newCDPSession(page);
  for (const [width, height, top, best, name] of [
    [390, 844, 44, 209, "Ferry Building"], [320, 568, 0, 209, "Ferry Building"],
    [568, 320, 0, 209, "Ferry Building"], [320, 568, 0, 3652, "Ghirardelli Square"],
  ] as const) {
    await page.setViewportSize({ width, height });
    await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top } });
    await page.goto(`/waterfront/?best=${best}`);
    await page.addStyleTag({ url: "/waterfront/album/album.css" });
    const toast = page.locator("#sticky-toast");
    await expect(toast.locator("b")).toBeVisible();
    await expect(toast.locator("b")).toHaveText(name);
    await expect(toast).toHaveCSS("opacity", "1");
    expect(await toast.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight), name).toBe(true);
    const safe = { left: 0, right: width, top, bottom: height };
    await expectInsideSafeArea(toast, safe);
    await page.locator("#race-status").tap();
    await expect(page.locator("#race-standings")).toBeVisible();
    await expectInsideSafeArea(page.locator("#race-standings"), safe);
    for (const selector of ["#album-photo-btn", "#mp-open", "#menu"]) {
      const button = page.locator(selector);
      await expectInsideSafeArea(button, safe);
      const box = (await button.boundingBox())!;
      expect(Math.min(box.width, box.height), selector).toBeGreaterThanOrEqual(44);
    }
    const overlaps = await toast.evaluate(el => {
      const a = el.getBoundingClientRect();
      return [...document.querySelectorAll("#race-standings, #hud nav, #navcard, #meter, #touch")].filter(other => {
        const b = other.getBoundingClientRect();
        return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      }).map(other => other.id || other.tagName);
    });
    expect(overlaps, `${width} × ${height}: ${name}`).toEqual([]);
  }
});

// (Seen in the running game on a tablet held upright: "The Marina" on the street, the next street and "Pick up rider" of the small map;
// on a phone held upright "North Beach" and the line with the next chapter lay on each other: the line waits while the name is up.)
test("the name of a district keeps clear of the small map, the drop-off clock and the next chapter's line on phones and tablets, all of it on the screen", async ({ page }) => {
  await page.route("**/waterfront/main.js*", route => route.fulfill({
    contentType: "text/javascript",
    body: `
      import { createDistrictName } from '/waterfront/district-name/index.js';
      import FITS from '/waterfront/district-name/fits.json?import';
      import { STICKY_CSS } from '/waterfront/sticky/index.js';
      document.head.append(Object.assign(document.createElement('style'), { textContent: STICKY_CSS }));
      document.body.insertAdjacentHTML('beforeend', '<div id="sticky-layer"><button id="sticky-next" type="button">\u25b8 <b>Getaway driver</b></button></div>');
      document.getElementById('intro').hidden = true;
      document.getElementById('hud').hidden = false;
      document.body.classList.add('playing');
      const names = createDistrictName(document.getElementById('hud')), el = document.getElementById('district-name');
      let t = 0;
      const drive = (name, seconds) => { for (const end = t + seconds; t < end;) names.frame({ name, at: { x: 0, z: 0 }, t: t += .5, quiet: false }); };
      /** Each name of the city in turn: what is wrong with its place, and the height (px) of its small letters. */
      window.__names = async () => {
        const wrong = [], wide = document.documentElement.clientWidth;
        let small = Infinity;
        t += 700; // (the same name shows again after ten minutes)
        for (const [name, fit] of Object.entries(FITS)) {
          drive('', 6);
          drive(name, 3);
          await document.fonts.ready;
          const words = document.createRange(); words.selectNodeContents(el);
          const box = words.getBoundingClientRect(), says = (what) => wrong.push(el.textContent + ' ' + what + ': ' + [box.left, box.top, box.right, box.bottom].map(Math.round));
          if (el.hidden || !box.width) says('is not there');
          if (box.left < 4 || box.right > wide - 4) says('leaves the screen');
          for (const [id, what] of [['navcard', 'is on the map'], ['trip-meter', 'is on the time to the drop-off'], ['sticky-next', 'is on the next chapter']]) {
            const part = document.getElementById(id).getBoundingClientRect();
            if (part.width && box.left < part.right && box.right > part.left && box.top < part.bottom && box.bottom > part.top) says(what);
          }
          small = Math.min(small, parseFloat(el.style.fontSize) * fit.small);
        }
        return { count: Object.keys(FITS).length, small, wrong };
      };
    `,
  }));
  const cdp = await page.context().newCDPSession(page);
  for (const [width, height, top, right, bottom, left] of [...PHONE_SCREENS, ...TABLET_SCREENS]) await test.step(`${width} × ${height}`, async () => {
    await page.setViewportSize({ width, height });
    await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top, right, bottom, left } });
    await page.goto("/waterfront/");
    await page.waitForFunction(() => "__names" in window);
    await fullDriveScreen(page);
    await expect(page.locator("#navcard")).toBeVisible();
    for (const drive of ["a free drive", "a rider aboard"]) await test.step(drive, async () => {
      if (drive === "a free drive") await expect(page.locator("#sticky-next")).toBeVisible();
      else await page.evaluate(() => {
        const $ = (id: string) => document.getElementById(id)!;
        $("trip-meter").hidden = false;
        $("trip-label").parentElement!.hidden = true; // (../../waterfront/sticky/loop-hud.mjs leaves only the time)
        $("trip-time").textContent = "5:52";
        $("direction").textContent = "Drop-off · 1.6 mi";
      });
      const { count, small, wrong } = await page.evaluate(() => (window as any).__names());
      expect(count).toBeGreaterThan(40);
      expect(wrong).toEqual([]);
      expect(small, "the small letters of the longest name").toBeGreaterThan(11);
    });
  });
});

test("free drive, the Marina reward and pickup directions stay clear of the phone HUD", async ({ page }) => {
  const { SHOW_S } = await import("../../waterfront/finish/look.mjs" as string);
  await page.clock.install();
  // Freeze the finish timer across viewport changes, even on a loaded CI worker.
  await page.clock.pauseAt(new Date(Date.now() + 1000));
  // Use the real finish event handler, timer and Playground button without rendering the city.
  await page.route("**/waterfront/main.js*", route => route.fulfill({
    contentType: "text/javascript",
    body: `
      import { attachLivelyFares } from '/waterfront/lively-fares/index.js';
      import { attachSticky, openingGrid } from '/waterfront/sticky/index.js';
      import { attachPlayground } from '/waterfront/playground/index.js';
      const $ = id => document.getElementById(id);
      document.body.classList.add('city-ready', 'city-shown', 'playing');
      const scenario = new URLSearchParams(location.search).get('scenario');
      const riding = scenario === 'riding';
      const booked = riding || scenario === 'pickup', paid = scenario === 'paid', free = scenario === 'free' || scenario === 'direct';
      $('intro').hidden = true;
      $('hud').hidden = false;
      $('hail').hidden = booked || paid;
      $('race-start').hidden = booked;
      $('race-start').textContent = 'Race';
      $('trip-meter').hidden = !booked;
      $('notice').hidden = !booked && !paid;
      $('menu').insertAdjacentHTML('beforebegin',
        '<button id="album-photo-btn"><svg viewBox="0 0 24 24"></svg><span>Photo</span></button><button id="mp-open">Multiplayer</button>');
      $('place').textContent = 'Marina';
      $('earnings').textContent = '$1,000.00';
      $('direction').textContent = paid ? 'To Martin Luther King Jr Dr' : 'Pickup · 40 m';
      $('street').textContent = paid ? 'Marine Dr' : 'Marina Boulevard';
      $('trip-price').textContent = '$118.85';
      $('trip-time').textContent = '17:44';
      $('notice').textContent = paid ? 'Fare paid · $104.35 of $118.85' : 'Pick up on Marina Boulevard';
      $('notice').classList.add(paid ? 'fare-receipt' : 'marina-pickup');
      const roads = await fetch('/tiles/sf/roads.json').then(r => r.json());
      const car = free ? { ...openingGrid(roads), speed: 0 } : { x: -3654.8, z: -1165.7, heading: 0, speed: 25 };
      if (scenario === 'direct') car.z += 50;
      // This trip ID selects the tourist's full, two-sentence pickup line.
      // (the race books its rider when the note after it comes, as in the game)
      const theFare = { parkRide: true, phase: 'pickup', tripId: 'marina-6' };
      let fare = riding ? theFare : null, mode = riding ? 'tour' : 'driver', rider = riding ? 'boarding' : null;
      const get = () => ({ mode, car, walking: $('touch-interact').hidden ? null : car,
        fare, rider, target: fare ? { x: car.x, z: car.z + (fare.phase === 'drop' ? 8500 : 40) } : null });
      attachPlayground({ get, roads, scene: { add() {} }, camera: { position: { x: 0, z: 0 } }, ground: () => 0 });
      const sticky = attachSticky({ $, get, roads: free ? roads : null, touchScreen: matchMedia('(pointer: coarse)'),
        race: { info: () => ({ phase: 'idle' }), previewOpening() {}, startOpening: () => true },
        act: { chooseMode: next => { mode = next; }, startParkRide: () => { fare = booked ? theFare : null; return booked; }, reserveParkRide() {}, closeMenu() { $('options').hidden = true; } } });
      if (riding) {
        attachLivelyFares({ get });
        setTimeout(() => {
          rider = 'boarded';
          fare.phase = 'drop';
          $('notice').textContent = 'Drop off at Fort Point · 413 s';
          $('notice').className = 'park-drop';
          $('direction').textContent = 'DROPOFF · 5.3 mi';
        }, 150);
      } else if (!paid && !free) sticky.finishForTest({ raceSeconds: 129.8, field: { result: { reward: 100000, position: 1, order: Array(8) } } });
    `,
  }));
  const cdp = await page.context().newCDPSession(page);
  async function load(scenario: string) {
    // (loopHud=0: this checks the fullest screen, with every line shown; the ten-minute loop's clean screen
    // only hides controls from it, see waterfront/sticky/loop-hud.mjs and its spec)
    await page.goto("/waterfront/?opening=" + (scenario === "free" ? 1 : 0) + "&scenario=" + scenario + "&loopHud=0&loopFare=1");
    await page.addStyleTag({ url: "/waterfront/album/album.css" });
    await expect(page.locator("#pg-open")).toBeVisible();
    await page.clock.runFor(32);
  }
  const sizes = [
    [320, 568, 0, 0, 0, 0], [390, 844, 44, 0, 34, 0],
    [480, 840, 24, 0, 20, 0], [568, 320, 0, 0, 0, 0],
    [812, 375, 0, 44, 21, 44], [844, 390, 0, 47, 21, 47],
  ] as const;
  async function checkLayout(message: Locator, extra: Locator) {
    for (const [width, height, top, right, bottom, left] of sizes) {
      await page.setViewportSize({ width, height });
      await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top, right, bottom, left } });
      const safe = { left, right: width - right, top, bottom: height - bottom };
      for (const control of [message, page.locator("#pg-open"), extra, page.locator("#navcard")]) {
        await expectInsideSafeArea(control, safe);
      }
      const overlaps = await page.evaluate(() => {
        const controls = [...document.querySelectorAll(
          "#navcard, #trip-meter, #hud header, #hud nav, #meter, #touch, #touch-interact, #sticky-next, #sticky-race, #caption-toggle, #bayfm-line, #race-caption, #notice, #sticky-arrow, #sticky-finish-note, #sticky-take, #lively-caption:not(:empty), #lively-flag.on",
        )].filter(control => control.getBoundingClientRect().width);
        const errors: string[] = [];
        for (const button of document.querySelectorAll("#pg-open, #hail, #sticky-race, #caption-toggle, #sticky-take, #touch-interact, #hud nav button")) {
          const b = button.getBoundingClientRect();
          if (!b.width) continue;
          if (Math.min(b.width, b.height) < 44 || !button.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)))
            errors.push(button.id + " is too small or covered");
        }
        const radio = document.getElementById("bayfm-line")!;
        if (!radio.hidden && document.getElementById("lively-caption")!.textContent) {
          if (radio.clientHeight < 24) errors.push("No readable line of Bay FM");
          if (radio.scrollHeight > radio.clientHeight) {
            radio.scrollTop = radio.scrollHeight;
            if (!radio.scrollTop || getComputedStyle(radio).touchAction !== "pan-y") errors.push("Bay FM cannot scroll");
          }
        }
        for (const [i, item] of controls.entries()) {
          const a = item.getBoundingClientRect();
          for (const other of controls.slice(i + 1)) {
            // The speedometer sits in the empty center of the touch grid.
            if (item.id === "meter" && other.id === "touch") continue;
            const b = other.getBoundingClientRect();
            if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)
              errors.push(item.id + " overlaps " + (other.id || other.tagName));
          }
        }
        return errors;
      });
      expect(overlaps, `${message} at ${width} × ${height}`).toEqual([]);
    }
  }
  const note = page.locator("#sticky-finish-note"), arrow = page.locator("#sticky-arrow");
  // The place has the screen first (waterfront/finish), then the note says what comes next.
  const place = async () => { await expect(note).toHaveCount(0); await page.clock.runFor(SHOW_S * 1000 + 32); };
  await load("pickup");
  await place();
  await expect(note).toHaveRole("status");
  await expect(note).toContainText("You earned $1,000", { useInnerText: true });
  await expect(note).toContainText("Marina Blvd", { useInnerText: true });
  await expect(arrow).toBeHidden();
  await expect(page.locator("#notice")).toBeHidden();
  await expect(page.locator("#trip-meter")).toBeHidden();
  await expect(page.locator(".shift-meter")).toBeVisible();
  await checkLayout(note, page.locator("#mp-open"));
  await page.clock.fastForward(7000);
  await expect(note).toBeHidden();
  await expect(arrow).toBeVisible();
  await expect(arrow).toContainText("Marina Blvd pickup");
  await expect(page.locator("#notice")).toBeHidden();
  await expect(page.locator("#trip-meter")).toBeVisible();
  await expect(page.locator(".shift-meter")).toBeVisible();
  await checkLayout(arrow, page.locator("#trip-meter"));

  // During the meter flourish the rider used to be covered by two other overlays.
  await load("riding");
  await page.clock.runFor(1200);
  const line = page.locator("#lively-caption");
  const take = page.getByRole("button", { name: "Take the wheel" });
  await expect(line).toHaveRole("status");
  await expect(line).toContainText("First time in San Francisco! The scenic way, please. Slowly.");
  // (the game drives, Ride along: nobody has to find the way, so no arrow)
  await expect(arrow).toBeHidden();
  await expect(page.locator("#notice")).toBeHidden();
  await expect(page.locator("#trip-meter")).toHaveClass(/lively-glow/);
  await checkLayout(line, take);
  await showMarinaRadio(page);
  await expect(page.locator("#bayfm-line")).toBeVisible();
  await checkLayout(line, take);
  // A stopped cab also needs the signal countdown and the Get out control.
  await page.evaluate(() => {
    const notice = document.getElementById("notice")!;
    notice.className = "";
    notice.textContent = "Drop off at Fort Point · 413 s · Green in 11 s";
    const action = document.getElementById("touch-interact")!;
    action.textContent = "Get out";
    action.hidden = false;
  });
  await expect(page.locator("#notice")).toBeVisible();
  await checkLayout(line, take);
  await page.locator("#options").evaluate(el => el.removeAttribute("hidden"));
  await expect(take).toBeHidden();
  await page.locator("#options").evaluate(el => el.setAttribute("hidden", ""));
  await take.tap();
  await page.clock.runFor(50);
  await expect(take).toBeHidden();
  await expect(line).toBeVisible();
  await page.clock.fastForward(5000);
  await expect(line).toBeEmpty();

  // With no rider the note has no news. A phone has just shown the place and the money large, so the next thing to do stands there at once.
  await load("no-fare");
  await place();
  await expect(note).toHaveCount(0);
  const hail = page.getByRole("button", { name: "Find a fare", exact: true });
  await expect(page.locator("#sticky-next")).toBeVisible();
  await checkLayout(page.locator("#sticky-next"), hail);

  await load("paid");
  await expect(page.locator("#notice")).toContainText("Fare paid");
  await expect(page.locator("#sticky-next")).toBeVisible();
  await checkLayout(page.locator("#notice"), page.locator("#sticky-next"));

  // So can what Bay FM says about the races. It lay on the map and on the receipt (the playthrough bots, 2026-12-24).
  const call = page.locator("#race-caption");
  await call.evaluate(el => {
    el.replaceChildren(Object.assign(document.createElement("small"), { textContent: "BAY FM" }), "Bay FM traffic. A hot pink Spider wants a race. Honk if you want it.");
    el.removeAttribute("hidden");
  });
  await checkLayout(page.locator("#notice"), call);
  await call.evaluate(el => el.setAttribute("hidden", ""));

  // A live radio line can arrive independently while the receipt is on screen.
  const toggle = page.getByRole("button", { name: "Bay FM captions" });
  await page.evaluate(() => {
    document.getElementById("caption-toggle")!.hidden = false;
    const line = document.getElementById("bayfm-line")!;
    line.hidden = false;
    line.textContent = "Bay FM. Next stop, the Ferry Building.";
  });
  await expect(page.locator("#sticky-next")).toBeHidden();
  await checkLayout(toggle, page.locator("#notice"));
  await toggle.evaluate(el => el.setAttribute("aria-expanded", "true"));
  await checkLayout(page.locator("#bayfm-line"), toggle);
  await page.evaluate(() => {
    document.getElementById("caption-toggle")!.hidden = true;
    document.getElementById("bayfm-line")!.hidden = true;
  });
  await expect(page.locator("#sticky-next")).toBeVisible();

  const shortcut = page.locator("#sticky-race");
  // Direct starts have a real Ferry marker but no opening shortcut to suppress its label.
  await load("direct");
  expect(await page.locator("#map").evaluate((canvas: HTMLCanvasElement) => {
    const { width, height } = canvas;
    return canvas.getContext("2d")!.getImageData(0, 0, width, height).data.some(value => value !== 0);
  })).toBe(true);
  await expect(page.locator("#sticky-next")).toBeHidden();
  await checkLayout(hail, page.locator("#race-start"));
  const interact = page.locator("#touch-interact");
  await interact.evaluate(el => { el.textContent = "Get in taxi"; el.removeAttribute("hidden"); });
  await page.clock.runFor(32);
  await expect(page.locator("#sticky-next")).toBeHidden();
  await checkLayout(hail, interact);

  await load("free");
  await expect(shortcut).toBeHidden();
  await expect(page.locator("#sticky-next")).toBeHidden();
  await checkLayout(page.locator("#hail"), page.locator("#race-start"));
  await page.evaluate(() => {
    document.getElementById("caption-toggle")!.hidden = false;
    const line = document.getElementById("bayfm-line")!;
    line.hidden = false;
    line.textContent = "Bay FM. Next stop, the Ferry Building.";
  });
  await page.clock.runFor(32);
  await expect(shortcut).toBeHidden();
  await checkLayout(toggle, page.locator("#race-start"));
  await toggle.evaluate(el => el.setAttribute("aria-expanded", "true"));
  await checkLayout(page.locator("#bayfm-line"), toggle);
  await page.locator("#options").evaluate(el => el.removeAttribute("hidden"));
  await expect(shortcut).toBeVisible();
  await expect(page.locator("#pg-open")).toBeHidden();
  await shortcut.tap();
  await expect(page.locator("#options")).toBeHidden();
});

test("a fare shift's box, Dax's challenge and the end of a fare lie on no touch control, whichever way the phone is held", async ({ page }) => {
  // Found by the playthrough bots (2026-12-24): the box with the clock lay on "Take the wheel", Drift and
  // Boost of an upright iPhone, and on "Get out" of one held sideways. Dax's card lay on "Get out", on
  // "Playground" and on his own words. The stars of a fare lay on the rider's last words, "Next fare" on the box.
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 1000));
  await page.route("**/waterfront/main.js*", route => route.fulfill({
    contentType: "text/javascript",
    body: `
      import { attachSticky, openingGrid } from '/waterfront/sticky/index.js';
      import { attachLivelyFares } from '/waterfront/lively-fares/index.js';
      import { STAKE_CARD } from '/waterfront/race/state.mjs';
      const $ = id => document.getElementById(id);
      const roads = await fetch('/tiles/sf/roads.json').then(r => r.json());
      const car = { ...openingGrid(roads), speed: 0 };
      $('race-card-text').textContent = STAKE_CARD;
      const fare = { tripId: 1, phase: 'drop', pickup: { ...car, s: 0 }, drop: { ...car, s: 800 } };
      const get = () => ({ mode: 'driver', car, fare, rider: 'boarded', target: { x: car.x, z: car.z + 800 } });
      document.body.classList.add('city-ready', 'city-shown', 'playing');
      $('intro').hidden = true;
      $('hud').hidden = false;
      const sticky = attachSticky({ $, roads, get, race: { info: () => ({ phase: 'idle' }), previewOpening() {} },
        meter: { adjust() {} }, act: { requestRider() {} }, touchScreen: matchMedia('(pointer: coarse)') });
      attachLivelyFares({ get });
      sticky.beginShift();
      window.dispatchEvent(new CustomEvent('trip', { detail: { tripId: 1, phase: 'drop', rider: 'boarded' } }));
    `,
  }));
  const cdp = await page.context().newCDPSession(page);
  await page.goto("/waterfront/?opening=0");
  const box = page.locator("#sticky-fare"), card = page.locator("#race-card");
  await expect(box).toBeAttached();
  await page.clock.runFor(100);
  await expect(box).toBeVisible();
  // The fullest screen: the longest words of the box, a message, a line of Bay FM, and the two buttons for a car that stands.
  await page.evaluate(() => {
    const text = (selector: string, value: string) => {
      const el = document.querySelector<HTMLElement>(selector)!;
      el.textContent = value;
      el.hidden = false;
    };
    text("#sticky-fare .cash", "$1,234");
    text("#sticky-fare .combo", "×5");
    document.querySelector("#sticky-fare .combo")!.className = "combo x5";
    text("#sticky-fare .clock", "12:34");
    text("#sticky-fare .moves", "Startled a walker · combo lost");
    text("#notice", "Drop off on Marina Boulevard · 413 s");
    text("#lively-caption", "First time in San Francisco! The scenic way, please. Slowly.");
    text("#race-caption", "Bay FM. Next stop, the Ferry Building.");
    text("#touch-interact", "Get out");
    text("#sticky-take", "Take the wheel");
    // (the longest result of the bump meter, waterfront/bumps: the whole pay, the face, the bumps and the tip)
    document.querySelector("#lively-tip")!.innerHTML = "+$133.37<small class=\"bumps\"><i></i>12 bumps · Tip $20</small>";
    document.querySelector("#lively-rating")!.innerHTML = "<i>★★★★★</i> Stylish!";
  });
  await page.addStyleTag({ content: "#lively-layer * { transition: none !important; animation: none !important; }" });
  const signs = page.locator("#lively-tip, #lively-rating, #lively-next");
  /** Put a message and a rider's words on the screen; returns the ones that were there. */
  const words = (message: string, rider: string) => page.evaluate(([message, rider]) => {
    const swap = (id: string, text: string) => { const el = document.getElementById(id)!, was = el.textContent!; el.textContent = text; return was; };
    return [swap("notice", message), swap("lively-caption", rider)] as [string, string];
  }, [message, rider] as const);
  for (const [width, height, top, right, bottom, left] of [
    [320, 568, 0, 0, 0, 0], [375, 553, 0, 0, 0, 0], [390, 844, 44, 0, 34, 0], [480, 840, 24, 0, 20, 0],
    [568, 320, 0, 0, 0, 0], [667, 325, 0, 0, 0, 0], [812, 375, 0, 44, 21, 44], [844, 390, 0, 47, 21, 47],
    [820, 1180, 24, 0, 20, 0], [1180, 820, 24, 0, 20, 0],
  ] as const) {
    await page.setViewportSize({ width, height });
    await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top, right, bottom, left } });
    await expectInsideSafeArea(box, { left, right: width - right, top, bottom: height - bottom });
    const covers = (el: HTMLElement) => {
      const a = el.getBoundingClientRect();
      return [...document.querySelectorAll<HTMLElement>("#touch input, #touch button, #touch-interact, #sticky-take, #sticky-fare, #hud nav button, #hud header, #navcard, #meter, #notice, #lively-caption, #race-caption")]
        .filter(other => {
          const b = other.getBoundingClientRect();
          return other !== el && b.width > 0 && getComputedStyle(other).visibility !== "hidden" && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        }).map(other => other.id || other.textContent!.trim());
    };
    expect(await box.evaluate(covers), `${width} × ${height}: the box lies on these`).toEqual([]);
    await card.evaluate((el: HTMLElement) => { el.hidden = false; });
    await expectInsideSafeArea(card, { left, right: width - right, top, bottom: height - bottom });
    expect(await card.evaluate(covers), `${width} × ${height}: Dax's card lies on these`).toEqual([]);
    expect(await card.evaluate(el => el.scrollHeight - el.clientHeight), `${width} × ${height}: the card cuts off its words`).toBe(0);
    await card.evaluate((el: HTMLElement) => { el.hidden = true; });
    // The end of a shift, and the longest line of the tutorial: not on a button of the drive.
    for (const id of ["shift-stand-in", "sticky-coach"]) {
      await page.evaluate(id => {
        const el = document.createElement("div");
        el.id = id;
        if (id === "sticky-coach") el.textContent = "Fort Point before the clock runs out";
        else {
          el.className = "sticky-card";
          el.dataset.kind = "sticky-shift-card";
          el.innerHTML = '<small>5 fares · 5:01</small><h2>Shift total $1,234<span class="best">New best!</span></h2><div class="fares">$156 ×2  ·  $160 ×2  ·  $252 ×3  ·  $340 ×4  ·  $326 ×5</div><div class="choices"><button class="go">Again</button><button>Race</button><button>Drive free</button></div>';
        }
        document.getElementById("sticky-layer")!.append(el);
      }, id);
      const piece = page.locator("#" + id);
      await expectInsideSafeArea(piece, { left, right: width - right, top, bottom: height - bottom });
      const on = await piece.evaluate((el: HTMLElement) => {
        const a = el.getBoundingClientRect();
        return [...document.querySelectorAll<HTMLElement>("#touch input, #touch button, #touch-interact, #hud nav button")].filter(other => {
          const b = other.getBoundingClientRect();
          return b.width > 0 && getComputedStyle(other).visibility !== "hidden" && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        }).map(other => other.id || other.textContent!.trim());
      });
      expect.soft(on, `${width} × ${height}: ${id} lies on these buttons`).toEqual([]);
      await piece.evaluate(el => el.remove());
    }
    // The end of a fare: the tip, then the stars, then "Next fare" in the tip's place. The arrow went with the rider.
    const pointing = (on: boolean) => page.evaluate((on) => { document.getElementById("sticky-arrow")!.hidden = !on; }, on);
    await pointing(false);
    const before = await words("Fare paid · $14.59 of $18.59", "My grandma takes corners better. She walks.");
    await signs.evaluateAll(all => { for (const el of all) el.classList.add("on"); });
    for (const [first, second] of [["tip", "rating"], ["next", "rating"], ["rating", "tip"]]) {
      const sign = page.locator("#lively-" + first);
      await expectInsideSafeArea(sign, { left, right: width - right, top, bottom: height - bottom });
      expect(await sign.evaluate(covers), `${width} × ${height}: #lively-${first} lies on these`).toEqual([]);
      const a = (await sign.boundingBox())!, b = (await page.locator("#lively-" + second).boundingBox())!;
      expect(a.y + a.height <= b.y || b.y + b.height <= a.y, `${width} × ${height}: #lively-${first} lies on #lively-${second}`).toBe(true);
    }
    await signs.evaluateAll(all => { for (const el of all) el.classList.remove("on"); });
    await words(...before);
    await pointing(true);
  }
});

test("the result of a race leaves the thumbs free, whichever way the phone is held", async ({ page }) => {
  // Found by the playthrough robots in Chrome (2026-12-24): for its ten seconds the card lay on the right stick, Drift and
  // Boost of a phone held sideways, "Playground" lay on its words, and its buttons were 32 px high.
  await page.route("**/waterfront/main.js*", route => route.fulfill({
    contentType: "text/javascript",
    body: `
      import { prizeResult } from '/waterfront/race/ladder.mjs';
      const $ = id => document.getElementById(id);
      document.body.classList.add('city-ready', 'city-shown', 'playing');
      $('intro').hidden = true;
      $('hud').hidden = $('race-card').hidden = $('race-actions').hidden = $('race-next').hidden = false;
      $('race-card').classList.add('result');
      $('race-card-title').textContent = '10th OF 24';
      $('race-card-text').textContent = 'Alamo Square and the Panhandle. Level 10. ' + prizeResult(-100000);
      $('race-next').textContent = 'Next: Level 2 · Alamo Square and the Panhandle';
      $('race-actions').insertAdjacentHTML('afterbegin', '<button id="progress-rematch" hidden>Rematch Juno · no stake</button>');
      $('race-card-lines').replaceChildren(...[['Prize', '−$1,000'], ['Balance', '−$1,260'], ['Time', '2:00.4'], ['Best time', 'New best by 12.3 s'],
        ['1. Dax', '1:52.0'], ['9. Marguerite', '+7.9 s'], ['10. You', '+8.4 s'], ['11. Bartholomew', 'not in'], ['Rematch', 'Juno asks · Alamo Square and the Panhandle'], ['Car', 'Stock car']].map(([k, v]) => {
        const row = document.createElement('div');
        row.append(Object.assign(document.createElement('span'), { textContent: k }), Object.assign(document.createElement('b'), { textContent: v }));
        return row;
      }));
      $('notice').textContent = 'Honk for a rematch';
      $('race-caption').textContent = 'You’re a thousand down. I’d call it tuition.';
      $('notice').hidden = $('race-caption').hidden = false;
      document.body.insertAdjacentHTML('beforeend', '<button id="pg-open">Playground</button>');
    `,
  }));
  await page.goto("/waterfront/");
  await expect(page.locator("#race-card")).toBeVisible();
  await fullDriveScreen(page);
  const hold = await phoneHolder(page), card = page.locator("#race-card"), buttons = card.getByRole("button");
  for (const screen of [...PHONE_SCREENS, [320, 568, 0, 0, 0, 0], [568, 320, 0, 0, 0, 0], [802, 293, 0, 0, 0, 0], [820, 1180, 24, 0, 20, 0], [1180, 820, 24, 0, 20, 0]] as unknown as PhoneScreen[]) {
    await hold(screen);
    const where = `${screen[0]} × ${screen[1]}`;
    // (with a rival's offer the card has a fourth button; held sideways it stands in the place of the other rematch)
    for (const offer of [false, true]) {
      await page.locator("#progress-rematch").evaluate((el: HTMLElement, on) => { el.hidden = !on; }, offer);
      expect(await misplaced(page, screen, "#race-card", PHONE_CONTROLS + ", #pg-open, #notice, #race-caption")).toEqual([]);
      const edge = (await card.boundingBox())!;
      expect(await buttons.count(), where).toBeGreaterThanOrEqual(3);
      for (const button of await buttons.all()) {
        const box = (await button.boundingBox())!, name = `${where}: ${await button.textContent()}`;
        expect(Math.min(box.width, box.height), name).toBeGreaterThanOrEqual(44);
        expect(box.y + box.height, `${name} is all on the card`).toBeLessThanOrEqual(edge.y + edge.height - 3);
        expect(await button.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight), `${name} shows its words`).toBe(true);
      }
    }
    // Every line can be reached: the lines scroll under the thumb.
    const lines = page.locator("#race-card-lines");
    expect(await lines.evaluate(el => { el.scrollTop = el.scrollHeight; const last = el.lastElementChild!.getBoundingClientRect(), box = el.getBoundingClientRect(); el.scrollTop = 0; return last.bottom <= box.bottom + 1; }), where).toBe(true);
  }
});

test("Dax's chase after a race leaves the sticks and the speed free, whichever way the phone is held", async ({ page }) => {
  // Found by the playthrough robots in Chrome (2026-12-24): his card stood at the bottom of the screen. It lay on the speed, the
  // boost and the car of a phone held sideways, and on both sticks of one held upright, and "Pull over" was 25 px high.
  await page.route("**/waterfront/main.js*", route => route.fulfill({
    contentType: "text/javascript",
    body: `
      import { chaseHud } from '/waterfront/race/story.js';
      const $ = id => document.getElementById(id);
      document.body.classList.add('city-ready', 'playing');
      $('intro').hidden = true;
      $('hud').hidden = $('notice').hidden = $('race-caption').hidden = false;
      $('notice').textContent = 'Dax caught you. The $1,000 stands.';
      $('race-caption').innerHTML = '<small>DAX</small>Leaving without paying? Make it to Fort Point and we’ll call it even.';
      const hud = chaseHud(document, () => {});
      hud.box.hidden = false;
      document.body.append(hud.box);
      document.body.insertAdjacentHTML('beforeend', '<button id="pg-open">Playground</button>');
      globalThis.chaseShows = (words, button) => { hud.text.textContent = words; hud.out.textContent = button; hud.out.hidden = !button; };
    `,
  }));
  await page.goto("/waterfront/");
  const card = page.locator("#race-chase"), out = page.locator("#race-chase-out");
  await expect(card).toBeVisible();
  await fullDriveScreen(page);
  const hold = await phoneHolder(page);
  for (const screen of [...PHONE_SCREENS, [320, 568, 0, 0, 0, 0], [568, 320, 0, 0, 0, 0], [802, 293, 0, 0, 0, 0], [820, 1180, 24, 0, 20, 0], [1180, 820, 24, 0, 20, 0]] as unknown as PhoneScreen[]) {
    await hold(screen);
    const where = `${screen[0]} × ${screen[1]}`;
    for (const [words, button] of [["Lose Dax · 1,250 ft back · 1:44", "Pull over"], ["Catch Dax · 1,250 ft ahead · 1:44", "Let him go"], ["Run! Make Fort Point and the $1,000 is forgotten", ""]] as const) {
      await page.evaluate(([w, b]) => (globalThis as unknown as { chaseShows(w: string, b: string): void }).chaseShows(w, b), [words, button] as const);
      expect(await misplaced(page, screen, "#race-chase, #race-caption, #notice", PHONE_CONTROLS + ", #pg-open")).toEqual([]);
      if (!button) continue;
      const box = (await out.boundingBox())!;
      expect(Math.min(box.width, box.height), `${where}: ${button}`).toBeGreaterThanOrEqual(44);
    }
  }
});

test("a phone player gets out of the list of races without a race, whichever way the phone is held", async ({ page }) => {
  // Found by the playthrough bots (2026-12-24): only Escape closed the list, and a phone has no such key. The next tap started a race.
  await page.route("**/waterfront/main.js*", route => route.fulfill({
    contentType: "text/javascript",
    body: `
      import { createCourseMenu } from '/waterfront/race/field-game.js';
      const $ = id => document.getElementById(id);
      document.body.classList.add('city-ready', 'city-shown', 'playing');
      $('intro').hidden = true;
      $('hud').hidden = $('race-start').hidden = $('touch-interact').hidden = false;
      $('race-start').textContent = 'Race';
      const route = { at: s => ({ x: s, z: s * s / 900 }) };
      const courses = Array.from({ length: 12 }, (_, i) => ({ id: 'c' + i, name: 'Course ' + (i + 1), level: i, length: 3000, laps: 1, start: 0, finish: 900, route, startPose: { x: i * 500, z: 0 } }));
      window.picked = [];
      const list = window.raceList = createCourseMenu({ onPick: id => window.picked.push(id) });
      $('race-start').onclick = () => (list.isOpen() ? list.pickSelected() : list.open(courses, 0, 0));
    `,
  }));
  await page.setViewportSize({ width: 863, height: 360 });
  await page.goto("/waterfront/");
  const list = page.locator("#race-courses"), rows = list.locator("button[data-course]"), close = list.getByRole("button", { name: "Close" });
  const sticks = page.locator("#touch .thumbstick").first();
  await expect(sticks).toBeVisible();
  for (const [width, height] of [[863, 360], [802, 293], [412, 839]] as const) {
    await test.step(`${width} × ${height}`, async () => {
      await page.setViewportSize({ width, height });
      const screen = { left: 0, right: width, top: 0, bottom: height };
      await page.locator("#race-start").tap();
      await expect(rows).toHaveCount(12);
      await expectInsideSafeArea(list, screen);
      expect((await list.boundingBox())!.height, "the list uses the height of the screen").toBeGreaterThan(height - 24);
      await expect(sticks, "the driving controls wait under the list").toBeHidden();
      const first = (await rows.first().boundingBox())!, head = (await close.boundingBox())!;
      expect(first.y, "the first course stands clear of the list's head").toBeGreaterThanOrEqual(head.y + head.height);
      // the last course is in reach, and the way out stays on the screen beside it
      await rows.last().scrollIntoViewIfNeeded();
      await expectInsideSafeArea(rows.last(), screen);
      await expectInsideSafeArea(close, screen);
      const button = (await close.boundingBox())!;
      expect(Math.min(button.width, button.height)).toBeGreaterThanOrEqual(44);
      await close.tap();
      await expect(list).toBeHidden();
      await expect(sticks).toBeVisible();
      // a tap on the street beside it does the same
      await page.locator("#race-start").tap();
      await expect(list).toBeVisible();
      await page.touchscreen.tap(4, height / 2);
      await expect(list).toBeHidden();
    });
  }
  expect(await page.evaluate(() => (window as unknown as { picked: string[] }).picked), "no race started").toEqual([]);
  await page.locator("#race-start").tap();
  await rows.nth(1).tap();
  expect(await page.evaluate(() => (window as unknown as { picked: string[] }).picked)).toEqual(["c1"]);
});

test("Drive free restores the menu race once the last passenger has left", async ({ page }) => {
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 1000));
  await page.route("**/waterfront/main.js*", route => route.fulfill({
    contentType: "text/javascript",
    body: `
      import { attachSticky, openingGrid } from '/waterfront/sticky/index.js';
      import { attachLivelyFares } from '/waterfront/lively-fares/index.js';
      import { fareTarget } from '/waterfront/journey.mjs';
      const $ = id => document.getElementById(id);
      const roads = await fetch('/tiles/sf/roads.json').then(r => r.json());
      const car = { ...openingGrid(roads), speed: 0 };
      const state = { mode: 'driver', car };
      $('intro').hidden = true;
      $('hud').hidden = false;
      addEventListener('air', ({ detail }) => { car.grounded = !detail; });
      addEventListener('trip', ({ detail: { tripId, phase, rider } }) => {
        state.rider = rider;
        if (!phase) return; // Completed fares stay on the meter as the passenger walks away.
        state.fare = { tripId, phase, pickup: { ...car, s: 0 }, drop: { ...car, s: 800 } };
        if (phase === 'complete') state.receipt = { amount: 1500 };
      });
      attachSticky({ $, roads, get: () => ({ ...state, target: fareTarget(state.fare) }),
        race: { info: () => ({ phase: 'idle' }), previewOpening() {} },
        meter: { adjust() {} }, act: { requestRider() {} } });
      attachLivelyFares({ get: () => state });
    `,
  }));
  await page.goto("/waterfront/?opening=1");
  const shortcut = page.locator("#sticky-race");
  await expect(shortcut).toBeAttached();
  async function step(tripId: number, rider: string, phase?: string) {
    await page.evaluate(detail => window.dispatchEvent(new CustomEvent("trip", { detail })), { tripId, phase, rider });
    await page.clock.runFor(32);
  }
  for (let id = 1; id <= 5; id++) {
    await step(id, "waiting", "pickup");
    await expect(shortcut).toHaveJSProperty("hidden", true);
    await step(id, "boarded", "drop");
    await expect(shortcut).toHaveJSProperty("hidden", true);
    await step(id, "boarded", "complete");
    if (id === 1) {
      // The shift and payment animations can still be visible as the countdown starts, and so can the combo, which shows with a
      // new move: the car has just landed from a jump.
      await step(id, "walking-off");
      await page.setViewportSize({ width: 480, height: 320 });
      const air = (up: boolean) => page.evaluate(detail => window.dispatchEvent(new CustomEvent("air", { detail })), up);
      await air(true);
      await page.clock.runFor(700);
      await air(false);
      await page.clock.runFor(200);
      const overlays = page.locator("#lively-rating.on, #lively-tip.on, #sticky-fare");
      await expect(overlays).toHaveCount(3);
      await expect(overlays.filter({ visible: true })).toHaveCount(3);
      await page.locator("#race-status").evaluate(el => el.removeAttribute("hidden"));
      await expect(page.locator("#lively-caption")).toBeVisible();
      await expect(overlays.filter({ visible: true })).toHaveCount(0);
      await page.locator("#race-status").evaluate(el => el.setAttribute("hidden", ""));
      await expect(overlays.filter({ visible: true })).toHaveCount(3);
      // The menu opens above them: the fare box used to cover "Cancel fare".
      await page.locator("#options").evaluate(el => el.removeAttribute("hidden"));
      expect(await paintedOver(page, "#options")).toEqual([]);
      await page.locator("#options").evaluate(el => el.setAttribute("hidden", ""));
    }
  }
  await page.getByRole("button", { name: "Drive free" }).tap();
  await page.locator("#options").evaluate(el => el.removeAttribute("hidden"));
  for (const rider of ["boarded", "exiting", "alighting"]) {
    await step(5, rider);
    await expect(shortcut).toBeHidden();
  }
  await step(5, "walking-off");
  await expect(shortcut).toBeVisible();
  // A fare without a metered trip ID has a target but starts no shift.
  for (const phase of ["pickup", "drop"]) {
    await step(0, "gone", phase);
    await expect(shortcut).toBeHidden();
  }
  await step(0, "gone", "expired");
  await expect(shortcut).toBeVisible();
});

test.describe("keyboard and mouse", () => {
  test.use({ isMobile: false, hasTouch: false });

  for (const [device, key] of [["keys", "Shift"], ["pad", "A"]] as const) {
    test(`desktop races fold Bay FM while free driving keeps the full transcript (${key})`, async ({ page }) => {
      await mountRaceHud(page);
      await page.goto(`/waterfront/?boost=${device}&best=209`);
      await expect(page.locator("#race-nos-hint kbd")).toHaveText(key);
      await expect(page.locator("#race-nos-hint kbd")).toBeVisible();
      await expect(page.locator("#race-pay")).toBeVisible();
      await expect(page.locator("#sticky-toast b")).toHaveText("Ferry Building");
      const toggle = page.getByRole("button", { name: "Bay FM captions" });
      const line = page.locator("#bayfm-line");
      await showMarinaRadio(page);
      for (const [width, height] of [
        [1440, 900], [960, 540], [800, 600], [768, 432], [680, 500], [641, 420],
        [600, 460], [600, 459], [600, 420], [600, 360],
      ] as const) {
        await page.setViewportSize({ width, height });
        // The geometry fixture replaces main.js, including the click handler.
        await toggle.evaluate(el => el.setAttribute("aria-expanded", "false"));
        await expect(line).toBeHidden();
        await toggle.click({ trial: true });
        await toggle.evaluate(el => el.setAttribute("aria-expanded", "true"));
        await expect(line).toBeVisible();
        const overlap = await page.evaluate(() => {
          const notice = document.getElementById("notice")!;
          notice.textContent = "Wrong way";
          const boxes = ["navcard", "meter", "race-pay", "sticky-toast", "caption-toggle", "notice", "bayfm-line", "race-nos-hint"];
          const hits = [];
          for (const hidden of [true, false]) {
            notice.hidden = hidden;
            const rects = boxes.map(id => document.getElementById(id)!.getBoundingClientRect());
            for (const [i, a] of rects.entries()) {
              if (!a.width || !a.height) continue;
              for (let j = i + 1; j < rects.length; j++) {
                const b = rects[j]!;
                if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top)
                  hits.push([boxes[i], boxes[j], notice.hidden ? "no notice" : "notice"]);
              }
            }
          }
          notice.hidden = true;
          return hits;
        });
        expect.soft(overlap, `${width} × ${height}`).toEqual([]);
        await expect(page.locator("#sticky-toast b")).toBeVisible();
        if (height >= 420) {
          const hint = (await page.locator("#race-nos-hint").boundingBox())!;
          const pay = (await page.locator("#race-pay").boundingBox())!;
          // The centered chase camera puts the cab between the HUD panels.
          expect.soft(hint.x, `${width} × ${height}`).toBeGreaterThan(width * .68);
          expect(hint.y + hint.height).toBeLessThan(pay.y);
        }
      }
      await toggle.evaluate(el => el.setAttribute("aria-expanded", "false"));
      await page.locator("#race-status").evaluate(el => el.setAttribute("hidden", ""));
      await expect(toggle).toBeHidden();
      await expect(line).toBeVisible();
    });
  }

  test("desktop race position and clock fit between the location and Photo, Multiplayer and Menu", async ({ page }) => {
    await mountRaceHud(page);
    await page.goto("/waterfront/?best=209");
    await page.addStyleTag({ url: "/waterfront/album/album.css" });
    await page.evaluate(() => {
      document.getElementById("race-place")!.textContent = "4th of 8";
      document.getElementById("race-gap")!.textContent = "▲ Juno Reyes 0.2\u00a0s · ▼ Wes Pemberton 0.0\u00a0s";
      document.getElementById("race-clock")!.textContent = "0:07.2 · 4.7 km to go";
    });
    const rank = page.locator("#race-status");
    await rank.press("Enter");
    await expect(rank).toBeFocused();
    await expect(page.locator("#race-standings")).toBeVisible();
    await page.keyboard.press("Space");
    await expect(page.locator("#race-standings")).toBeHidden();
    await rank.click();
    await expect(rank).not.toBeFocused();
    await expect(page.locator("#race-standings")).toBeVisible();
    for (const [width, height] of [[1440, 900], [1152, 720], [1024, 768], [800, 600], [600, 420]] as const) {
      await page.setViewportSize({ width, height });
      const status = page.locator("#race-status");
      await expect(status).toBeVisible();
      const bounds = await status.evaluate(el => {
        const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
        const bar = el.getBoundingClientRect();
        return {
          left: bar.left - box("#hud header").right,
          right: box("#hud nav").left - bar.right,
          overflow: el.scrollWidth - el.clientWidth,
        };
      });
      expect(bounds.left, String(width)).toBeGreaterThan(0);
      expect(bounds.right, String(width)).toBeGreaterThan(0);
      expect(bounds.overflow, String(width)).toBeLessThanOrEqual(1);
      for (const id of ["race-place", "race-gap", "race-clock", "album-photo-btn", "mp-open", "menu"]) {
        await expect(page.locator(`#${id}`)).toBeVisible();
      }
    }
  });

  test("Ride Along leaves the F prompt, first hint and Bay FM clear", async ({ page }) => {
    await page.clock.install();
    await page.clock.pauseAt(new Date(Date.now() + 1000));
    await page.route("**/waterfront/main.js*", route => route.fulfill({
      contentType: "text/javascript",
      body: `
        import { createPrompt } from '/waterfront/any-car/index.js';
        const $ = id => document.getElementById(id);
        $('intro').hidden = true;
        $('hud').hidden = $('notice').hidden = $('sticky-take').hidden = false;
        $('notice').textContent = 'Riding along · steer to take over';
        const prompt = createPrompt($('hud-messages'));
        prompt.set('F · Get out', true);
        prompt.hint();
        globalThis.anyCar = prompt;
      `,
    }));
    // The prompt and the one-time hint name the same button, so one of them shows: the hint waits until there is no prompt.
    for (const [shows, waits] of [["#act-prompt", "#act-hint"], ["#act-hint", "#act-prompt"]] as const) for (const radio of [false, true]) {
      if (!radio) {
        await page.goto("/waterfront/");
        await expect(page.locator("#act-prompt")).toBeVisible();
        if (shows === "#act-hint") await page.evaluate(() => { const prompt = (globalThis as any).anyCar; prompt.hide(); prompt.hint(); });
      } else await showMarinaRadio(page);
      for (const [width, height] of [[1280, 720], [640, 480]] as const) {
        await page.setViewportSize({ width, height });
        await expect(page.locator(shows)).toBeVisible();
        await expect(page.locator(waits)).toBeHidden();
        const messages = page.locator(":is(#sticky-take, #act-prompt, #act-hint, #bayfm-line, #notice):visible");
        await expect(messages).toHaveCount(radio ? 4 : 3);
        const boxes = await messages.evaluateAll(nodes => nodes.map(el => el.getBoundingClientRect()).sort((a, b) => a.y - b.y));
        for (const [i, box] of boxes.entries()) {
          expect(box.y).toBeGreaterThanOrEqual(boxes[i - 1]?.bottom ?? 0);
          expect(box.bottom).toBeLessThanOrEqual(height);
        }
        await page.locator("#sticky-take").click({ trial: true });
      }
    }
  });

  test("the Menu names its keys at a computer", async ({ page }) => {
    const menu = await wholeMenu(page);
    for (const label of ["Get out · F", "Bay FM off · B", "Weather · V", "Sound on · 0"]) expect(menu.words).toContain(label);
    expect(menu.folds).toContain("Controls");
    // (a player at the keyboard read "Start a race: View", a controller's button: owner, 2026-12-24)
    expect(menu.guide).toEqual(["Driving", "Fares & races", "On foot", "Camera & sound"]);
    expect(menu.words).toMatch(/Start a race · T/);
    expect((await wholeMenu(page, true)).guide).toEqual(["Driving", "Fares & races", "On foot", "Camera & sound", "Controller", "Controller menu"]);
  });

  test("touch actions stay off the desktop HUD even in a narrow window, and the fare button stays on", async ({ page }) => {
    await page.route("**/waterfront/main.js*", route =>
      route.fulfill({ contentType: "text/javascript", body: "" }));
    await page.goto("/waterfront/");
    // Model an idle cab with every touch action available in the game state.
    await page.evaluate(() => {
      document.getElementById("intro")!.hidden = true;
      for (const id of ["hud", "race-start", "hail", "touch-interact"]) {
        document.getElementById(id)!.hidden = false;
      }
      document.body.classList.add("playing");
    });
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 844 });
      for (const id of ["touch", "touch-interact"]) {
        await expect(page.locator(`#${id}`)).toBeHidden();
      }
      // (owner, 2026-12-24, on his Mac: "how do you actually start a race?" The button was hidden there)
      await expect(page.locator("#race-start")).toBeVisible();
      // (the only words on a computer that say how to find a fare: "Find a fare · E", under the map)
      await expect(page.locator("#hail")).toBeVisible();
      await expect(page.locator("#map")).toBeVisible();
    }
  });
});

test("a race finish survives reload on the mobile leaderboard", async ({ page }) => {
  const { startBoard } = await import("../../server/leaderboard/test/helpers.mjs");
  const board = await startBoard();
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    // Use the shipping page and widgets. Replace only the costly 3D bootstrap with race events
    // in the exact format race.info() emits. All requests go to a real, isolated local board.
    await page.route("**/waterfront/main.js*", route => route.fulfill({
      contentType: "text/javascript",
      body: `${readyMenu}
        import { attachProfile } from '/waterfront/profile/index.js';
        window.raceState = { phase: 'idle' };
        attachProfile({ race: { info: () => window.raceState }, pollMs: 50 });`,
    }));
    let creates = 0, runPosts = 0;
    page.on("request", request => {
      if (request.url() === board.base + "/players" && request.method() === "POST") creates++;
      if (request.url().startsWith(board.base + "/runs") && request.method() === "POST") runPosts++;
    });
    await page.goto(`/waterfront/?board=1&boardUrl=${encodeURIComponent(board.base)}`);
    const result = page.getByRole("status", { name: "Race result" });
    // The Marina opener keeps its own best without joining or writing to the shared board.
    await page.evaluate(() => {
      Object.assign(window, { raceState: { phase: "racing", raceId: 1, course: { id: "opening", name: "Ferry Building to Marina Boulevard" },
        field: { crossed: { player: 152.25 } } } });
    });
    await expect(result).toContainText("Local time only. No online ranking.");
    await expect(result).toContainText("2:32.25");
    await page.reload();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("fogcity.board.local.v1")!).bests))
      .toEqual({ "opening-ferry-marina-v3": 152250 });
    expect(runPosts).toBe(0);
    async function showBoard() {
      await page.getByRole("button", { name: "Options", exact: true }).tap();
      await page.locator(".mc-more-btn").tap();
    }
    await showBoard();
    const panel = page.locator(".board-panel");
    await expect(panel.locator("summary")).toHaveText("Leaderboard · fastest times");
    expect(creates).toBe(0);
    await panel.locator("summary").tap();
    await expect(panel.locator("summary")).toContainText(/-\d{4}/);
    const driverName = panel.getByRole("textbox", { name: "New driver name" });
    await driverName.fill("Fog Test Driver");
    await panel.getByRole("button", { name: "Rename" }).tap();
    await expect(panel.getByRole("status")).toContainText("Use 3 to 20");
    await driverName.fill("Fog-Test-Driver");
    await panel.getByRole("button", { name: "Rename" }).tap();
    await expect(panel.locator("summary")).toHaveText("Leaderboard · Fog-Test-Driver");
    const course = panel.getByRole("combobox", { name: "Race course" });
    await expect(course.locator('option[value^="opening"]')).toHaveCount(0);
    await course.selectOption("hills");
    await expect(panel.getByRole("list")).toHaveText("No times yet. Be the first.");
    const started = page.waitForResponse(r => r.url() === board.base + "/runs" && r.request().method() === "POST");
    await page.evaluate(() => {
      Object.assign(window, { raceState: { phase: "grid", raceId: 1, course: { id: "hills", name: "Russian Hill" } } });
    });
    expect((await started).status()).toBe(201);
    board.advance(68_000);
    const finished = page.waitForResponse(r => r.url() === board.base + "/runs/finish");
    await page.evaluate(() => {
      Object.assign(window, { raceState: { phase: "racing", raceId: 1, course: { id: "hills", name: "Russian Hill" },
        field: { crossed: { player: 61.25 } } } });
    });
    expect((await finished).status()).toBe(200);
    await expect(result).toContainText("#1 of 1");
    await expect(result).toContainText("1:01.25");
    await expect(panel.getByRole("list")).toContainText("Fog-Test-Driver");
    await page.reload();
    await showBoard();
    await expect(panel.locator("summary")).toHaveText("Leaderboard · Fog-Test-Driver");
    await panel.locator("summary").tap();
    await course.selectOption("hills");
    await expect(panel.getByRole("list")).toContainText("1:01.25");
    expect(creates).toBe(1);
    expect(runPosts).toBe(2);
  } finally {
    await board.close();
  }
});

test("the pause menu on a phone: every button is big enough for a finger, the first page fits, and More opens in sight", async ({ page }) => {
  // The real menu in its layers, with the two rows that other parts of the game add to its first page.
  await page.route("**/waterfront/main.js*", route => route.fulfill({
    contentType: "text/javascript",
    body: `
      import { attachMenuClean } from '/waterfront/menu-clean/index.js';
      import { attachMenuLayers } from '/waterfront/menu-layers/index.js';
      const drive = document.getElementById('opt-drive').parentElement;
      for (const [id, textContent] of [['menu-story', 'Story · Getaway driver'], ['progress-garage', 'Garage and shop']])
        drive.append(Object.assign(document.createElement('button'), { id, textContent }));
      attachMenuClean();
      attachMenuLayers();
      document.getElementById('intro').hidden = true;
      document.getElementById('hud').hidden = document.getElementById('options').hidden = false;
      document.body.classList.add('playing');
    `,
  }));
  const cdp = await page.context().newCDPSession(page);
  for (const [width, height, top, right, bottom, left] of PHONE_SCREENS) await test.step(`${width} × ${height}`, async () => {
    await page.setViewportSize({ width, height });
    await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top, right, bottom, left } });
    await page.goto("/waterfront/");
    const menu = page.locator("#options");
    await expect(menu.getByRole("tab", { name: "Drive" })).toBeVisible();
    const rows = menu.locator("#menu-race, #menu-story, #where-to, #progress-garage, #fare, .mc-pause-more > summary");
    await expect(rows.filter({ visible: true })).toHaveCount(6);
    // (Bigger rows must not push the sixth one out of sight. A small phone in a browser with its bars up may scroll a little.)
    const hidden = await menu.evaluate(el => el.scrollHeight - el.clientHeight);
    if (width > height) expect(hidden, "what the first page hides").toBeLessThanOrEqual(height >= 375 ? 0 : 24);
    // (What "More" holds must not lie out of sight, below the edge of the menu: not when it opens, and not when the menu opens again.)
    const more = menu.locator(".mc-pause-more"), open = () => more.evaluate(el => (el as HTMLDetailsElement).open);
    for (const opening of ["the first time", "the next time"]) await test.step(opening, async () => {
      if (!await open()) await more.locator("summary").tap();
      for (const row of ["#race-dax", "#walk", "#ride"]) await expect(more.locator(row)).toBeInViewport({ ratio: 1 });
      expect(await menu.evaluate(el => el.querySelector("#ride")!.getBoundingClientRect().bottom - el.getBoundingClientRect().bottom)).toBeLessThanOrEqual(0);
      for (const hidden of [true, false]) await menu.evaluate((el, hide) => { (el as HTMLElement).hidden = hide; }, hidden);
    });
    if (await open()) await more.locator("summary").tap();
    for (const tab of ["Drive", "Radio", "Settings"]) {
      await menu.getByRole("tab", { name: tab }).tap();
      const small = await menu.evaluate(el => [...el.querySelectorAll("button, select, summary, input")]
        .filter(b => b.checkVisibility()).map(b => ({ name: b.id || b.textContent!.trim(), box: b.getBoundingClientRect() }))
        .filter(({ box }) => box.height < 43.9 || box.width < 43.9).map(({ name, box }) => `${name} ${Math.round(box.width)} x ${Math.round(box.height)}`));
      expect(small, `${tab}: too small for a finger`).toEqual([]);
    }
  });
});
