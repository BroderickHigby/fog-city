// Which spec files each of CI's browser test machines runs (.github/workflows/ci.yml). The files are dealt out by the
// minutes they take, so the machines end at about the same time. Playwright's own --shard counts tests, not minutes: its
// first machine needed an hour and its last ones five minutes, so every pull request waited an hour (2026-12-24).
//
//   node tests/e2e/shards.ts 2/6     prints the spec files of the second of six machines
//
// A new spec file needs no entry here, it counts as NEW minutes. When one grows, set its minutes: CI's log ends each
// test with its time.

import { readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** Minutes of each spec file on GitHub's machines, the mean of four full runs on 2026-12-24, renewed from a full run on 2026-12-25. */
export const MINUTES: Readonly<Record<string, number>> = {
  "avatar.spec.ts": 3,
  "camera.spec.ts": 1,
  "campaign.spec.ts": 17,
  "city-life.spec.ts": 7,
  "demo-day.spec.ts": 21,
  "determinism.spec.ts": 12,
  "dev-world.spec.ts": 6,
  "dynamics.spec.ts": 1,
  "graphics-recovery.spec.ts": 1,
  "impacts.spec.ts": 4,
  "multiplayer.spec.ts": 22,
  "on-foot.spec.ts": 2,
  "perf.spec.ts": 9,
  "player-feel.spec.ts": 1,
  "realism.spec.ts": 4,
  "render-budget.spec.ts": 5,
  "robotaxi.spec.ts": 2,
  "sf-world.spec.ts": 4,
  "sprint.spec.ts": 1,
  "waterfront-autopilot.spec.ts": 3,
  "waterfront-bump-meter.spec.ts": 0.5,
  "waterfront-fare.spec.ts": 3,
  "waterfront-few-words.spec.ts": 4,
  "waterfront-first-race.spec.ts": 8,
  "waterfront-floor.spec.ts": 0.1,
  "waterfront-guns.spec.ts": 17,
  "waterfront-junctions.spec.ts": 5,
  "waterfront-loops-cards.spec.ts": 2,
  "waterfront-map-jump.spec.ts": 3,
  "waterfront-missions-screen.spec.ts": 0.5,
  "waterfront-playground.spec.ts": 4,
  "waterfront-race.spec.ts": 10,
  "waterfront-ride-along.spec.ts": 4,
  "waterfront-rockets.spec.ts": 8,
  "waterfront-moving-exit.spec.ts": 2,
  "waterfront-start-menu-keys.spec.ts": 1,
  "waterfront-touch-fare.spec.ts": 2,
  "waterfront-touch-layout.spec.ts": 3,
  "waterfront-turn-sideways.spec.ts": 2,
  "waterfront-won-car.spec.ts": 4,
  "weather.spec.ts": 1,
  "web-build.spec.ts": 3,
};
/** Minutes of a spec file that is not in the table. */
export const NEW = 5;
/** Minutes of the screenshots, which the first machine takes after its tests. */
export const SCREENSHOTS = 9;

const HERE = fileURLToPath(new URL(".", import.meta.url));

/** Every spec file of the suite (playwright.config.ts testMatch), as a path in tests/e2e. */
export const specFiles = (): string[] => readdirSync(HERE, { recursive: true, encoding: "utf8" })
  .filter((f) => f.endsWith(".spec.ts")).map((f) => f.replaceAll("\\", "/")).sort();

export const minutesOf = (file: string): number => MINUTES[file] ?? NEW;

/** The files of each of `machines`: the longest file first, each to the machine with the least to do so far. */
export function dealOut(files: readonly string[], machines: number): { files: string[]; minutes: number }[] {
  const all = Array.from({ length: machines }, (_, i) => ({ files: [] as string[], minutes: i === 0 ? SCREENSHOTS : 0 }));
  for (const file of [...files].sort((a, b) => minutesOf(b) - minutesOf(a) || (a < b ? -1 : 1))) {
    const next = all.reduce((least, m) => (m.minutes < least.minutes ? m : least));
    next.files.push(file);
    next.minutes += minutesOf(file);
  }
  return all;
}

if (process.argv[1] && process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, k, n] = /^(\d+)\/(\d+)$/.exec(process.argv[2] ?? "") ?? [];
  const mine = dealOut(specFiles(), Number(n) || 0)[Number(k) - 1]?.files ?? [];
  // (with no file named, Playwright would run the whole suite)
  if (!mine.length) {
    console.error("Usage: node tests/e2e/shards.ts K/N, the K-th of N machines");
    process.exit(1);
  }
  console.log(mine.map((f) => join("tests/e2e", f)).join(" "));
}
