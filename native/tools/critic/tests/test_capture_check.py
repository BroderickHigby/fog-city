"""capture_check.py (plan TL7): every planted fault refuses the capture or the pair.

  python3 -I -m unittest discover -s native/tools/critic/tests -p 'test_capture_check.py' -v
"""

import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

TOOLS = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, TOOLS)

import capture_check  # noqa: E402


def make_capture(root: Path, extra_flags=(), size=(64, 36), shots=("e1", "e2"), settled=True, log="ok\n", time=12.0):
    (root / "corridor").mkdir(parents=True)
    for name in shots:
        cmd = [str(root / "bin/eo-app"), "--shots", "/x/corridor.json", "--out", str(root / "corridor"), "--width", str(size[0]), "--height", str(size[1]), "--play-look", *extra_flags]
        rec = {"name": name, "width": size[0], "height": size[1], "command_line": cmd, "build": {"commit": "abc"},
               "settle": {"settled": settled, "unsettled": None if settled else "street settled false"},
               "input": {"name": name, "time_of_day": time}, "time_of_day": time, "weather": "clear", "sky": "fair_cumulus",
               "blocked_view": None, "eye_inside_building": None, "notes": []}
        (root / "corridor" / f"{name}.json").write_text(json.dumps(rec))
        (root / "corridor" / f"{name}.png").write_bytes(b"\x89PNG")
    (root / "corridor.log").write_text(log)
    (root / "DONE").write_text("captured 2 PNGs (exit 0; corridor 9 s)\n")
    (root / "flags.txt").write_text(f"--play-look {' '.join(extra_flags)}\nEO_NATIVE_CACHE=/c/{root.name} RES={size[0]}x{size[1]} CARD8_S=3\n")
    return root


class CaptureCheck(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.d = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def test_a_clean_capture_and_a_clean_pair_pass(self):
        a = make_capture(self.d / "a")
        b = make_capture(self.d / "b", extra_flags=["--my-feature"])
        self.assertTrue(capture_check.check_one(a)["accepted"])
        rep = capture_check.check_pair(a, b, ["--my-feature"])
        self.assertTrue(rep["accepted"], rep["reasons"])

    def test_a_planted_panic_is_refused(self):
        a = make_capture(self.d / "a", log="thread 'main' panicked at x.rs:1\n")
        rep = capture_check.check_one(a)
        self.assertFalse(rep["accepted"])
        self.assertIn("panicked", " ".join(rep["reasons"]))

    def test_an_unsettled_shot_is_refused(self):
        rep = capture_check.check_one(make_capture(self.d / "a", settled=False))
        self.assertFalse(rep["accepted"])
        self.assertIn("not settled", " ".join(rep["reasons"]))

    def test_a_missing_picture_is_refused(self):
        a = make_capture(self.d / "a")
        (a / "corridor" / "e2.png").unlink()
        self.assertIn("no picture", " ".join(capture_check.check_one(a)["reasons"]))

    def test_a_pair_with_another_switch_or_size_or_pose_is_refused(self):
        a = make_capture(self.d / "a")
        b = make_capture(self.d / "b", extra_flags=["--my-feature", "--other"])
        self.assertIn("beyond the feature", " ".join(capture_check.check_pair(a, b, ["--my-feature"])["reasons"]))
        c = make_capture(self.d / "c", extra_flags=["--my-feature"], size=(32, 18))
        self.assertIn("sizes differ", " ".join(capture_check.check_pair(a, c, ["--my-feature"])["reasons"]))
        e = make_capture(self.d / "e", extra_flags=["--my-feature"], shots=("e1",))
        self.assertIn("shot lists differ", " ".join(capture_check.check_pair(a, e, ["--my-feature"])["reasons"]))
        t = make_capture(self.d / "t", extra_flags=["--my-feature"], time=18.5)
        self.assertIn("time, weather or sky differ", " ".join(capture_check.check_pair(a, t, ["--my-feature"])["reasons"]))


if __name__ == "__main__":
    unittest.main()
