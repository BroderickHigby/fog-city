#!/usr/bin/env python3
"""Run the workspace's test binaries and check every result against a list.

CI (.github/workflows/tests.yml) runs this on a Linux runner with no GPU:

    python3 scripts/ci/run-tests.py --report ci-report

It builds every test binary once (`cargo test --release --locked --no-run`),
runs each binary itself, and reads each test's result and time from the
test harness's JSON events. A test must pass unless
scripts/ci/test-expectations.txt records it:

    fails       the test fails on main today, an open defect the owner
                approved recording (adding a line is the same decision as
                loosening a test: AGENTS.md, "Stop and ask")
    needs-gpu   the test needs a GPU adapter, which the runner does not have;
                it still runs, and must fail with a message naming the adapter
    flaky       a known flaky test (native/README.md): when it fails in the
                full run it runs again alone, and must pass then
    gpu-bench   the whole binary launches the real program on a GPU; CI does
                not run it (the test name is `*`)

The run fails on
  * a test that fails and has no line (a new failure),
  * a `fails` or `needs-gpu` test that passes (fixed, or it never needed a
    GPU: delete its line),
  * a `needs-gpu` test whose failure does not name the adapter,
  * a `flaky` test that fails again when it runs alone,
  * a line whose test did not run (renamed or deleted: delete the line),
  * a binary that crashed, hung past --timeout, or printed no results.

Other arguments go to cargo (for example `-p eo-look`); by default the
whole workspace is built. Python 3 standard library only.
"""

from __future__ import annotations

import argparse
import codecs
import json
import os
import selectors
import signal
import subprocess
import sys
import time
from dataclasses import dataclass, field
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
NATIVE_DIR = REPO_ROOT / "native"
DEFAULT_EXPECT = REPO_ROOT / "scripts" / "ci" / "test-expectations.txt"
OUTCOMES = ("fails", "needs-gpu", "flaky", "gpu-bench")
# What a test that needs a GPU prints when there is none: eo-render's test
# helpers say "a GPU adapter is required", wgpu says "No suitable adapter".
ADAPTER_WORDS = ("adapter",)
SLOW_S = 60.0


@dataclass
class Binary:
    package: str
    target: str  # lib, bin:<name> or test:<name>
    exe: str
    cwd: Path
    version: str

    @property
    def key(self) -> str:
        return f"{self.package} {self.target}"


@dataclass
class Expect:
    outcome: str
    package: str
    target: str
    test: str
    line: int

    @property
    def key(self) -> tuple[str, str, str]:
        return (self.package, self.target, self.test)


@dataclass
class Result:
    binary: Binary
    name: str
    status: str  # ok, failed, ignored, hung
    seconds: float | None = None
    output: str = ""
    alone: str = ""  # a flaky test's result when it ran again alone


@dataclass
class Run:
    binary: Binary
    seconds: float
    exit_code: int | None
    tests: list[Result] = field(default_factory=list)
    suite_seen: bool = False
    note: str = ""
    peak_mib: float | None = None


def read_expectations(path: Path) -> list[Expect]:
    out: list[Expect] = []
    if not path.exists():
        return out
    for i, raw in enumerate(path.read_text().splitlines(), 1):
        line = raw.split("#", 1)[0].strip()
        if not line:
            continue
        parts = line.split()
        if len(parts) != 4 or parts[0] not in OUTCOMES:
            sys.exit(f"{path}:{i}: expected `<{'|'.join(OUTCOMES)}> <package> <target> <test>`, got: {raw}")
        if (parts[0] == "gpu-bench") != (parts[3] == "*"):
            sys.exit(f"{path}:{i}: `gpu-bench` names a whole binary (`*`), the other outcomes one test")
        out.append(Expect(parts[0], parts[1], parts[2], parts[3], i))
    seen: dict[tuple[str, str, str], int] = {}
    for e in out:
        if e.key in seen:
            sys.exit(f"{path}:{e.line}: duplicate of line {seen[e.key]}")
        seen[e.key] = e.line
    return out


def build(cargo_args: list[str], native: Path) -> tuple[list[Binary], float, bool]:
    meta = json.loads(
        subprocess.run(
            ["cargo", "metadata", "--no-deps", "--format-version", "1", "--locked"],
            cwd=native, check=True, capture_output=True, text=True,
        ).stdout
    )
    pkgs = {p["id"]: p for p in meta["packages"]}
    cmd = ["cargo", "test", "--release", "--locked", "--no-run", "--no-fail-fast", "--message-format=json-render-diagnostics", *cargo_args]
    print("+ " + " ".join(cmd), flush=True)
    t0 = time.monotonic()
    proc = subprocess.Popen(cmd, cwd=native, stdout=subprocess.PIPE, text=True)
    binaries: list[Binary] = []
    assert proc.stdout is not None
    for line in proc.stdout:
        try:
            msg = json.loads(line)
        except json.JSONDecodeError:
            continue
        if msg.get("reason") != "compiler-artifact" or not msg.get("executable") or not msg["profile"]["test"]:
            continue
        pkg = pkgs.get(msg["package_id"])
        if pkg is None:
            continue
        kind = msg["target"]["kind"][0]
        target = "lib" if kind in ("lib", "rlib", "cdylib", "proc-macro") else f"{kind}:{msg['target']['name']}"
        binaries.append(Binary(pkg["name"], target, msg["executable"], Path(pkg["manifest_path"]).parent, pkg["version"]))
    # With --no-fail-fast a binary that does not build is reported and the
    # others still run.
    built_all = proc.wait() == 0
    binaries.sort(key=lambda b: (b.package, b.target))
    return binaries, time.monotonic() - t0, built_all


def oom_kills() -> int | None:
    """Processes the kernel has killed for memory in this process's cgroup.

    CI runs the tests in a cgroup with a memory limit below the runner's RAM,
    so a test that takes too much is killed instead of the runner itself.
    """
    try:
        rel = Path("/proc/self/cgroup").read_text().strip().split("::", 1)[1]
        for line in (Path("/sys/fs/cgroup") / rel.lstrip("/") / "memory.events").read_text().splitlines():
            key, value = line.split()
            if key == "oom_kill":
                return int(value)
    except (OSError, IndexError, ValueError):
        pass
    return None


def run_binary(b: Binary, timeout: float, threads: int | None, only: str | None = None) -> Run:
    cmd = [b.exe, "-Z", "unstable-options", "--format", "json", "--report-time"]
    if threads:
        cmd += ["--test-threads", str(threads)]
    if only is not None:
        cmd += ["--exact", only]
    env = dict(os.environ)
    # Stable libtest reads RUSTC_BOOTSTRAP at run time to accept its JSON
    # output; the binaries were built without it.
    env["RUSTC_BOOTSTRAP"] = "1"
    env.update({
        "CARGO_MANIFEST_DIR": str(b.cwd),
        "CARGO_MANIFEST_PATH": str(b.cwd / "Cargo.toml"),
        "CARGO_PKG_NAME": b.package,
        "CARGO_PKG_VERSION": b.version,
        "CARGO_CRATE_NAME": b.package.replace("-", "_"),
    })
    print(f"\n=== {b.key} ({Path(b.exe).name}){' ' + only + ' alone' if only else ''}", flush=True)
    run = Run(b, 0.0, None)
    ooms = oom_kills()
    started: dict[str, float] = {}
    t0 = time.monotonic()
    proc = subprocess.Popen(cmd, cwd=b.cwd, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                            start_new_session=True)
    assert proc.stdout is not None
    deadline = t0 + timeout
    decode = codecs.getincrementaldecoder("utf-8")("replace")
    sel = selectors.DefaultSelector()
    sel.register(proc.stdout, selectors.EVENT_READ)
    buf = ""
    timed_out = False
    while True:
        left = deadline - time.monotonic()
        if left <= 0:
            timed_out = True
            break
        if not sel.select(timeout=min(left, 30.0)):
            continue
        chunk = os.read(proc.stdout.fileno(), 1 << 16)
        if not chunk:
            break
        buf += decode.decode(chunk)
        while "\n" in buf:
            line, buf = buf.split("\n", 1)
            handle_line(line, run, started, t0)
    if timed_out:
        os.killpg(proc.pid, signal.SIGKILL)
        run.note = f"killed after {timeout:.0f} s"
    # wait4 gives this binary's own peak memory (KiB on Linux, bytes on macOS).
    _, status, usage = os.wait4(proc.pid, 0)
    proc.returncode = run.exit_code = os.waitstatus_to_exitcode(status)
    run.peak_mib = usage.ru_maxrss / (1 << 20 if sys.platform == "darwin" else 1 << 10)
    if buf:
        handle_line(buf, run, started, t0)
    run.seconds = time.monotonic() - t0
    done = {t.name for t in run.tests}
    for name, at in started.items():
        if name not in done:
            run.tests.append(Result(b, name, "hung", time.monotonic() - at, "still running when the binary ended"))
    if run.exit_code and run.exit_code < 0 and not timed_out:
        run.note = f"ended by signal {-run.exit_code}"
        after = oom_kills()
        if ooms is not None and after is not None and after > ooms:
            run.note += " (out of memory: the kernel killed it at the cgroup's limit)"
    print(f"    {b.key}: {run.seconds:.1f} s, peak {run.peak_mib:.0f} MiB{', ' + run.note if run.note else ''}", flush=True)
    return run


def handle_line(line: str, run: Run, started: dict[str, float], t0: float) -> None:
    s = line.strip()
    if not s.startswith("{"):
        if s:
            print(f"  | {s[:300]}")
        return
    try:
        ev = json.loads(s)
    except json.JSONDecodeError:
        print(f"  | {s[:300]}")
        return
    kind, event = ev.get("type"), ev.get("event")
    if kind == "suite" and event in ("ok", "failed"):
        run.suite_seen = True
    if kind != "test":
        return
    name = ev.get("name", "")
    if event == "started":
        started[name] = time.monotonic()
    elif event == "timeout":
        print(f"  slow: {name} has run for over {SLOW_S:.0f} s", flush=True)
    elif event in ("ok", "failed", "ignored"):
        r = Result(run.binary, name, event, ev.get("exec_time"), ev.get("stdout", ""))
        run.tests.append(r)
        if event == "failed":
            print(f"  FAILED {name} ({fmt_s(r.seconds)})", flush=True)


def fmt_s(s: float | None) -> str:
    return "-" if s is None else f"{s:.1f} s"


def first_panic(output: str) -> str:
    lines = output.splitlines()
    for i, l in enumerate(lines):
        if "panicked at" in l:
            msg = lines[i + 1] if i + 1 < len(lines) else l
            return msg.strip()[:240]
    return (lines[-1].strip() if lines else "")[:240]


def check(runs: list[Run], expects: list[Expect], skipped: list[Binary]) -> tuple[list[str], dict]:
    problems: list[str] = []
    by_key = {e.key: e for e in expects}
    seen: set[tuple[str, str, str]] = set()
    counts = {"passed": 0, "ignored": 0, "known_failures": 0, "needs_gpu": 0, "flaky_retried": 0, "unexpected": 0}
    for b in skipped:
        seen.add((b.package, b.target, "*"))
    for run in runs:
        b = run.binary
        if not run.suite_seen:
            problems.append(f"{b.key}: the binary ended without a result ({run.note or f'exit {run.exit_code}'})")
        for t in run.tests:
            key = (b.package, b.target, t.name)
            seen.add(key)
            e = by_key.get(key)
            if t.status == "ignored":
                counts["ignored"] += 1
            elif t.status == "ok":
                counts["passed"] += 1
                if e is not None and e.outcome != "flaky":
                    problems.append(f"{b.key} {t.name}: passes but line {e.line} records `{e.outcome}`; delete the line")
            else:  # failed or hung
                if e is not None and e.outcome == "flaky":
                    counts["flaky_retried"] += 1
                    if t.alone != "ok":
                        problems.append(f"{b.key} {t.name}: flaky, but failed again alone ({t.alone or 'did not run'}): {first_panic(t.output)}")
                elif e is None:
                    counts["unexpected"] += 1
                    problems.append(f"{b.key} {t.name}: {t.status}, not recorded: {first_panic(t.output)}")
                elif e.outcome == "needs-gpu":
                    counts["needs_gpu"] += 1
                    if not any(w in t.output.lower() for w in ADAPTER_WORDS):
                        problems.append(f"{b.key} {t.name}: recorded as needs-gpu but failed for another reason: {first_panic(t.output)}")
                else:
                    counts["known_failures"] += 1
    for e in expects:
        if e.key not in seen:
            problems.append(f"line {e.line}: `{e.outcome} {e.package} {e.target} {e.test}` did not run; delete or fix the line")
    return problems, counts


def summary_md(runs, skipped, problems, counts, build_s, run_s, expects) -> str:
    out: list[str] = []
    verdict = "FAIL" if problems else "PASS"
    out.append(f"## Workspace tests (no GPU): {verdict}\n")
    out.append(
        f"{counts['passed']} passed, {counts['known_failures']} recorded failures, "
        f"{counts['needs_gpu']} need a GPU, {counts['flaky_retried']} flaky failed and ran again alone, "
        f"{counts['ignored']} ignored in source, "
        f"{counts['unexpected']} unexpected. {len(runs)} binaries run, {len(skipped)} GPU bench binaries not run. "
        f"Build {build_s / 60:.1f} min, tests {run_s / 60:.1f} min.\n"
    )
    if problems:
        out.append("### Problems\n")
        out += [f"- {p}" for p in problems]
        out.append("")
    out.append("### Binaries\n")
    out.append("| Binary | Passed | Failed | Ignored | Wall | Peak memory |")
    out.append("| --- | ---: | ---: | ---: | ---: | ---: |")
    for r in sorted(runs, key=lambda r: -r.seconds):
        n = lambda s: sum(1 for t in r.tests if t.status == s)
        peak = "-" if r.peak_mib is None else f"{r.peak_mib / 1024:.1f} GiB"
        out.append(f"| {r.binary.key} | {n('ok')} | {n('failed') + n('hung')} | {n('ignored')} | {r.seconds:.1f} s | {peak} |")
    for b in skipped:
        out.append(f"| {b.key} | not run (gpu-bench) | | | | |")
    out.append("")
    timed = sorted((t for r in runs for t in r.tests if t.seconds is not None and t.status != "ignored"), key=lambda t: -(t.seconds or 0))
    out.append(f"### Slowest tests ({sum(1 for t in timed if (t.seconds or 0) >= SLOW_S)} over {SLOW_S:.0f} s)\n")
    out.append("| Test | Result | Time |")
    out.append("| --- | --- | ---: |")
    for t in timed[:30]:
        out.append(f"| {t.binary.key} `{t.name}` | {t.status} | {fmt_s(t.seconds)} |")
    out.append("")
    known = [(t, r) for r in runs for t in r.tests if t.status in ("failed", "hung")]
    if known:
        out.append("### Failures\n")
        out.append("| Test | Recorded | Message |")
        out.append("| --- | --- | --- |")
        by_key = {e.key: e for e in expects}
        for t, r in known:
            e = by_key.get((r.binary.package, r.binary.target, t.name))
            msg = first_panic(t.output).replace("|", "\\|")
            rec = (e.outcome + (f", alone: {t.alone or 'did not run'}" if e.outcome == "flaky" else "")) if e else "**no**"
            out.append(f"| {r.binary.key} `{t.name}` | {rec} | {msg} |")
        out.append("")
    return "\n".join(out)


def run_record(r: Run) -> dict:
    return {"package": r.binary.package, "target": r.binary.target, "seconds": r.seconds, "exit_code": r.exit_code,
            "peak_mib": r.peak_mib, "note": r.note,
            "tests": [{"name": t.name, "status": t.status, "seconds": t.seconds,
                       "message": first_panic(t.output) if t.status != "ok" else "", "alone": t.alone} for t in r.tests]}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--expect", type=Path, default=DEFAULT_EXPECT, help="the recorded list (default: %(default)s)")
    ap.add_argument("--report", type=Path, help="folder for summary.md and results.json")
    ap.add_argument("--timeout", type=float, default=3600, help="seconds one binary may run (default: %(default)s)")
    ap.add_argument("--test-threads", type=int, help="threads per binary (default: the harness's own)")
    ap.add_argument("--workspace-dir", type=Path, default=NATIVE_DIR, help=argparse.SUPPRESS)
    ap.add_argument("--only", action="append", default=[], help="run only binaries whose `<package> <target>` contains this")
    args, cargo_args = ap.parse_known_args()
    if cargo_args[:1] == ["--"]:
        cargo_args = cargo_args[1:]
    if not cargo_args:
        cargo_args = ["--workspace"]

    expects = read_expectations(args.expect)
    benches = {(e.package, e.target) for e in expects if e.outcome == "gpu-bench"}
    binaries, build_s, built_all = build(cargo_args, args.workspace_dir)
    run_list = [b for b in binaries if (b.package, b.target) not in benches]
    skipped = [b for b in binaries if (b.package, b.target) in benches]
    if args.only:
        run_list = [b for b in run_list if any(o in b.key for o in args.only)]
        names = {(b.package, b.target) for b in run_list}
        expects = [e for e in expects if (e.package, e.target) in names]
        skipped = []
    t0 = time.monotonic()
    runs: list[Run] = []
    if args.report:
        args.report.mkdir(parents=True, exist_ok=True)
        (args.report / "progress.jsonl").write_text(f'{{"build_seconds": {build_s:.1f}}}\n')
    flaky = {e.key for e in expects if e.outcome == "flaky"}
    for b in run_list:
        runs.append(run_binary(b, args.timeout, args.test_threads))
        for t in runs[-1].tests:
            if t.status in ("failed", "hung") and (b.package, b.target, t.name) in flaky:
                again = run_binary(b, args.timeout, 1, only=t.name)
                t.alone = next((r.status for r in again.tests if r.name == t.name), "")
        if args.report:
            # One line per binary as it ends, so a cancelled job still leaves its timings.
            with (args.report / "progress.jsonl").open("a") as f:
                f.write(json.dumps(run_record(runs[-1])) + "\n")
    run_s = time.monotonic() - t0
    problems, counts = check(runs, expects, skipped)
    if not built_all:
        problems.insert(0, "`cargo test --no-run` failed: a test binary did not build (the compiler's errors are in the log)")
    md = summary_md(runs, skipped, problems, counts, build_s, run_s, expects)
    print("\n" + md)
    if args.report:
        args.report.mkdir(parents=True, exist_ok=True)
        (args.report / "summary.md").write_text(md + "\n")
        (args.report / "results.json").write_text(json.dumps({
            "build_seconds": build_s,
            "run_seconds": run_s,
            "problems": problems,
            "counts": counts,
            "binaries": [run_record(r) for r in runs],
        }, indent=1) + "\n")
    step = os.environ.get("GITHUB_STEP_SUMMARY")
    if step:
        with open(step, "a") as f:
            f.write(md + "\n")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
