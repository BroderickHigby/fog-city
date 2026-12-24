// CI's Playwright install steps stop a try that hangs and try again after a pause
// (.github/scripts/playwright-install.sh). On 2026-12-24 the system package part (apt) hung for
// 30 minutes on two pull requests, until the job limit cancelled the whole job.
// Playwright ignores this file (it only runs *.spec.ts).

import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const SCRIPT = join(ROOT, ".github/scripts/playwright-install.sh");

describe("Playwright install in CI", () => {
  it("every install step in ci.yml goes through the retry script and has a step time limit", () => {
    const ci = readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8");
    expect(ci, "ci.yml runs playwright install without the retry script").not.toMatch(/run: pnpm exec playwright install/);
    const steps = ci.split(/\n(?=\s+- name: )/).filter((s) => s.includes("playwright-install.sh install"));
    expect(steps.length, "the two jobs each have a browser step and a system package step").toBe(4);
    for (const s of steps) expect(s, `no timeout-minutes in:\n${s}`).toMatch(/\n\s+timeout-minutes: \d+\n/);
  });
});

// The script needs GNU timeout, as on CI's Ubuntu runners (a Mac has no timeout command).
describe.skipIf(process.platform !== "linux")("playwright-install.sh", () => {
  // pnpm is a stand-in that counts its calls; sudo only records what it was asked, so the test
  // never touches apt, dpkg or a running program.
  function run(pnpm: string, env: Record<string, string>) {
    const dir = mkdtempSync(join(tmpdir(), "playwright-install-"));
    try {
      const count = join(dir, "count");
      writeFileSync(join(dir, "pnpm"), `#!/usr/bin/env bash\nn=$(( $(cat "${count}" 2>/dev/null || echo 0) + 1 ))\necho "$n" > "${count}"\n${pnpm}\n`);
      writeFileSync(join(dir, "sudo"), `#!/usr/bin/env bash\necho "$*" >> "${join(dir, "sudo.log")}"\n`);
      chmodSync(join(dir, "pnpm"), 0o755);
      chmodSync(join(dir, "sudo"), 0o755);
      const out = spawnSync("bash", [SCRIPT, "install-deps", "chromium"], {
        env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, PLAYWRIGHT_PAUSE_SECONDS: "0", ...env },
        encoding: "utf8",
        timeout: 30_000,
      });
      const sudoLog = join(dir, "sudo.log");
      return {
        code: out.status,
        text: `${out.stdout}${out.stderr}`,
        calls: Number(readFileSync(count, "utf8")),
        sudo: existsSync(sudoLog) ? readFileSync(sudoLog, "utf8") : "",
      };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it("stops a try that hangs, repairs the package install and passes on the next try", () => {
    const r = run(`[ "$n" -gt 1 ] || sleep 30`, { PLAYWRIGHT_TRY_SECONDS: "1" });
    expect(r.text).toContain("hung: stopped after 1 s (try 1 of 3)");
    expect(r.code).toBe(0);
    expect(r.calls).toBe(2);
    expect(r.sudo).toContain("pkill -x apt-get");
    expect(r.sudo).toContain("dpkg --configure -a");
  });

  it("passes at once when the first try works", () => {
    const r = run("exit 0", {});
    expect(r.code).toBe(0);
    expect(r.calls).toBe(1);
    expect(r.sudo).not.toContain("dpkg");
  });

  it("fails with an error after the last try", () => {
    const r = run("exit 3", { PLAYWRIGHT_TRIES: "2" });
    expect(r.text).toContain("failed with exit code 3 (try 2 of 2)");
    expect(r.text).toContain("::error::playwright install-deps chromium did not finish in 2 tries");
    expect(r.code).toBe(1);
    expect(r.calls).toBe(2);
  });
});
