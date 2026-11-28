"""Shared helpers for the critic tools: folders, the worktree guard, JSON, digests.

Python 3 standard library only. Every tool puts its own folder first on
sys.path itself, so the tools also run under `python3 -I` (which leaves the
script's folder and the current folder off the path: a downloaded file named
like a module can never be imported).
"""

import hashlib
import json
import os
import re
import site
import subprocess
import sys
import tempfile
import time


def _user_site():
    """Under `python3 -I` the user's own site-packages (where Pillow is installed) is off: put it back, last on the path.

    Only that folder: -I still keeps the current folder, the script's folder and
    every PYTHON* variable off the path, so a downloaded file can never be imported.
    """
    if sys.flags.isolated or sys.flags.no_user_site:
        p = site.getusersitepackages()
        if isinstance(p, str) and os.path.isdir(p) and p not in sys.path:
            sys.path.append(p)


_user_site()

TOOLS = os.path.dirname(os.path.abspath(__file__))
# native/tools/critic -> the repository root
REPO = os.path.dirname(os.path.dirname(os.path.dirname(TOOLS)))

PHOTOREF_ENV = "EO_PHOTOREF_DIR"
CRITIC_ENV = "EO_CRITIC_DIR"
DEFAULT_PHOTOREF = os.path.join("~", "Code", "earth", "eo-photoref")
DEFAULT_CRITIC = os.path.join("~", "Code", "earth", "eo-critic")

# The game's clock: a fixed UTC-7 (eo-look sun.rs), whatever the date.
GAME_UTC_OFFSET_H = -7.0


class Refused(Exception):
    """A request the tools will not carry out (a folder inside a worktree, a capture not in the play look, ...)."""


# ---------------------------------------------------------------------------
# Folders and the worktree guard (a port of native/tools/target-folder.mjs).


def _same(a, b):
    """Whether `a` and `b` both exist and are one folder (same device and inode)."""
    try:
        x, y = os.stat(a), os.stat(b)
    except OSError:
        return False
    return (x.st_dev, x.st_ino) == (y.st_dev, y.st_ino)


def real_path(p, hops=0):
    """`p` with its links resolved: the real path of its deepest existing part, then the parts not made yet as written."""
    rest = []
    a = os.path.abspath(os.path.expanduser(p))
    while True:
        if os.path.exists(a):
            return os.path.join(os.path.realpath(a), *rest)
        if os.path.islink(a) and hops < 40:
            # a link to a folder not made yet is followed too (a bounded number of times, for a loop)
            link = os.readlink(a)
            return real_path(os.path.join(os.path.dirname(a), link, *rest), hops + 1)
        parent = os.path.dirname(a)
        if parent == a:
            return os.path.abspath(p)
        rest.insert(0, os.path.basename(a))
        a = parent


def worktree_above(p):
    """The first folder at or above `p`'s real path that is a git worktree's top (holds `.git`), or is this repository by identity; None outside every worktree."""
    a = real_path(p)
    while True:
        if os.path.lexists(os.path.join(a, ".git")) or _same(a, REPO):
            return a
        parent = os.path.dirname(a)
        if parent == a:
            return None
        a = parent


def check_outside_worktrees(p, what="folder"):
    """Raise Refused unless `p` lies outside every git worktree (the repository and all others)."""
    top = worktree_above(p)
    if top is not None:
        raise Refused(f"refusing to use {what} {p}: it lies inside the git worktree {top}; critic data and reference photos live outside every repository")
    return real_path(p)


def data_dir(env, default, create=True):
    """A data folder from its environment variable (or the default), checked outside every worktree."""
    p = os.path.expanduser(os.environ.get(env) or default)
    p = check_outside_worktrees(p, env)
    if create:
        os.makedirs(p, exist_ok=True)
    return p


def photoref_dir(create=True):
    return data_dir(PHOTOREF_ENV, DEFAULT_PHOTOREF, create)


def critic_dir(create=True):
    return data_dir(CRITIC_ENV, DEFAULT_CRITIC, create)


def round_dir(round_id, create=True):
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,80}", round_id):
        raise Refused(f"round id {round_id!r}: letters, digits, '.', '_' and '-' only")
    p = os.path.join(critic_dir(create), "rounds", round_id)
    if create:
        os.makedirs(p, exist_ok=True)
    return p


# ---------------------------------------------------------------------------
# JSON and digests.


def load_json(p):
    with open(p, "r", encoding="utf-8") as f:
        return json.load(f)


def save_json(p, v):
    """Write JSON atomically (a temporary file in the same folder, then a rename)."""
    d = os.path.dirname(os.path.abspath(p))
    os.makedirs(d, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=".tmp-", dir=d)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(v, f, indent=1, sort_keys=False, ensure_ascii=False)
            f.write("\n")
        os.replace(tmp, p)
    except BaseException:
        if os.path.exists(tmp):
            os.unlink(tmp)
        raise


def sha256_file(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def sha256_bytes(b):
    return hashlib.sha256(b).hexdigest()


def now_iso():
    return time.strftime("%Y-%m-%dT%H:%M:%S%z")


def git(*args, cwd=REPO):
    try:
        r = subprocess.run(["git", "-C", cwd, *args], capture_output=True, text=True, timeout=30)
    except (OSError, subprocess.TimeoutExpired):
        return None
    return r.stdout.strip() if r.returncode == 0 else None


def checkout_state(cwd=REPO):
    """The commit checked out and how many tracked files differ from it."""
    status = git("status", "--porcelain", "--untracked-files=no", cwd=cwd)
    return {
        "commit": git("rev-parse", "HEAD", cwd=cwd),
        "branch": git("rev-parse", "--abbrev-ref", "HEAD", cwd=cwd),
        "changed_tracked_files": None if status is None else len([l for l in status.splitlines() if l.strip()]),
    }


def die(msg, code=2):
    print(f"error: {msg}", file=sys.stderr)
    sys.exit(code)
