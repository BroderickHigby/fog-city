// CI's Playwright install steps stop a try that hangs, crawls or fails and try again from another
// Ubuntu mirror (.github/scripts/playwright-install.sh). On 2026-12-24 the system package part (apt)
// hung for 30 minutes on two pull requests, until the job limit cancelled the whole job; the same day
// a mirror at 0.2 MB/s used up three tries of four minutes.
// Playwright ignores this file (it only runs *.spec.ts).

import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const SCRIPT = join(ROOT, ".github/scripts/playwright-install.sh");

/** All tries together end after this many seconds. */
const SCRIPT_TOTAL = Number(/PLAYWRIGHT_TOTAL_SECONDS:-(\d+)/.exec(readFileSync(SCRIPT, "utf8"))?.[1]);
/** A workflow step's own time limit in seconds; 0 when it has none. */
const stepLimit = (step: string) => 60 * Number(/\n\s+timeout-minutes: (\d+)\n/.exec(step)?.[1] ?? 0);

describe("Playwright install in CI", () => {
  it("every install step in ci.yml goes through the retry script and has a step time limit", () => {
    const ci = readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8");
    expect(ci, "ci.yml runs playwright install without the retry script").not.toMatch(/run: pnpm exec playwright install/);
    const steps = ci.split(/\n(?=\s+- name: )/).filter((s) => s.includes("playwright-install.sh install"));
    expect(steps.length, "the two jobs each have a browser step and a system package step").toBe(4);
    for (const s of steps) expect(stepLimit(s), `the step's limit cuts off the script's last try:\n${s}`).toBeGreaterThan(SCRIPT_TOTAL + 60);
  });

  it("the bot workflow plays in the machine's own Google Chrome and installs no browser", () => {
    const bots = readFileSync(join(ROOT, ".github/workflows/waterfront-playthrough.yml"), "utf8");
    expect(bots, "waterfront-playthrough.yml installs a browser").not.toMatch(/playwright install|playwright-install\.sh/);
    expect(bots).toMatch(/run: google-chrome --version/);
    expect(bots, "without this the bots look for Playwright's Chromium, which nobody installed").toMatch(/PLAYTHROUGH_CHANNEL: chrome/);
  });
});

// The script needs GNU timeout, as on CI's Ubuntu runners (a Mac has no timeout command).
describe.skipIf(process.platform !== "linux")("playwright-install.sh", () => {
  // pnpm is a stand-in that counts its calls and notes which mirror each call would ask first.
  // sudo records what it was asked and runs only the two harmless commands (du, and sed on the
  // test's own mirror list), so the test never touches apt, dpkg or a running program.
  function run(pnpm: string, env: Record<string, string>) {
    const dir = mkdtempSync(join(tmpdir(), "playwright-install-"));
    try {
      const count = join(dir, "count");
      const mirrors = join(dir, "apt-mirrors.txt");
      const downloads = join(dir, "downloads");
      mkdirSync(downloads);
      writeFileSync(mirrors, "http://azure.test/ubuntu/\tpriority:1\nhttps://archive.test/ubuntu/\tpriority:2\nhttps://security.test/ubuntu/\tpriority:3\n");
      writeFileSync(join(dir, "pnpm"), `#!/usr/bin/env bash
n=$(( $(cat "${count}" 2>/dev/null || echo 0) + 1 ))
echo "$n" > "${count}"
sort -t: -k3 -n "${mirrors}" | head -n 1 | cut -d/ -f3 >> "${join(dir, "asked")}"
${pnpm}
`);
      writeFileSync(join(dir, "sudo"), `#!/usr/bin/env bash\necho "$*" >> "${join(dir, "sudo.log")}"\ncase "$1" in du|sed) exec "$@";; esac\n`);
      chmodSync(join(dir, "pnpm"), 0o755);
      chmodSync(join(dir, "sudo"), 0o755);
      const out = spawnSync("bash", [SCRIPT, "install-deps", "chromium"], {
        env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, DOWNLOADS: downloads, PLAYWRIGHT_DOWNLOADS: downloads, PLAYWRIGHT_MIRRORS: mirrors, PLAYWRIGHT_PAUSE_SECONDS: "0", ...env },
        encoding: "utf8",
        timeout: 40_000,
      });
      return {
        code: out.status,
        text: `${out.stdout}${out.stderr}`,
        calls: Number(readFileSync(count, "utf8")),
        asked: readFileSync(join(dir, "asked"), "utf8").trim().split("\n"),
        sudo: readFileSync(join(dir, "sudo.log"), "utf8"),
      };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it("passes at once when the first try works, and shows its output", () => {
    const r = run("echo installed", {});
    expect(r.code).toBe(0);
    expect(r.calls).toBe(1);
    expect(r.text).toContain("\ninstalled\n");
    expect(r.sudo).not.toContain("dpkg");
    expect(r.asked).toEqual(["azure.test"]);
  });

  it("stops a try in which nothing moves, repairs the package install and asks the next mirror", () => {
    const r = run(`[ "$n" -gt 1 ] || sleep 30`, { PLAYWRIGHT_STALL_SECONDS: "1" });
    expect(r.text).toContain("nothing moved for 1 s (try 1 of 3)");
    expect(r.code).toBe(0);
    expect(r.calls).toBe(2);
    expect(r.sudo).toContain("pkill -x apt-get");
    expect(r.sudo).toContain("dpkg --configure -a");
    expect(r.asked).toEqual(["azure.test", "archive.test"]);
  });

  it("stops a slow try after its limit, but lets the last one go on while its output moves", () => {
    const r = run(`for i in 1 2 3 4 5 6; do echo "Get:$i"; sleep .6; done`, { PLAYWRIGHT_TRIES: "2", PLAYWRIGHT_TRY_SECONDS: "2", PLAYWRIGHT_STALL_SECONDS: "3" });
    expect(r.text).toContain("not finished after 2 s (try 1 of 2)");
    expect(r.code).toBe(0);
    expect(r.calls).toBe(2);
    expect(r.asked).toEqual(["azure.test", "archive.test"]);
  });

  it("a file that grows counts as moving, without a line of output", () => {
    const r = run(`for i in 1 2 3 4 5 6 7 8; do head -c 20000 /dev/zero >> "$DOWNLOADS/package"; sleep .5; done`, { PLAYWRIGHT_TRIES: "1", PLAYWRIGHT_STALL_SECONDS: "2" });
    expect(r.code, r.text).toBe(0);
    expect(r.calls).toBe(1);
  });

  it("ends at the limit for all tries together, even when the last one still moves", () => {
    const r = run(`while :; do echo "Get"; sleep .3; done`, { PLAYWRIGHT_TRIES: "1", PLAYWRIGHT_TOTAL_SECONDS: "2" });
    expect(r.text).toContain("not finished after 2 s (try 1 of 1)");
    expect(r.code).toBe(1);
  });

  it("fails with an error after the last try, each from another mirror", () => {
    const r = run("exit 3", {});
    expect(r.text).toContain("exit code 3 (try 3 of 3)");
    expect(r.text).toMatch(/::error::playwright install-deps chromium did not finish: 3 of 3 tries in \d+ s/);
    expect(r.code).toBe(1);
    expect(r.asked).toEqual(["azure.test", "archive.test", "security.test"]);
  });
});

// The job that plays in Safari's engine gets its packages straight from apt. On 2026-12-29 the first Ubuntu mirror sent nothing:
// `timeout 120 sudo apt-get update` ended with 124, and because a step's shell stops at the first command that fails, the loop
// of three tries ended with its first one. The step's own script runs here as GitHub runs it (`bash -e`).
describe.skipIf(process.platform !== "linux")("the packages of the Safari job", () => {
  const step = () => {
    const text = readFileSync(join(ROOT, ".github/workflows/waterfront-playthrough.yml"), "utf8");
    const found = text.split(/\n(?=\s+- (?:name|uses|run|if): )/).find((s) => s.includes("webkit2gtk-driver xvfb"));
    if (!found) throw new Error("waterfront-playthrough.yml no longer installs webkit2gtk-driver");
    const [, indent = "", body = ""] = /\n(\s+)run: \|\n([\s\S]*)$/.exec(found) ?? [];
    return { found, script: body.replaceAll(`\n${indent}  `, "\n").replace(`${indent}  `, "") };
  };

  /** `update` and `install` say how each try ends: 0 is good, 124 is a server that sent nothing. */
  function run(update: number[], install: number[]) {
    const dir = mkdtempSync(join(tmpdir(), "safari-packages-"));
    try {
      const mirrors = join(dir, "apt-mirrors.txt");
      writeFileSync(mirrors, "http://azure.test/ubuntu/\tpriority:1\nhttps://archive.test/ubuntu/\tpriority:2\nhttps://security.test/ubuntu/\tpriority:3\n");
      writeFileSync(join(dir, "calls"), "");
      writeFileSync(join(dir, "sudo"), `#!/usr/bin/env bash
if [ "$1" = sed ]; then exec "$@"; fi
what=other; codes=(0)
case " $* " in *" update "*) what=update; codes=(${update.join(" ")});; *" install "*) what=install; codes=(${install.join(" ")});; esac
n=$(grep -c "^$what " "${join(dir, "calls")}")
echo "$what $(sort -t: -k3 -n "${mirrors}" | head -n 1 | cut -d/ -f3)" >> "${join(dir, "calls")}"
exit "\${codes[$n]:-0}"
`);
      writeFileSync(join(dir, "sleep"), "#!/usr/bin/env bash\n");
      writeFileSync(join(dir, "dpkg-query"), "#!/usr/bin/env bash\necho installed\n");
      for (const f of ["sudo", "sleep", "dpkg-query"]) chmodSync(join(dir, f), 0o755);
      const out = spawnSync("bash", ["-e", "-c", step().script], { env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, APT_MIRRORS: mirrors }, encoding: "utf8", timeout: 20_000 });
      return { code: out.status, text: `${out.stdout}${out.stderr}`, calls: readFileSync(join(dir, "calls"), "utf8").trim().split("\n") };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it("asks once when the first server answers", () => {
    const r = run([0], [0]);
    expect(r.code, r.text).toBe(0);
    expect(r.calls).toEqual(["update azure.test", "install azure.test"]);
  });

  it("a server that sends nothing ends one try, not the job: the next try asks another server", () => {
    const r = run([124, 0], [0]);
    expect(r.code, r.text).toBe(0);
    expect(r.calls).toEqual(["update azure.test", "update archive.test", "install archive.test"]);
  });

  it("an install that breaks off is tried again too", () => {
    const r = run([0, 0], [100, 0]);
    expect(r.code, r.text).toBe(0);
    expect(r.calls).toEqual(["update azure.test", "install azure.test", "update archive.test", "install archive.test"]);
  });

  it("fails when three tries bring no packages", () => {
    const r = run([124, 124, 124], []);
    expect(r.code).toBe(1);
    expect(r.calls).toEqual(["update azure.test", "update archive.test", "update security.test"]);
    expect(r.text).toContain("::error::");
  });

  it("the step's own time limit leaves room for the last try", () => {
    const { found, script } = step();
    const tries = Number(/for try in ([\d ]+);/.exec(script)?.[1]?.trim().split(" ").length);
    const each = [...script.matchAll(/timeout (\d+) sudo/g)].reduce((sum, m) => sum + Number(m[1]), 0);
    const pause = Number(/sleep (\d+)/.exec(script)?.[1]);
    expect(tries).toBe(3);
    expect(stepLimit(found)).toBeGreaterThanOrEqual(tries * each + (tries - 1) * pause);
  });
});
