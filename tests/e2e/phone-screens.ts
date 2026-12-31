import type { Page } from "@playwright/test";

/** Phones by the page they give the game: its width and height, then the notch, corners and home line (top, right, bottom, left). */
export const PHONE_SCREENS = [
  [375, 553, 0, 0, 0, 0], [390, 664, 0, 0, 0, 0], // (held upright in a browser with its bars)
  [390, 844, 47, 0, 34, 0], [440, 956, 62, 0, 34, 0], // (held upright, the whole screen)
  [667, 325, 0, 0, 0, 0], [844, 390, 0, 47, 21, 47], [874, 402, 0, 62, 20, 62], // (held sideways)
] as const;
export type PhoneScreen = (typeof PHONE_SCREENS)[number];
/** Tablets on their side and upright, with the app's whole screen: the status line above, the home line below. */
export const TABLET_SCREENS = [[1180, 820, 24, 0, 20, 0], [1366, 1024, 24, 0, 20, 0], [1024, 768, 20, 0, 0, 0], [820, 1180, 24, 0, 20, 0], [744, 1133, 24, 0, 20, 0]] as unknown as readonly PhoneScreen[];

/** The game's own place name, cash, buttons, sticks and street card on a phone (waterfront/style.css). */
export const PHONE_CONTROLS = "#hud nav button, #place, .shift-meter, #navcard, #trip-meter, #touch button, #touch .thumbstick, #touch-interact, #meter";

/** Show all that the game has at the top and on the left of a phone in a drive (a stand-in page starts without main.js, which does it). */
export async function fullDriveScreen(page: Page) {
  await page.addStyleTag({ url: "/waterfront/album/album.css" });
  await page.evaluate(() => {
    const $ = (id: string) => document.getElementById(id)!;
    for (const id of ["navcard", "hail", "race-start", "touch-interact"]) $(id).hidden = false;
    $("touch-interact").textContent = "Get out";
    $("race-start").textContent = "Race";
    $("place").textContent = "Financial District/South Beach"; // (the longest name of a district)
    $("earnings").textContent = "$1,364.06";
    $("ride-count").textContent = "12 rides";
    $("menu").insertAdjacentHTML("beforebegin", '<button id="album-photo-btn"><svg viewBox="0 0 24 24"></svg><span>Photo</span></button><button id="mp-open">Multiplayer</button>');
  });
}

/** The game's buttons as they are on foot (waterfront/main.js, syncWalkingControls()): one stick walks and turns. */
export const onFootScreen = (page: Page) => page.evaluate(() => {
  const $ = (id: string) => document.getElementById(id)!, key = (k: string) => document.querySelector<HTMLElement>(`#touch [data-key="${k}"]`)!;
  for (const id of ["meter", "hail", "race-start"]) $(id).hidden = true;
  $("drive-stick").parentElement!.hidden = true;
  for (const k of ["drift", "horn"]) key(k).hidden = true;
  $("jump").hidden = false;
  key("shift").textContent = "Run";
  $("touch-interact").textContent = "Get in";
});

/** Hold the open page as one phone after another: `await hold(PHONE_SCREENS[0])`. (The page needs isMobile and hasTouch.) */
export async function phoneHolder(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  return async ([width, height, top, right, bottom, left]: PhoneScreen) => {
    await page.setViewportSize({ width, height });
    await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top, right, bottom, left } });
    await page.evaluate(async () => { for (let i = 0; i < 3; i++) await new Promise((done) => requestAnimationFrame(done)); });
  };
}

/**
 * What is in a wrong place on this phone: each of `pieces` that shows and is not all in the safe part of the screen, or
 * stands on one of `controls` or on another piece. A player wants an empty list.
 */
export const misplaced = (page: Page, screen: PhoneScreen, pieces: string, controls = PHONE_CONTROLS): Promise<string[]> => page.evaluate(({ screen, pieces, controls }) => {
  const [width, height, top, right, bottom, left] = screen, wrong: string[] = [];
  const shown = (selector: string) => [...document.querySelectorAll(selector)]
    .filter((node) => node.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }))
    .map((node) => ({ node, box: node.getBoundingClientRect() })).filter(({ box }) => box.width > 2 && box.height > 2);
  const name = (node: Element) => node.id ? "#" + node.id : `#${node.closest("[id]")?.id} .${node.classList[0] ?? node.tagName}`;
  const meet = (a: DOMRect, b: DOMRect) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
  const mine = shown(pieces), game = shown(controls);
  for (const [i, { node, box }] of mine.entries()) {
    const at = [box.left, box.top, box.right, box.bottom].map(Math.round).join(" ");
    if (box.left < left - 1 || box.top < top - 1 || box.right > width - right + 1 || box.bottom > height - bottom + 1) wrong.push(`${name(node)} (${at}) leaves the safe part of ${width} × ${height}`);
    for (const other of [...game, ...mine.slice(i + 1)]) {
      if (!node.contains(other.node) && !other.node.contains(node) && meet(box, other.box)) wrong.push(`${name(node)} (${at}) is on ${name(other.node)} at ${width} × ${height}`);
    }
  }
  return wrong;
}, { screen, pieces, controls });
