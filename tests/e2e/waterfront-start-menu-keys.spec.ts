// The start menu with the arrow keys, on the shipping page: only the 3D part is replaced (issue 772). A player goes through every
// choice with the up and down arrows, also after typing a name, and what is typed in a box never leaves it.
import { expect, test, type Page } from "@playwright/test";

/** The shipping start menu without the city, as it stands once the city shows: with its Options open, or its first page (`options` false).
 *  The leaderboard answers at once, or while `__hold()` stands with `__release()`; `__sent` has every name that went to it. */
async function startMenu(page: Page, options = true) {
  await page.route("**/waterfront/main.js*", route => route.fulfill({
    contentType: "text/javascript",
    body: `
      import { attachMenuClean } from '/waterfront/menu-clean/index.js';
      import { nameKeeper } from '/waterfront/menu-clean/name.mjs';
      import { createProfilePanel } from '/waterfront/profile/panel.js';
      const player = { ok: true, data: { name: 'Quiet Otter' } };
      let line = Promise.resolve();
      window.__sent = [];
      window.__hold = () => { line = new Promise((done) => { window.__release = done; }); };
      const client = { name: 'Quiet Otter', online: true, off: false, signIn: async () => player, ensurePlayer: async () => player,
        top: async () => ({ ok: true, data: { entries: [] } }),
        rename: async (name) => { window.__sent.push(name); await line; client.name = name; return { ok: true, data: { name } }; } };
      createProfilePanel({ client, email: false, courses: [{ id: 'opening', name: 'Race to the Marina' }, { id: 'wharf', name: 'Wharf dash' }] });
      nameKeeper().useClient(client); // (as menu-layers/index.js does)
      // (the first page itself, with the row for a trainer, in a browser with Bluetooth)
      window.__menu = navigator.bluetooth ? await import('/waterfront/menu-starts/grid.js') : attachMenuClean();
      window.__game = []; // (the keys that reach the game behind the menu)
      addEventListener('keydown', (e) => window.__game.push(e.key));
      // (the card of today's shift as daily/index.js puts it into the menu: drawn each second, with a look at the controller in each frame)
      const { createDailyView } = await import('/waterfront/daily/daily-view.js');
      const day = createDailyView(), today = '2026-12-29';
      window.__shifts = 0;
      const board = () => day.boardPanel({ today, yesterday: '2026-12-28', tab: 'today', you: null, entries: [], boardOn: false, history: [] },
        { tab: board, close: () => day.closeSheet() });
      const card = () => day.showMenuCard({ day: today, rule: { id: 'clear', name: 'Clear day' }, streak: 0, best: 0, until: new Date().toISOString().slice(11, 19),
        ready: true, running: false, online: false, boardOn: false, stepsDone: 0 }, { start: () => { window.__shifts++; }, board });
      card(); setInterval(card, 1000);
      (function frame() { requestAnimationFrame(frame); day.gamepad(() => day.closeSheet()); })();
      document.getElementById('drive').disabled = false;
      document.body.classList.add('city-ready', 'city-shown');
    `,
  }));
  await page.goto("/waterfront/");
  if (!options) return;
  await page.locator("#start-options").click();
  await expect(page.locator("#start-name")).toBeVisible();
}
type Told = { __game: string[]; __sent: string[]; __shifts: number; __buttons: { pressed: boolean }[]; __hold(): void; __release(): void };
const told = (page: Page, what: "__game" | "__sent") => page.evaluate((key) => (window as unknown as Told)[key], what);
const focused = (page: Page) => page.evaluate(() => {
  const n = document.activeElement as HTMLElement | null;
  return !n || n === document.body ? "nothing" : n.id || n.textContent!.trim();
});

test("after typing a name the down arrow goes on to the next choice, and the name is kept", async ({ page }) => {
  await startMenu(page);
  await page.locator("#start-name").click();
  await page.keyboard.type("Ana");
  await page.keyboard.press("ArrowDown");
  expect(await focused(page)).toBe("Save");
  await expect(page.locator(".mc-start-name .note")).toHaveText(/^Ana/);
  // (and back up into the box, where the name still stands)
  await page.keyboard.press("ArrowUp");
  expect(await focused(page)).toBe("start-name");
  await expect(page.locator("#start-name")).toHaveValue("Ana");
  expect(await told(page, "__game")).toEqual([]);
});

test("a name on its way is sent once, and the arrows go on meanwhile", async ({ page }) => {
  await startMenu(page);
  await page.evaluate(() => (window as unknown as Told).__hold());
  await page.locator("#start-name").click();
  await page.keyboard.type("Ana");
  await page.keyboard.press("ArrowDown"); // (leaving the box sends it)
  expect(await focused(page)).toBe("Save");
  await expect.poll(() => told(page, "__sent")).toEqual(["Ana"]);
  await page.keyboard.press("Enter"); // (the same name once more, by the button)
  await page.keyboard.press("ArrowDown");
  const next = await focused(page);
  expect(["Save", "start-name", "nothing"]).not.toContain(next);
  await expect(page.locator(".mc-start-name .note")).toHaveText("");
  await page.evaluate(() => (window as unknown as Told).__release());
  await expect(page.locator(".mc-start-name .note")).toHaveText("Ana · saved");
  expect(await focused(page), "the answer moves nothing").toBe(next);
  expect(await told(page, "__sent")).toEqual(["Ana"]);
  expect(await told(page, "__game")).toEqual([]);
});

test("a click on Save with the mouse gives the keys back to the car, as Enter in the box does", async ({ page }) => {
  await startMenu(page);
  for (const [name, save] of [["Ana", () => page.locator(".mc-start-name button").click()], ["Bea", () => page.keyboard.press("Enter")]] as const) {
    await page.locator("#start-name").fill(name);
    await save();
    await expect(page.locator(".mc-start-name .note")).toHaveText(name + " · saved");
    expect(await focused(page), name).toBe("nothing");
    await page.keyboard.press("w");
  }
  expect(await told(page, "__sent")).toEqual(["Ana", "Bea"]);
  expect((await told(page, "__game")).filter((key) => key === "w")).toEqual(["w", "w"]);
});

test("while a word is still being put together the arrows, Enter and Escape belong to the box", async ({ page }) => {
  await startMenu(page);
  await page.locator("#start-name").click();
  await page.keyboard.type("Ana");
  // (an accent, or a language typed with more keys than letters: the browser marks these presses)
  // (Safari sends the last of them, the Enter that ends the word, as an ordinary press with the key code 229)
  for (const mark of [{ isComposing: true }, { isComposing: false, keyCode: 229 }]) {
    const kept = await page.evaluate((init) => ["ArrowDown", "ArrowUp", "Enter", "Escape"].map((key) => {
      const press = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
      document.getElementById("start-name")!.dispatchEvent(press);
      return [key, document.activeElement!.id, press.defaultPrevented];
    }), mark);
    expect(kept).toEqual(["ArrowDown", "ArrowUp", "Enter", "Escape"].map((key) => [key, "start-name", false]));
  }
  expect(await told(page, "__sent")).toEqual([]);
  await expect(page.locator(".mc-start-name .note")).toHaveText("");
  expect(await told(page, "__game")).toEqual([]);
});

test("the arrow keys go through More, the leaderboard included, and round again", async ({ page }) => {
  await startMenu(page);
  await page.locator(".mc-more-btn").click();
  const board = page.locator(".board-panel");
  await board.locator("summary").click();
  await expect(board.locator("ol")).toContainText("No times yet");
  await page.locator(".mc-more-head button").focus();
  const first = await focused(page), seen = [first];
  for (let n = 0; n < 40; n++) {
    await page.keyboard.press("ArrowDown");
    const now = await focused(page);
    if (now === first) break;
    seen.push(now);
  }
  expect(await focused(page), seen.join(" | ")).toBe(first);
  expect(seen.length, seen.join(" | ")).toBe(new Set(seen).size);
  for (const word of ["Start today's shift | Board |", "Leaderboard", "Rename", "Delete my online data"]) expect(seen.join(" | ")).toContain(word);
  // Left and right go between the two buttons of today's shift, which stand side by side.
  await page.getByRole("button", { name: "Start today's shift" }).focus();
  await page.keyboard.press("ArrowRight");
  expect(await focused(page)).toBe("Board");
  await page.keyboard.press("ArrowLeft");
  expect(await focused(page)).toBe("Start today's shift");
  // Left and right choose a course, as in every list of the menu.
  const course = board.locator("select").first();
  await course.focus();
  await page.keyboard.press("ArrowRight");
  await expect(course).toHaveValue("wharf");
  // Letters stay in the board's boxes, the down arrow goes on from them, and Escape closes More.
  const name = board.locator("input").first();
  await name.click();
  await page.keyboard.type("wasd e");
  await expect(name).toHaveValue("wasd e");
  await page.keyboard.press("ArrowDown");
  expect(await focused(page)).toBe("Rename");
  await page.keyboard.press("Escape");
  await expect(page.locator(".mc-more")).toBeHidden();
  expect(await told(page, "__game")).toEqual([]);
});

test("a controller goes through More as the arrow keys do, and A presses once", async ({ page }) => {
  await page.addInitScript(() => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
    (window as unknown as Told).__buttons = buttons;
    Object.defineProperty(navigator, "getGamepads", { value: () => [{ id: "Test pad", index: 0, connected: true, mapping: "standard", axes: [0, 0, 0, 0], buttons }] });
  });
  await startMenu(page);
  const A = 0, B = 1, DOWN = 13, RIGHT = 15;
  const press = (button: number) => page.evaluate(async (n) => {
    const frames = async (count: number) => { for (let i = 0; i < count; i++) await new Promise((done) => requestAnimationFrame(done)); };
    const it = (window as unknown as Told).__buttons[n]!;
    it.pressed = true; await frames(3); it.pressed = false; await frames(3);
  }, button);
  await page.locator(".mc-more-btn").click();
  const first = await focused(page), seen = [first];
  for (let n = 0; n < 40; n++) {
    await press(DOWN);
    const now = await focused(page);
    if (now === first) break;
    seen.push(now);
  }
  expect(await focused(page), seen.join(" | ")).toBe(first);
  expect(seen.length, seen.join(" | ")).toBe(new Set(seen).size);
  for (const word of ["Start today's shift | Board |", "Leaderboard", "Controls guide"]) expect(seen.join(" | ")).toContain(word);
  // One press starts one shift.
  await page.getByRole("button", { name: "Start today's shift" }).focus();
  await press(A);
  expect(await page.evaluate(() => (window as unknown as Told).__shifts)).toBe(1);
  // Right is the board. The press that opens it is no press in it, and B closes the board alone.
  await press(RIGHT);
  expect(await focused(page)).toBe("Board");
  const sheet = page.locator(".daily-sheet");
  await press(A);
  await expect(sheet).toBeVisible();
  await press(B);
  await expect(sheet).toHaveCount(0);
  await expect(page.locator(".mc-more")).toBeVisible();
  expect(await focused(page)).toBe("Board");
});

test("the trainer's question on the first page: the arrows go into its box and out of it, and the number stays in it", async ({ page }) => {
  // (a browser with Bluetooth, and a player who picks a trainer in its list)
  await page.addInitScript(() => Object.defineProperty(navigator, "bluetooth", { value: {
    requestDevice: async () => ({ id: "t", name: "Test trainer", gatt: { connect: () => new Promise(() => {}) }, addEventListener() {} }) } }));
  await startMenu(page, false);
  await page.locator("#trainer-front-connect").click();
  const watts = page.locator("#trainer-front-watts");
  await watts.fill("");
  await page.keyboard.type("230");
  await page.keyboard.press("ArrowDown");
  expect(await focused(page)).toBe("Save");
  await page.keyboard.press("ArrowUp");
  expect(await focused(page)).toBe("trainer-front-watts");
  await page.keyboard.press("ArrowUp");
  expect(await focused(page)).toBe("trainer-front-connect");
  await expect(watts).toHaveValue("230");
  expect(await told(page, "__game")).toEqual([]);
});
