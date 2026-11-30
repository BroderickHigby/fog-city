#!/usr/bin/env python3
"""One GPU at a time for captures and timings, and a watch for anyone else's eo-app.

The lock is a folder made with one atomic mkdir: `~/Code/earth/.eo-gpu-lock/`
(EO_GPU_LOCK_DIR names another), holding `owner.json` (owner, pid, the pid's
start time, host, command, when). A lock whose pid is gone, or whose pid now
belongs to another process (a different start time), is stale and is broken;
a lock left half made (no owner.json for 60 s) too.

Other sessions may not take the lock, so while a run holds it a watcher
samples the `eo-app` processes every 2 s; any eo-app that is not in this
run's own process tree marks the run invalid (its timings and captures were
made on a shared GPU).

  gpu_lock.py status
  gpu_lock.py run [--owner NAME] [--wait S] [--report FILE.json] [--strict] -- CMD ...
  gpu_lock.py break-stale
"""

import argparse
import json
import os
import shutil
import socket
import subprocess
import sys
import threading
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import common  # noqa: E402

DEFAULT_LOCK = os.path.join("~", "Code", "earth", ".eo-gpu-lock")
HALF_MADE_S = 60.0
SAMPLE_S = 2.0


def lock_path():
    return os.path.abspath(os.path.expanduser(os.environ.get("EO_GPU_LOCK_DIR") or DEFAULT_LOCK))


def process_start(pid):
    """The process's start time as `ps` prints it (None if there is no such process)."""
    try:
        r = subprocess.run(["ps", "-o", "lstart=", "-p", str(pid)], capture_output=True, text=True, timeout=10)
    except (OSError, subprocess.TimeoutExpired):
        return None
    s = r.stdout.strip()
    return s or None


def pid_alive(pid):
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    return True


class Busy(Exception):
    pass


def _exit_on_term():
    """SIGTERM and SIGHUP raise SystemExit, so a `finally` (or `with`) releases the lock when the run is killed."""
    import signal
    import threading as _t
    if _t.current_thread() is not _t.main_thread():
        return
    for sig in (signal.SIGTERM, signal.SIGHUP):
        if signal.getsignal(sig) in (signal.SIG_DFL, None):
            signal.signal(sig, lambda n, f: sys.exit(128 + n))


class GpuLock:
    def __init__(self, owner, command=None, path=None):
        self.owner = owner
        self.command = command if command is not None else " ".join(sys.argv)
        self.path = path or lock_path()
        self.held = False
        self.info = None

    # -- reading -------------------------------------------------------------

    def holder(self):
        """The current owner.json (None when the lock is free; {} when half made)."""
        if not os.path.isdir(self.path):
            return None
        try:
            return common.load_json(os.path.join(self.path, "owner.json"))
        except (OSError, ValueError):
            return {}

    def stale_reason(self, h=None):
        h = self.holder() if h is None else h
        if h is None:
            return None
        if h == {}:
            try:
                age = time.time() - os.stat(self.path).st_mtime
            except OSError:
                return None
            return f"half made {age:.0f} s ago (no owner.json)" if age > HALF_MADE_S else None
        if h.get("host") not in (None, socket.gethostname()):
            return None  # another machine's lock: never broken from here
        pid = h.get("pid")
        if not isinstance(pid, int) or not pid_alive(pid):
            return f"pid {pid} is gone"
        start = process_start(pid)
        if h.get("pid_start") and start and start != h["pid_start"]:
            return f"pid {pid} now belongs to another process (started {start}, the owner {h['pid_start']})"
        return None

    # -- taking and giving back ----------------------------------------------

    def break_stale(self):
        reason = self.stale_reason()
        if reason is None:
            return None
        grave = f"{self.path}.stale-{os.getpid()}-{int(time.time() * 1000)}"
        try:
            os.rename(self.path, grave)  # atomic: only one breaker wins
        except OSError:
            return None
        shutil.rmtree(grave, ignore_errors=True)
        return reason

    def try_acquire(self):
        _exit_on_term()
        os.makedirs(os.path.dirname(self.path), exist_ok=True)
        try:
            os.mkdir(self.path)
        except FileExistsError:
            return False
        self.info = {"owner": self.owner, "pid": os.getpid(), "pid_start": process_start(os.getpid()), "host": socket.gethostname(),
                     "command": self.command, "since": common.now_iso(), "since_epoch": time.time()}
        common.save_json(os.path.join(self.path, "owner.json"), self.info)
        self.held = True
        return True

    def acquire(self, wait_s=0.0, poll_s=2.0, log=None):
        t0 = time.time()
        said = False
        while True:
            if self.try_acquire():
                return self
            reason = self.break_stale()
            if reason:
                if log:
                    log(f"broke a stale GPU lock: {reason}")
                continue
            if time.time() - t0 >= wait_s:
                raise Busy(f"the GPU lock {self.path} is held by {self.holder()}")
            if log and not said:
                log(f"waiting for the GPU lock held by {self.holder()}")
                said = True
            time.sleep(poll_s)

    def release(self):
        if not self.held:
            return
        h = self.holder()
        if h and h.get("pid") == os.getpid() and h.get("since_epoch") == self.info.get("since_epoch"):
            try:
                os.unlink(os.path.join(self.path, "owner.json"))
            except OSError:
                pass
            try:
                os.rmdir(self.path)
            except OSError:
                shutil.rmtree(self.path, ignore_errors=True)
        self.held = False

    def __enter__(self):
        return self.acquire()

    def __exit__(self, *exc):
        self.release()


# ---------------------------------------------------------------------------
# The watcher.


# eo-app and its renamed copies (eo-app-fix, eo-app-base-8ab8707d, ...): the sessions keep binaries under such names
EO_APP_NAME = "eo-app(-.*)?"


def list_eo_apps():
    """[(pid, ppid, command)] of every process named eo-app or eo-app-<anything>."""
    try:
        r = subprocess.run(["pgrep", "-x", EO_APP_NAME], capture_output=True, text=True, timeout=10)
    except (OSError, subprocess.TimeoutExpired):
        return []
    pids = [p for p in r.stdout.split() if p.isdigit()]
    if not pids:
        return []
    r = subprocess.run(["ps", "-o", "pid=,ppid=,command=", "-p", ",".join(pids)], capture_output=True, text=True, timeout=10)
    out = []
    for line in r.stdout.splitlines():
        parts = line.strip().split(None, 2)
        if len(parts) >= 2 and parts[0].isdigit() and parts[1].isdigit():
            out.append((int(parts[0]), int(parts[1]), parts[2] if len(parts) > 2 else ""))
    return out


def parent_of(pid):
    try:
        r = subprocess.run(["ps", "-o", "ppid=", "-p", str(pid)], capture_output=True, text=True, timeout=10)
        s = r.stdout.strip()
        return int(s) if s.isdigit() else None
    except (OSError, subprocess.TimeoutExpired):
        return None


def in_tree(pid, root, ppid=None, parent=parent_of):
    """Whether `pid` descends from `root` (or is it)."""
    seen = 0
    cur, nxt = pid, ppid
    while cur and cur > 1 and seen < 64:
        if cur == root:
            return True
        cur = nxt if nxt is not None else parent(cur)
        nxt = None
        seen += 1
    return cur == root


class OverlapWatch:
    """Samples eo-app processes every `every_s`; one outside `root`'s tree while one inside it runs is an overlap.

    While no eo-app of `root`'s tree is running (the run still waits its turn in the
    sessions' shared runner, or has finished) another eo-app is that runner's turn, not
    an overlap: those samples are only counted (`queued_samples`).
    """

    def __init__(self, root=None, every_s=SAMPLE_S, lister=list_eo_apps, parent=parent_of):
        self.root = root or os.getpid()
        self.every_s = every_s
        self.lister = lister
        self.parent = parent
        self.overlaps = {}
        self.samples = 0
        self.own_samples = 0
        self.own_started = None  # time.time() of the first sample that saw this tree's eo-app
        self.queued_samples = 0
        self._stop = threading.Event()
        self._thread = None

    def sample(self):
        self.samples += 1
        t = common.now_iso()
        procs = list(self.lister())
        mine = {pid for pid, ppid, _ in procs if in_tree(pid, self.root, ppid, self.parent)}
        foreign = [(pid, cmd) for pid, _, cmd in procs if pid not in mine]
        if not mine:
            if foreign:
                self.queued_samples += 1
            return
        self.own_samples += 1
        if self.own_started is None:
            self.own_started = time.time()
        for pid, cmd in foreign:
            o = self.overlaps.setdefault(pid, {"pid": pid, "command": cmd, "first_seen": t})
            o["last_seen"] = t

    def _run(self):
        while not self._stop.is_set():
            try:
                self.sample()
            except Exception as e:  # a failed sample is recorded, never fatal
                self.overlaps.setdefault(-1, {"pid": None, "command": f"sampling failed: {e}", "first_seen": common.now_iso()})
            self._stop.wait(self.every_s)

    def start(self):
        self.sample()
        self._thread = threading.Thread(target=self._run, daemon=True)
        self._thread.start()
        return self

    def stop(self):
        self._stop.set()
        if self._thread:
            self._thread.join(timeout=10)
        self.sample()
        return self

    def report(self):
        ov = [o for k, o in sorted(self.overlaps.items()) if k != -1]
        failed = self.overlaps.get(-1)
        return {"valid": not ov and not failed, "samples": self.samples, "own_samples": self.own_samples,
                "queued_samples": self.queued_samples, "every_s": self.every_s,
                "overlapping_eo_app": ov, "sampling_failed": failed}


def wait_quiet(quiet_s=60.0, max_wait_s=3600.0, root=None, lister=list_eo_apps, parent=parent_of, every_s=SAMPLE_S, log=None):
    """Wait until no eo-app outside `root`'s tree has been seen for `quiet_s`; returns the seconds waited (raises Busy past `max_wait_s`)."""
    if quiet_s <= 0:
        return 0.0
    root = root or os.getpid()
    t0 = time.time()
    quiet_since = t0
    said = False
    while True:
        foreign = [(p, c) for p, pp, c in lister() if not in_tree(p, root, pp, parent)]
        now = time.time()
        if foreign:
            quiet_since = now
            if log and not said:
                log(f"waiting for the GPU to go quiet: {[(p, c[:80]) for p, c in foreign]}")
                said = True
        elif now - quiet_since >= quiet_s:
            return now - t0
        if now - t0 > max_wait_s:
            raise Busy(f"the GPU was not quiet for {quiet_s} s within {max_wait_s} s: {foreign}")
        time.sleep(every_s)


# ---------------------------------------------------------------------------


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("status")
    sub.add_parser("break-stale")
    p = sub.add_parser("run")
    p.add_argument("--owner", default="gpu_lock.py run")
    p.add_argument("--wait", type=float, default=3600.0)
    p.add_argument("--report")
    p.add_argument("--strict", action="store_true", help="exit 3 when another eo-app overlapped the run")
    p.add_argument("command", nargs=argparse.REMAINDER)
    a = ap.parse_args(argv)
    lock = GpuLock("status")
    if a.cmd == "status":
        h = lock.holder()
        print("free" if h is None else json.dumps({**h, "stale": lock.stale_reason(h)}, indent=1))
        print("eo-app now:", list_eo_apps())
        return 0
    if a.cmd == "break-stale":
        r = lock.break_stale()
        print(f"broke it: {r}" if r else "nothing stale to break")
        return 0
    cmd = a.command[1:] if a.command[:1] == ["--"] else a.command
    if not cmd:
        common.die("run needs a command after --")
    lock = GpuLock(a.owner, " ".join(cmd))
    try:
        lock.acquire(a.wait, log=lambda m: print(m, file=sys.stderr))
    except Busy as e:
        common.die(str(e), 4)
    t0 = common.now_iso()
    watch = OverlapWatch().start()
    try:
        code = subprocess.call(cmd)
    finally:
        watch.stop()
        lock.release()
    rep = {"command": cmd, "started": t0, "ended": common.now_iso(), "exit_code": code, **watch.report()}
    if a.report:
        common.save_json(a.report, rep)
    if not rep["valid"]:
        print(f"INVALID RUN: another eo-app overlapped it: {rep['overlapping_eo_app']}", file=sys.stderr)
        if a.strict:
            return 3
    return code


if __name__ == "__main__":
    sys.exit(main())
