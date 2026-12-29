// CI's browser test machines each run the spec files that tests/e2e/shards.ts deals out to them.
// Playwright ignores this file (it only runs *.spec.ts).

import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { MINUTES, NEW, SCREENSHOTS, dealOut, minutesOf, specFiles } from "./shards.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const cli = (arg: string) => spawnSync(process.execPath, ["tests/e2e/shards.ts", arg], { cwd: ROOT, encoding: "utf8" });

describe("CI's split of the browser tests", () => {
  it("gives every spec file to exactly one machine", () => {
    const files = specFiles();
    expect(files.length).toBeGreaterThan(20);
    for (const machines of [1, 2, 6, 9]) expect(dealOut(files, machines).flatMap((m) => m.files).sort()).toEqual(files);
  });

  it("gives the machines about the same time: none more than the mean and a quarter, or its one long file", () => {
    const files = specFiles(), six = dealOut(files, 6);
    const mean = (files.reduce((sum, f) => sum + minutesOf(f), 0) + SCREENSHOTS) / 6;
    for (const m of six) if (m.files.length > 1) expect(m.minutes, m.files.join(", ")).toBeLessThan(mean * 1.25);
  });

  it("counts a new spec file, which is not in the table, as some minutes", () => {
    expect("a-new-one.spec.ts" in MINUTES).toBe(false);
    expect(dealOut(["a-new-one.spec.ts"], 1)[0]!.minutes).toBe(SCREENSHOTS + NEW);
  });

  it("prints a machine's files for Playwright, and fails when it has none to name (Playwright would run them all)", () => {
    const printed = [1, 2, 3, 4, 5, 6].map((k) => cli(`${k}/6`));
    expect(printed.map((p) => p.status)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(printed.flatMap((p) => p.stdout.trim().split(" ")).sort()).toEqual(specFiles().map((f) => `tests/e2e/${f}`));
    for (const bad of ["7/6", "0/6", "1", ""]) expect(cli(bad).status, `"${bad}"`).toBe(1);
  });
});
