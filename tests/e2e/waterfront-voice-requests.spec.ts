import { expect, test, type Page } from "@playwright/test";
import { SWIFTSHADER_ARGS } from "../../playwright.config.ts";

// The microphone button (waterfront/voice-requests) on the shipping page and its styles, with Chrome's own test
// microphone. The 3D game is replaced by its few hooks, and the request server by answers given here.
test.use({ launchOptions: { args: [...SWIFTSHADER_ARGS, "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] }, permissions: ["microphone"] });

const SERVER = "http://127.0.0.1:8793";
const game = `
  import { attachMenuClean } from '/waterfront/menu-clean/index.js';
  import { attachVoiceRequests } from '/waterfront/voice-requests/index.js';
  attachMenuClean();
  const $ = (id) => document.getElementById(id);
  const calls = window.__calls = { keys: [], hush: [], letGo: 0 };
  addEventListener('keydown', (e) => calls.keys.push(e.key));
  $('menu').onclick = () => { $('options').hidden = !$('options').hidden; };
  $('menu').before(Object.assign(document.createElement('button'), { id: 'album-photo-btn', innerHTML: '<svg width="18" height="18"></svg><span>Photo</span>' }));
  $('menu').before(Object.assign(document.createElement('button'), { id: 'mp-open', textContent: 'Multiplayer' }));
  attachVoiceRequests({
    get: () => ({ place: 'Marina Blvd', x: 12, z: -34, mode: 'driver', device: 'computer' }),
    hush: (on) => calls.hush.push(on), letGo: () => { calls.letGo++; }, closeMenu: () => { $('options').hidden = true; },
  });
  window.__drive = () => { $('intro').hidden = true; $('hud').hidden = false; $('race-start').hidden = false; $('race-start').disabled = false; document.body.classList.add('playing'); };
`;

async function open(page: Page, { search = "?requests=1" } = {}) {
  const sent: { path: string; type: string; size: number; body: string }[] = [];
  let answer: { status: number; body: object } | null = null;
  await page.route("**/waterfront/main.js*", (route) => route.fulfill({ contentType: "text/javascript", body: game }));
  await page.route(SERVER + "/**", (route) => {
    const request = route.request(), path = new URL(request.url()).pathname, headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    sent.push({ path, type: request.headers()["content-type"] ?? "", size: request.postDataBuffer()?.length ?? 0, body: path === "/requests" ? request.postData() ?? "" : "" });
    const reply = answer ?? (path === "/transcribe" ? { status: 200, body: { words: "Let me drive a cable car." } } : { status: 201, body: { id: "x" } });
    return route.fulfill({ status: reply.status, headers, json: reply.body });
  });
  await page.goto("/waterfront/" + search);
  return { sent, answerWith: (a: typeof answer) => { answer = a; } };
}

test("say it, correct it, send it: nothing goes out before Send but the sound, and no key drives the car", async ({ page }) => {
  const { sent } = await open(page);
  await page.locator("#ask-intro").click();
  const panel = page.locator("#ask-panel"), words = page.locator("#ask-words"), send = panel.getByRole("button", { name: "Send" });
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("Your words are public");
  await expect(send).toBeDisabled();
  await panel.getByRole("button", { name: "Record" }).click();
  await expect(panel.getByRole("button", { name: /Stop · 0:0[1-9]/ })).toBeVisible();
  await panel.getByRole("button", { name: /Stop/ }).click();
  await expect(words).toHaveValue("Let me drive a cable car.");
  expect(sent.map((s) => s.path)).toEqual(["/transcribe"]);
  expect(sent[0]!.type).toMatch(/^audio\//);
  expect(sent[0]!.size).toBeGreaterThan(1000);
  await words.press("End");
  await words.pressSequentially(" w a s d");
  await send.click();
  await expect(panel.getByRole("status")).toContainText("Thank you");
  expect(JSON.parse(sent[1]!.body)).toEqual({ words: "Let me drive a cable car. w a s d", how: "voice", place: "Marina Blvd", x: 12, z: -34, mode: "driver", device: "computer" });
  await expect(words).toHaveValue("");
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  expect(await page.evaluate(() => (window as any).__calls)).toEqual({ keys: [], hush: [true, false], letGo: 1 });
});

test("closing drops the recording, and a server that says no keeps the words", async ({ page }) => {
  const { sent, answerWith } = await open(page);
  await page.evaluate(() => (window as any).__drive());
  const panel = page.locator("#ask-panel"), words = page.locator("#ask-words");
  await page.locator("#ask-open").click();
  await panel.getByRole("button", { name: "Record" }).click();
  await expect(panel.getByRole("button", { name: /Stop/ })).toBeVisible();
  await page.locator("#menu").click(); // (the Menu closes it: one card at a time)
  await expect(panel).toBeHidden();
  await expect.poll(() => page.evaluate(() => (window as any).__calls.hush)).toEqual([true, false]);
  await page.locator("#ask-menu").click();
  await expect(page.locator("#options")).toBeHidden();
  await expect(panel).toBeVisible();
  await words.fill("More kites at Marina Green");
  answerWith({ status: 429, body: { error: "slow_down", message: "Thanks! That is enough from you for this hour." } });
  await panel.getByRole("button", { name: "Send" }).click();
  await expect(panel.getByRole("status")).toContainText("enough from you");
  await expect(words).toHaveValue("More kites at Marina Green");
  expect(sent.map((s) => s.path)).toEqual(["/requests"]);
  expect(JSON.parse(sent[0]!.body).how).toBe("typed");
});

test("with no microphone the player types, and a page with no server has no button", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("no", "NotAllowedError"));
  });
  await open(page);
  await page.locator("#ask-intro").click();
  await page.locator("#ask-panel").getByRole("button", { name: "Record" }).click();
  await expect(page.locator("#ask-panel").getByRole("status")).toContainText("microphone is blocked");
  await expect(page.locator("#ask-words")).toBeFocused();
  await page.locator("#ask-words").fill("A dog in the back seat");
  await expect(page.locator("#ask-panel").getByRole("button", { name: "Send" })).toBeEnabled();
  await page.goto("/waterfront/");
  await expect(page.locator("#mp-open")).toHaveCount(1); // (the page is ready)
  await expect(page.locator("#ask-intro, #ask-open, #ask-menu")).toHaveCount(0);
});

for (const [width, height, touch] of [[1280, 720, false], [844, 390, true], [390, 844, true], [320, 568, true]] as const) {
  test.describe(`${width} x ${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1 });
    test("the button and its panel fit, and cover no other control", async ({ page }) => {
      await open(page);
      const clear = async (id: string) => {
        const box = (await page.locator(id).boundingBox())!;
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        expect(box.x).toBeGreaterThan(width / 2); // (the right side)
        expect(box.y).toBeLessThan(height / 3); // (the top)
        if (touch) expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
        const over = await page.locator("button:visible, select:visible, input:visible, #navcard:visible, #trip-meter:visible, #hud header:visible").evaluateAll((all, own) => {
          const a = document.querySelector(own)!.getBoundingClientRect();
          return all.filter((e) => e.id !== own.slice(1)).filter((e) => { const b = e.getBoundingClientRect(); return a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5; }).map((e) => e.id || e.textContent);
        }, id);
        expect(over, id).toEqual([]);
      };
      await expect(page.locator("#start-options")).toBeVisible(); // (the start grid)
      await clear("#ask-intro");
      if (process.env.ASK_SHOTS) await page.screenshot({ path: `${process.env.ASK_SHOTS}/grid-${width}.png` });
      await page.locator("#start-options").click();
      await expect(page.locator("#intro-location")).toBeVisible();
      await clear("#ask-intro");
      if (process.env.ASK_SHOTS) await page.screenshot({ path: `${process.env.ASK_SHOTS}/options-${width}.png` });
      await page.evaluate(() => (window as any).__drive());
      await expect(page.locator("#ask-intro")).toBeHidden();
      await clear("#ask-open");
      await page.evaluate(() => { document.getElementById("trip-meter")!.hidden = false; document.getElementById("trip-price")!.textContent = "$24.50"; document.getElementById("trip-time")!.textContent = "0:42"; });
      await clear("#ask-open");
      await page.locator("#ask-open").click();
      const panel = (await page.locator("#ask-panel").boundingBox())!;
      expect(panel.x).toBeGreaterThanOrEqual(0);
      expect(panel.x + panel.width).toBeLessThanOrEqual(width);
      expect(panel.y + panel.height).toBeLessThanOrEqual(height);
      await expect(page.locator("#ask-panel").getByRole("button", { name: "Send" })).toBeInViewport({ ratio: 1 });
      if (process.env.ASK_SHOTS) await page.screenshot({ path: `${process.env.ASK_SHOTS}/panel-${width}.png` });
      await page.keyboard.press("Escape");
      if (process.env.ASK_SHOTS) await page.screenshot({ path: `${process.env.ASK_SHOTS}/hud-${width}.png` });
    });
  });
}
