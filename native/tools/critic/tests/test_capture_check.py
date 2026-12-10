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


def make_capture(root: Path, extra_flags=(), size=(64, 36), shots=("e1", "e2"), settled=True, log="ok\n", time=12.0, exposure=0.3662063, rain=0.0, people_s=12.0, commit="abc", checkout="abc", changed=0):
    (root / "corridor").mkdir(parents=True)
    for name in shots:
        cmd = [str(root / "bin/eo-app"), "--shots", "/x/corridor.json", "--out", str(root / "corridor"), "--width", str(size[0]), "--height", str(size[1]), "--play-look", *extra_flags]
        rec = {"name": name, "width": size[0], "height": size[1], "command_line": cmd, "build": {"commit": commit, "checkout_commit": checkout, "checkout_changed_tracked_files": changed},
               "settle": {"settled": settled, "unsettled": None if settled else "street settled false"},
               "input": {"name": name, "time_of_day": time}, "time_of_day": time, "weather": "clear",
               # the shape eo-app writes: the asked-for options and weather beside what the frame measured
               "sky": {"options": "SkyOptions { clouds: true }", "weather": {"kind": "clear", "rain_mm_h": rain},
                       "exposure_target": 0.3662071, "drawn_exposure": exposure, "lamps": 38327, "sky_bytes": 166126820},
               "agents": {"sim_time_s": people_s},
               "blocked_view": None, "eye_inside_building": None, "notes": []}
        (root / "corridor" / f"{name}.json").write_text(json.dumps(rec))
        (root / "corridor" / f"{name}.png").write_bytes(b"\x89PNG")
    (root / "corridor.log").write_text(log)
    (root / "commit.txt").write_text(checkout + "\n")
    (root / "dirty.txt").write_text("")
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

    def test_measured_sky_values_may_differ_but_asked_weather_may_not(self):
        # found on the first real pair (engine loop r1): the drawn exposure moved by 6e-7
        a = make_capture(self.d / "a")
        b = make_capture(self.d / "b", extra_flags=["--my-feature"], exposure=0.3662066)
        rep = capture_check.check_pair(a, b, ["--my-feature"])
        self.assertTrue(rep["accepted"], rep["reasons"])
        w = make_capture(self.d / "w", extra_flags=["--my-feature"], rain=2.5)
        self.assertIn("time, weather or sky differ", " ".join(capture_check.check_pair(a, w, ["--my-feature"])["reasons"]))

    def test_a_pair_with_the_crowd_at_another_time_is_refused(self):
        # found on the first real pair (engine loop r1): 10.417 s vs 10.283 s moved every walker
        a = make_capture(self.d / "a")
        b = make_capture(self.d / "b", extra_flags=["--my-feature"], people_s=12.133)
        self.assertIn("people's clock differs", " ".join(capture_check.check_pair(a, b, ["--my-feature"])["reasons"]))

    # planted by the round-1 critic on copies of a real capture; each was accepted then
    def test_a_warn_file_is_refused(self):
        a = make_capture(self.d / "a")
        (a / "WARN.txt").write_text("WARNING: the shared cache was used (not /c/a) in: corridor.log\n")
        self.assertIn("WARN.txt: WARNING: the shared cache", " ".join(capture_check.check_one(a)["reasons"]))

    def test_a_capture_with_no_logs_is_refused(self):
        a = make_capture(self.d / "a")
        (a / "corridor.log").unlink()
        self.assertIn("no logs", " ".join(capture_check.check_one(a)["reasons"]))

    def test_a_capture_with_no_done_is_refused(self):
        a = make_capture(self.d / "a")
        (a / "DONE").unlink()
        self.assertIn("no DONE", " ".join(capture_check.check_one(a)["reasons"]))

    def test_a_pair_from_two_builds_is_refused_unless_a_reason_is_named(self):
        a = make_capture(self.d / "a", commit="deadbeef", checkout="deadbeef")
        b = make_capture(self.d / "b", extra_flags=["--my-feature"])
        self.assertIn("different builds", " ".join(capture_check.check_pair(a, b, ["--my-feature"])["reasons"]))
        rep = capture_check.check_pair(a, b, ["--my-feature"], builds_differ="base vs branch")
        self.assertTrue(rep["accepted"], rep["reasons"])

    def test_an_unregistered_switch_in_the_switch_report_is_refused(self):
        a = make_capture(self.d / "a", log="switch report: registry 1466 names; given 2; registered 1; unregistered 1 [--qa-planted]; read by nothing 0\n")
        self.assertIn("--qa-planted", " ".join(capture_check.check_one(a)["reasons"]))
        ok = make_capture(self.d / "b", log="switch report: registry 1466 names; given 1; registered 1; unregistered 0; read by nothing 0\n")
        self.assertTrue(capture_check.check_one(ok)["accepted"])

    def test_a_stale_binary_or_a_dirty_checkout_is_refused(self):
        # found on round 1's own bundle: a binary stamped 46b37bbc drew a checkout at 4e4e32b3
        a = make_capture(self.d / "a", commit="46b37bbc", checkout="4e4e32b3")
        self.assertIn("built at 46b37bbc", " ".join(capture_check.check_one(a)["reasons"]))
        d = make_capture(self.d / "d", changed=1)
        self.assertIn("changed tracked files", " ".join(capture_check.check_one(d)["reasons"]))
        self.assertTrue(capture_check.check_one(d, allow_dirty=True)["accepted"])


if __name__ == "__main__":
    unittest.main()
