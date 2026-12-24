// The game's audio in a real browser, driven by real keyboard and pointer input: subtitles show
// the opening mission lines; the first key unlocks audio; music follows the context (menu, the
// car radio with M / Shift+M tuning, combat on foot) and streams; H sounds the horn; the settings panel changes and persists the mix; driving into
// the Ferry Building plaza advances Hot Desk, and its next lines play as voice (ducking the music)
// or, when the file is missing, retry and fall back to subtitles that show even with subtitles
// turned off. Voice files are not generated yet (ElevenLabs is held on a free tier), so the
// manifest is patched to point two lines at a test tone and a missing file.
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type {} from "../../src/debug.ts";
import type {} from "../../src/audio/index.ts";
import type { VoiceManifest } from "../../src/audio/voice-lines.ts";
import { toLocal } from "../../src/geo/project.ts";
import { MAX_ROBOT_VOICES, ROBOT_HEAR_M, ROBOT_VOICES } from "../../src/audio/robot-sound.ts";

const ROOT = join(import.meta.dirname, "..", "..");
const TONE = readFileSync(join(import.meta.dirname, "fixtures", "tone-6s.ogg"));
const PLAZA = toLocal(37.7954, -122.394);
const VOICED = "hot-desk.snatch.line0";
const BROKEN = "hot-desk.watch.line0";

const audio = (page: Page) => page.evaluate(() => window.__fogcityAudio!.info());
const mission = (page: Page) => page.evaluate(() => {
  const p = window.__fogcity!.state().ext.missions?.players.p1 as { missionId?: string; stepId?: string } | undefined;
  return `${p?.missionId ?? ""}:${p?.stepId ?? ""}`;
});

interface ShownSubtitle { line: string; mode: string; text: string }
/**
 * Keeps every subtitle the page shows, from its first moment (before `page.goto`), and returns a reader of them.
 * The opening lines play once, some 10 s in all: on a slow CI runner they were over before the test looked
 * (four runs in December), so the test reads what was shown, not what is on the screen now.
 */
async function keepSubtitles(page: Page): Promise<() => Promise<ShownSubtitle[]>> {
  await page.addInitScript(() => {
    const shown: ShownSubtitle[] = [];
    Object.assign(window, { __shownSubtitles: shown });
    new MutationObserver(() => {
      const el = document.querySelector<HTMLElement>(".fc-subtitles");
      if (!el || el.hidden) return;
      const now = { line: el.dataset.line ?? "", mode: el.dataset.mode ?? "", text: el.textContent ?? "" }, last = shown.at(-1);
      if (last?.line !== now.line || last.text !== now.text || last.mode !== now.mode) shown.push(now);
    }).observe(document, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["hidden", "data-line", "data-mode"] });
  });
  return () => page.evaluate(() => (window as unknown as { __shownSubtitles: ShownSubtitle[] }).__shownSubtitles);
}

async function bootGame(page: Page, errors: string[]): Promise<void> {
  await page.goto("/?world=sf&gfx=default&radius=300&pr=0.75");
  await page.waitForFunction(() => window.__fogcity?.ready && window.__fogcityAudio, {}, { timeout: 150_000 });
  expect(errors).toEqual([]);
}

/**
 * Drive the car until it is within `radius` m of `to`, then brake to a stop. The throttle key is a real
 * key press (the car must pick up speed from it); the steering after that runs on the sim's own steps
 * with the game paused, so a slow software-GL runner drives the same line as a fast machine. (Held keys
 * over wall-clock time left the car 56 m short after 150 s on CI, Dec 4.)
 */
async function driveTo(page: Page, to: { x: number; z: number }, radius: number): Promise<void> {
  await page.keyboard.down("KeyW");
  try {
    await expect.poll(async () => page.evaluate(() => window.__fogcity!.state().players.p1!.car.speed), { timeout: 30_000 }).toBeGreaterThan(1);
  } finally {
    await page.keyboard.up("KeyW");
  }
  const left = await page.evaluate(({ to, radius }) => {
    const h = window.__fogcity!;
    const car = () => h.state().players.p1!.car;
    h.pause();
    try {
      // At most two minutes of game time, three ticks at a time.
      for (let t = 0; t < 60 * 120; t += 3) {
        const c = car(), dx = to.x - c.x, dz = to.z - c.z, d = Math.hypot(dx, dz);
        if (d < radius) {
          for (let i = 0; i < 200 && Math.abs(car().speed) >= 0.5; i++) h.stepN(3, { throttle: 0, steer: 0, brake: 1, actions: 0 });
          return d;
        }
        const bearing = Math.atan2(dx, -dz);
        const off = Math.atan2(Math.sin(bearing - c.heading), Math.cos(bearing - c.heading));
        h.stepN(3, { throttle: 1, steer: off > 0.15 ? 1 : off < -0.15 ? -1 : 0, brake: 0, actions: 0 });
      }
      return Math.hypot(to.x - car().x, to.z - car().z);
    } finally {
      h.resume();
    }
  }, { to, radius });
  expect(left, "metres from the plaza after two minutes of driving").toBeLessThan(radius);
  await expect.poll(async () => page.evaluate(() => Math.abs(window.__fogcity!.state().players.p1!.car.speed)), { timeout: 30_000 }).toBeLessThan(1);
}

test.use({ viewport: { width: 960, height: 540 } });

test("real controls play Hot Desk with subtitles, contextual music, the car radio, the horn, mixing and the voice fallback", async ({ page }) => {
  test.setTimeout(420_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // Patch the shipped manifest: one line voiced by a test tone, the next pointing at a missing file.
  const manifest = JSON.parse(readFileSync(join(ROOT, "public/audio/voice/manifest.json"), "utf8")) as VoiceManifest;
  for (const line of manifest.lines) {
    if (line.id === VOICED) Object.assign(line, { file: "audio/voice/test-tone.ogg", durationS: 6, measured: true, cues: [{ startS: 0, endS: 6, text: line.text }] });
    if (line.id === BROKEN) line.file = "audio/voice/missing-line.ogg";
  }
  await page.route("**/audio/voice/manifest.json", (route) => route.fulfill({ json: manifest }));
  await page.route("**/audio/voice/test-tone.ogg", (route) => route.fulfill({ body: TONE, contentType: "audio/ogg" }));
  await page.route("**/audio/voice/missing-line.ogg", (route) => route.fulfill({ status: 404, body: "" }));

  const shownSubtitles = await keepSubtitles(page);
  await bootGame(page, errors);
  // Nothing sounds before a gesture; the opening lines show as subtitles anyway.
  expect((await audio(page)).unlocked).toBe(false);
  const subtitles = page.locator(".fc-subtitles");
  // The subtitle shows the opening line cue by cue: check a cue's line id and that its text is a piece of that
  // line's own text.
  const openingCue = async () => (await shownSubtitles()).find((s) => /^hot-desk\.arrive\.line[01]$/.test(s.line));
  await expect.poll(async () => (await openingCue())?.text ?? "", { timeout: 120_000 }).toContain("Your cofounder:");
  const cue = (await openingCue())!;
  const lineIndex = Number(cue.line.slice(-1));
  const hotDesk = JSON.parse(readFileSync(join(ROOT, "content/missions/hot-desk.json"), "utf8")) as { steps: { id: string; lines?: { text: string }[] }[] };
  const opening = hotDesk.steps.find((s) => s.id === "arrive")!.lines![lineIndex]!.text;
  const shown = cue.text.replace(/^\s*Your cofounder:\s*/, "").trim();
  expect(shown.length).toBeGreaterThan(0);
  expect(opening).toContain(shown);
  expect(cue.mode).toBe("text");
  await page.screenshot({ path: "test-results/audio-subtitles.png" });

  // A real key: Escape opens the pause screen and unlocks audio. The radio (in the car at the
  // start) keeps playing under the menu, ducked: menus never switch the track.
  await page.keyboard.press("Escape");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect.poll(async () => (await audio(page)).unlocked, { timeout: 30_000 }).toBe(true);
  await expect.poll(async () => (await audio(page)).music?.trackId, { timeout: 30_000 }).toBe("drive");
  await expect.poll(async () => (await audio(page)).music?.paused, { timeout: 30_000 }).toBe(false);
  expect((await audio(page)).music?.src).toMatch(/audio\/music\/drive\.(ogg|mp3)$/);
  const switchesAtPause = (await audio(page)).musicSwitches;
  await expect.poll(async () => (await audio(page)).effectsLoaded, { timeout: 30_000 }).toBe(14);
  // The paused game holds the line, and the dialog covers the subtitles.
  const held = (await audio(page)).voice.current;
  // Settings: the music slider by keyboard, subtitles off by click; both apply at once.
  const music = dialog.getByRole("slider", { name: "Music volume" });
  await music.focus();
  await music.press("Home");
  for (let i = 0; i < 40; i++) await music.press("ArrowRight");
  await expect.poll(async () => (await audio(page)).prefs.music).toBeCloseTo(0.4, 5);
  expect((await audio(page)).gains.music).toBeCloseTo(0.16, 5);
  await dialog.getByRole("checkbox", { name: "Show subtitles" }).uncheck();
  expect((await audio(page)).prefs.subtitles).toBe(false);
  await dialog.getByRole("checkbox", { name: "Mute effects" }).check();
  expect((await audio(page)).gains.effects).toBe(0);
  await dialog.getByRole("checkbox", { name: "Mute effects" }).uncheck();
  // Muted music stops streaming; unmuted, the same track resumes.
  await dialog.getByRole("checkbox", { name: "Mute music" }).check();
  await expect.poll(async () => (await audio(page)).music?.paused, { timeout: 30_000 }).toBe(true);
  await dialog.getByRole("checkbox", { name: "Mute music" }).uncheck();
  await expect.poll(async () => (await audio(page)).music?.paused, { timeout: 30_000 }).toBe(false);
  expect((await audio(page)).music?.trackId).toBe("drive");
  await expect(dialog.getByText(/Now playing: "Midnight Cruiser" by Zane Little Music \(CC0 1\.0\)/)).toBeVisible();
  // The whole pause screen visit, mutes included, switched nothing.
  expect((await audio(page)).musicSwitches).toBe(switchesAtPause);
  await page.screenshot({ path: "test-results/audio-settings.png" });
  expect((await audio(page)).voice.current).toBe(held);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  // Drive into the Ferry Building plaza with held keys: driving music, then the mission moves on.
  await page.keyboard.down("KeyW");
  await expect.poll(async () => (await audio(page)).musicContext, { timeout: 60_000 }).toBe("driving");
  // The car's live engine and road sound runs while driving.
  await expect.poll(async () => (await audio(page)).engine, { timeout: 30_000 }).toBe(true);
  await page.keyboard.up("KeyW");
  // In the car the radio plays: the station card shows; M and Shift+M tune.
  const radio = page.locator(".fc-radio");
  await expect.poll(async () => (await audio(page)).musicTrack, { timeout: 30_000 }).toBe("drive");
  await page.keyboard.press("KeyM");
  await expect(radio).toContainText("Series A 101.3", { timeout: 30_000 });
  await expect.poll(async () => (await audio(page)).music?.trackId, { timeout: 30_000 }).toBe("menu");
  expect((await audio(page)).station).toBe("series-a");
  await page.keyboard.press("Shift+KeyM");
  await expect(radio).toContainText("Runway FM 88.5", { timeout: 30_000 });
  await expect.poll(async () => (await audio(page)).music?.trackId, { timeout: 30_000 }).toBe("drive");
  await page.screenshot({ path: "test-results/audio-radio.png" });
  // H sounds one horn blast through the effects bus (src/audio/horn.ts reads the stepped input).
  const hornsBefore = (await audio(page)).effectsPlayed.horn ?? 0;
  await page.keyboard.press("KeyH");
  await expect.poll(async () => (await audio(page)).effectsPlayed.horn ?? 0, { timeout: 30_000 }).toBe(hornsBefore + 1);
  // The arrive step triggers within 40 m of the plaza (content/missions/hot-desk.json radiusM); stop well
  // inside it. (30 m left a car that came to rest against the plaza's edge at 30.0 m driving on: CI, Dec 4.)
  await driveTo(page, PLAZA, 34);
  await expect.poll(async () => mission(page), { timeout: 120_000 }).not.toBe("hot-desk:arrive");

  // The voiced line plays as voice: no subtitle (they are off), and the music ducks under it.
  await expect.poll(async () => (await audio(page)).voiceEvents.some((e) => e.kind === "start" && e.id === VOICED), { timeout: 120_000 }).toBe(true);
  await expect.poll(async () => { const a = await audio(page); return a.voice.current === VOICED && a.ducked && a.subtitle?.mode === "voice"; }, { timeout: 60_000 }).toBe(true);
  expect((await audio(page)).subtitleShown).toBe(false);
  await expect.poll(async () => (await audio(page)).voiceEvents.some((e) => e.kind === "end" && e.id === VOICED && e.mode === "voice"), { timeout: 60_000 }).toBe(true);
  // The missing file is retried, then its text shows even with subtitles off.
  await expect.poll(async () => (await audio(page)).voiceEvents.filter((e) => e.id === BROKEN).map((e) => e.kind), { timeout: 60_000 }).toEqual(expect.arrayContaining(["retry", "fallback"]));
  await expect.poll(async () => { const a = await audio(page); return a.voice.current === BROKEN && a.subtitleShown; }, { timeout: 30_000 }).toBe(true);
  await expect(subtitles).toContainText("hold your aim on it without spraying");
  expect((await audio(page)).ducked).toBe(false);
  await page.screenshot({ path: "test-results/audio-fallback.png" });

  // Out of the car: the door opens and shuts, the engine stops, and walking makes footsteps.
  await page.keyboard.press("KeyF");
  await expect.poll(async () => page.evaluate(() => window.__fogcity!.state().players.p1!.mode), { timeout: 30_000 }).toBe("foot");
  await expect.poll(async () => (await audio(page)).effectsPlayed["door-open"] ?? 0, { timeout: 30_000 }).toBeGreaterThan(0);
  await expect.poll(async () => (await audio(page)).effectsPlayed["door-close"] ?? 0, { timeout: 30_000 }).toBeGreaterThan(0);
  await expect.poll(async () => (await audio(page)).engine, { timeout: 30_000 }).toBe(false);
  await page.keyboard.down("KeyW");
  await expect.poll(async () => { const p = (await audio(page)).effectsPlayed; return (p["step-1"] ?? 0) + (p["step-2"] ?? 0) + (p["step-3"] ?? 0) + (p["step-4"] ?? 0); }, { timeout: 60_000 }).toBeGreaterThanOrEqual(2);
  await page.keyboard.up("KeyW");
  // City ambience by the Ferry Building: the waterfront (Embarcadero) is in earshot, with wind and traffic.
  await expect.poll(async () => { const a = (await audio(page)).ambience; return !!a && a.waterfront === 1 && a.wind > 0 && a.traffic > 0; }, { timeout: 30_000 }).toBe(true);
  // Robot servos: exactly the nearest active robots within earshot are voiced (up to three).
  await expect.poll(async () => {
    const [voices, inRange] = await page.evaluate(({ range, max, models }) => {
      const s = window.__fogcity!.state(), p = s.players.p1!, b = p.mode === "foot" && p.foot ? p.foot : p.car;
      const ext = s.ext as { robots?: { actors: Record<string, { id: string; model: string; x: number; z: number; retired: boolean }> }; combat?: { targets: Record<string, { phase: string }> } };
      const n = Object.values(ext.robots?.actors ?? {}).filter((a) => !a.retired && models.includes(a.model) && (ext.combat?.targets[a.id]?.phase ?? "active") === "active" && Math.hypot(a.x - b.x, a.z - b.z) <= range).length;
      return [window.__fogcityAudio!.info().robotVoices, Math.min(max, n)];
    }, { range: ROBOT_HEAR_M, max: MAX_ROBOT_VOICES, models: Object.keys(ROBOT_VOICES) });
    return voices === inRange;
  }, { timeout: 60_000 }).toBe(true);
  // The phone chimes open, and its buttons click.
  await page.keyboard.press("KeyP");
  await expect.poll(async () => (await audio(page)).effectsPlayed.phone ?? 0, { timeout: 30_000 }).toBeGreaterThan(0);
  await page.getByRole("button", { name: "Map", exact: true }).click();
  await expect.poll(async () => (await audio(page)).effectsPlayed.click ?? 0, { timeout: 30_000 }).toBeGreaterThan(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  // On foot, spraying: the spray loop plays and the music cuts to combat.
  await page.keyboard.down("KeyE");
  await expect.poll(async () => (await audio(page)).effectsPlayed.spray ?? 0, { timeout: 60_000 }).toBeGreaterThan(0);
  await expect.poll(async () => (await audio(page)).musicContext, { timeout: 60_000 }).toBe("combat");
  await page.keyboard.up("KeyE");

  // A reload keeps the mix and starts the mission's lines afresh.
  await page.reload();
  await bootGame(page, errors);
  const after = await audio(page);
  expect(after.prefs).toMatchObject({ music: 0.4, subtitles: false, effectsMuted: false, station: "runway" });
  await expect.poll(async () => (await audio(page)).voiceEvents.some((e) => e.kind === "start" && e.id.startsWith("hot-desk.")), { timeout: 120_000 }).toBe(true);
  // Lines without audio (locked: no gesture yet) still show, subtitles off or not.
  await expect(subtitles).toBeVisible({ timeout: 60_000 });
  expect(errors).toEqual([]);
});

test("every collision sound renders audibly in a real Web Audio graph", async ({ page }) => {
  await page.goto("/?world=dev");
  const levels = await page.evaluate(async () => {
    const { ImpactSynth } = await import("/src/audio/impact-synth.ts" as string);
    const base = { tier: "crunch", hardness: 0.6, gain: 0.8, pan: 0.3, scrape: false, fell: false, disabled: false, broke: false, self: false };
    const variants: Record<string, object> = {
      bump: { material: "metal", tier: "bump", hardness: 0.2 },
      crunch: { material: "metal" },
      smash: { material: "metal", tier: "smash", hardness: 1 },
      scrape: { material: "metal", scrape: true },
      robot: { material: "robot", fell: true, disabled: true },
      tree: { material: "wood", broke: true },
      post: { material: "post", broke: true },
    };
    const out: Record<string, { rms: number; peak: number }> = {};
    let id = 1;
    for (const [name, v] of Object.entries(variants)) {
      const ctx = new OfflineAudioContext(2, 44100 * 1.5, 44100);
      const synth = new ImpactSynth(ctx as unknown as AudioContext, ctx.destination);
      synth.play({ ...base, ...v, id: id++ });
      const buf = await ctx.startRendering();
      let sum = 0, peak = 0, n = 0;
      for (let c = 0; c < buf.numberOfChannels; c++) for (const s of buf.getChannelData(c)) { sum += s * s; peak = Math.max(peak, Math.abs(s)); n++; }
      out[name] = { rms: Math.sqrt(sum / n), peak };
    }
    // The hiss: on, then off.
    const ctx = new OfflineAudioContext(1, 44100, 44100);
    const synth = new ImpactSynth(ctx as unknown as AudioContext, ctx.destination);
    synth.setHiss({ gain: 0.3, pan: 0 });
    const buf = await ctx.startRendering();
    let sum = 0;
    for (const s of buf.getChannelData(0).subarray(22050)) sum += s * s;
    out.hiss = { rms: Math.sqrt(sum / 22050), peak: 0 };
    return out;
  });
  for (const [name, l] of Object.entries(levels)) {
    expect(l.rms, name).toBeGreaterThan(0.002);
    expect(Number.isFinite(l.rms), name).toBe(true);
    expect(l.peak, name).toBeLessThan(1.5);
  }
  // Harder hits are louder.
  expect(levels.smash!.rms).toBeGreaterThan(levels.bump!.rms);
});

test("the car's engine renders audibly and unclipped at idle, cruising and redline, with no start-up sweep", async ({ page }) => {
  await page.goto("/?world=dev");
  const levels = await page.evaluate(async () => {
    const { VehicleSynth } = await import("/src/audio/vehicle-synth.ts" as string);
    const { engineParams } = await import("/src/audio/vehicle-sound.ts" as string);
    const car = (speed: number) => ({ speed, grounded: true, lateral: 0, grip: 1 });
    const out: Record<string, { rms: number; peak: number; firstRms: number }> = {};
    // Idle; 12 m/s cruising; 15 m/s pulling hard at second gear's redline.
    for (const [name, speed, prev] of [["idle", 0, 0], ["cruise", 12, 12], ["redline", 15, 14.9]] as const) {
      const ctx = new OfflineAudioContext(1, 44100 * 1.5, 44100);
      const synth = new VehicleSynth(ctx as unknown as AudioContext, ctx.destination);
      synth.set(engineParams(car(speed), car(prev), 1 / 60));
      const d = (await ctx.startRendering()).getChannelData(0);
      let sum = 0, peak = 0, first = 0;
      for (let i = 0; i < d.length; i++) { sum += d[i]! * d[i]!; peak = Math.max(peak, Math.abs(d[i]!)); if (i < 4410) first += d[i]! * d[i]!; }
      out[name] = { rms: Math.sqrt(sum / d.length), peak, firstRms: Math.sqrt(first / 4410) };
    }
    return out;
  });
  for (const [name, l] of Object.entries(levels)) {
    expect(Number.isFinite(l.rms), name).toBe(true);
    expect(l.rms, name).toBeGreaterThan(0.005);
    expect(l.peak, name).toBeLessThan(0.5);
  }
  expect(levels.redline!.rms).toBeGreaterThan(levels.idle!.rms);
  // The first 100 ms fade in quietly: the oscillators start at idle, not at 440 Hz.
  expect(levels.idle!.firstRms).toBeLessThan(levels.idle!.rms);
});
