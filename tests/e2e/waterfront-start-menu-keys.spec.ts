// The start menu with the arrow keys, on the shipping page: only the 3D part is replaced (issue 772). A player goes through every
// choice with the up and down arrows, also after typing a name, and what is typed in a box never leaves it.
import { expect, test, type Page } from "@playwright/test";

/** The shipping start menu without the city, as it stands once the city shows, with its Options open. The leaderboard answers at once. */
async function startMenu(page: Page) {
  await page.route("**/waterfront/main.js*", route => route.fulfill({
    contentType: "text/javascript",
    body: `
      import { attachMenuClean } from '/waterfront/menu-clean/index.js';
      import { createProfilePanel } from '/waterfront/profile/panel.js';
      const player = { ok: true, data: { name: 'Quiet Otter' } };
      const client = { name: 'Quiet Otter', online: true, off: false, signIn: async () => player, ensurePlayer: async () => player,
        top: async () => ({ ok: true, data: { entries: [] } }), rename: async (name) => ({ ok: true, data: { name } }) };
      createProfilePanel({ client, email: false, courses: [{ id: 'opening', name: 'Race to the Marina' }, { id: 'wharf', name: 'Wharf dash' }] });
      window.__menu = attachMenuClean();
      window.__game = []; // (the keys that reach the game behind the menu)
      addEventListener('keydown', (e) => window.__game.push(e.key));
      document.getElementById('drive').disabled = false;
      document.body.classList.add('city-ready', 'city-shown');
    `,
  }));
  await page.goto("/waterfront/");
  await page.locator("#start-options").click();
  await expect(page.locator("#start-name")).toBeVisible();
}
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
  expect(await page.evaluate(() => (window as unknown as { __game: string[] }).__game)).toEqual([]);
});

test("while a word is still being put together the arrows, Enter and Escape belong to the box", async ({ page }) => {
  await startMenu(page);
  await page.locator("#start-name").click();
  await page.keyboard.type("Ana");
  // (an accent, or a language typed with more keys than letters: the browser marks these presses)
  const kept = await page.evaluate(() => ["ArrowDown", "ArrowUp", "Enter", "Escape"].map((key) => {
    const press = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, isComposing: true });
    document.getElementById("start-name")!.dispatchEvent(press);
    return [key, document.activeElement!.id, press.defaultPrevented];
  }));
  expect(kept).toEqual(["ArrowDown", "ArrowUp", "Enter", "Escape"].map((key) => [key, "start-name", false]));
  await expect(page.locator(".mc-start-name .note")).toHaveText("");
  expect(await page.evaluate(() => (window as unknown as { __game: string[] }).__game)).toEqual([]);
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
  for (const word of ["Leaderboard", "Rename", "Delete my online data"]) expect(seen.join(" | ")).toContain(word);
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
  expect(await page.evaluate(() => (window as unknown as { __game: string[] }).__game)).toEqual([]);
});
