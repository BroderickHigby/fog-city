"""Unit tests for bench_ab.py; no GPU.

  python3 -I -m unittest discover -s native/tools/tests -v
"""

import contextlib
import io
import json
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import bench_ab  # noqa: E402


def seg(name, serial, enc_min, pump_min=0.2, frame=6.0, used_split=None):
    return {
        "name": name,
        "gpu_serial_ms": serial,
        "cpu_encode_submit_ms": {"min": enc_min, "median": enc_min + 1.0},
        "cpu_streaming_pump_ms": {"min": pump_min},
        "budget": {"budget_ms": 10.0, "frame_total_ms": {"median": frame},
                   "used_split_ms_median": used_split or {"gpu_draw": 1.0}},
    }


def run(path, segs, width=1920):
    return {"_path": path, "adapter": {"name": "gpu"}, "settings": {"width": width, "height": 1080, "msaa": 1},
            "look": {"render_size": [1920, 1080]}, "segments": segs}


class BenchAb(unittest.TestCase):
    def test_gpu_is_the_serial_sum_with_water_and_glass(self):
        s = seg("waterfront", {"city": 1.2, "water_and_glass": 1.3, "post": 0.5}, 1.8, used_split={"gpu_draw": 1.2})
        self.assertAlmostEqual(bench_ab.gpu_ms(s), 3.0)

    def test_cpu_is_encode_min_plus_pump_min(self):
        self.assertAlmostEqual(bench_ab.cpu_ms(seg("a", {"city": 1}, 1.5, pump_min=0.25)), 1.75)

    def test_cost_beyond_measured_noise(self):
        base = [run("a1", [seg("p", {"city": 3.0, "water_and_glass": 1.0}, 1.5)]),
                run("a2", [seg("p", {"city": 3.1, "water_and_glass": 1.0}, 1.6)])]
        new = [run("b1", [seg("p", {"city": 3.0, "water_and_glass": 1.5}, 1.5)]),
               run("b2", [seg("p", {"city": 3.05, "water_and_glass": 1.5}, 1.55)])]
        r = bench_ab.compare(base, new)["segments"][0]
        self.assertAlmostEqual(r["gpu"]["noise"], bench_ab.NOISE_FLOOR_MS["gpu"])  # spread 0.1 is under the floor
        self.assertEqual(r["gpu"]["verdict"], "cost")
        self.assertEqual(r["top_pass"][0], "water_and_glass")
        self.assertEqual(r["cpu"]["verdict"], "within noise")

    def test_saving_and_within_noise(self):
        self.assertEqual(bench_ab.verdict(-0.3, 0.1), "saving")
        self.assertEqual(bench_ab.verdict(0.05, 0.1), "within noise")
        self.assertEqual(bench_ab.verdict(0.5, None), "unmeasured")

    def test_one_run_a_side_gives_no_verdict(self):
        res = bench_ab.compare([run("a", [seg("p", {"city": 3.0}, 1.5)])], [run("b", [seg("p", {"city": 4.0}, 1.5)])])
        self.assertEqual(res["segments"][0]["gpu"]["verdict"], "unmeasured")
        self.assertIn("Noise unmeasured", bench_ab.report(res, markdown=False))

    def test_same_build_within_floor_is_not_a_saving(self):
        # 2026-12-08 same-build repeats: city_overview 4.76/4.69 alone vs 4.60/4.58 side by side
        base = [run("a1", [seg("p", {"city": 4.76}, 2.80)]), run("a2", [seg("p", {"city": 4.69}, 2.81)])]
        new = [run("c1", [seg("p", {"city": 4.60}, 2.66)]), run("c2", [seg("p", {"city": 4.58}, 2.48)])]
        r = bench_ab.compare(base, new)["segments"][0]
        self.assertEqual(r["gpu"]["verdict"], "within noise")
        self.assertEqual(r["cpu"]["verdict"], "within noise")

    def test_interference_is_set_aside(self):
        self.assertEqual(bench_ab.split_disturbed([3.58, 3.61], 0.5), ([3.58, 3.61], []))
        self.assertEqual(bench_ab.split_disturbed([3.54, 5.48], 0.5), ([3.54], [5.48]))
        # street_walk 2026-12-08: alone 3.58/3.61, two benches drawing at once 3.54/5.48
        base = [run("a1", [seg("p", {"city": 3.58}, 2.0)]), run("a2", [seg("p", {"city": 3.61}, 2.0)])]
        new = [run("c1", [seg("p", {"city": 3.54}, 2.0)]), run("c2", [seg("p", {"city": 5.48}, 2.0)])]
        res = bench_ab.compare(base, new)
        r = res["segments"][0]
        self.assertEqual(r["disturbed"]["new"], [5.48])
        self.assertAlmostEqual(r["gpu"]["new"], 3.54)
        self.assertTrue(r["needs_rerun"])
        self.assertIn("run them again", bench_ab.report(res, markdown=False))

    def test_mismatched_settings_warn(self):
        res = bench_ab.compare([run("a", [seg("p", {"city": 3.0}, 1.5)])],
                               [run("b", [seg("p", {"city": 3.0}, 1.5)], width=1280)])
        self.assertTrue(any("settings.width" in m for m in res["mismatches"]))
        self.assertIn("WARNING", bench_ab.report(res, markdown=True))

    def test_directory_stands_for_its_result(self):
        with tempfile.TemporaryDirectory() as d:
            with open(os.path.join(d, "bench-x-1.json"), "w") as f:
                json.dump(run("ignored", [seg("p", {"city": 1.0}, 1.0)]), f)
            self.assertTrue(bench_ab.load_run(d)["_path"].endswith("bench-x-1.json"))

    def test_rounds_alternate_a_b_b_a(self):
        calls = []
        with tempfile.TemporaryDirectory() as d:
            def fake_call(cmd, stdout, stderr):
                out = cmd[cmd.index("--out") + 1]
                calls.append(cmd[cmd.index("--label") + 1])
                with open(os.path.join(out, "bench-x-1.json"), "w") as f:
                    json.dump(run("x", [seg("p", {"city": 1.0}, 1.0)]), f)
                return 1  # --check-max exits 1 on a spike and still writes its result
            orig = bench_ab.subprocess.call
            bench_ab.subprocess.call = fake_call
            try:
                with contextlib.redirect_stderr(io.StringIO()):
                    base, new = bench_ab.run_ab(bench_ab.Path(d), "eo-app --bench --no-x", "eo-app --bench", 2)
            finally:
                bench_ab.subprocess.call = orig
        self.assertEqual(calls, ["base-1", "new-1", "new-2", "base-2"])
        self.assertEqual(len(base), 2)
        self.assertEqual(len(new), 2)

    def test_disturbed_paths_run_again_alone(self):
        calls = []
        gpu = {"base-1": 3.6, "new-1": 3.6, "new-2": 5.5, "base-2": 3.6, "new-retry1": 3.6, "base-retry1": 3.6}
        with tempfile.TemporaryDirectory() as d:
            def fake_call(cmd, stdout, stderr):
                label = cmd[cmd.index("--label") + 1]
                segs = cmd[cmd.index("--segments") + 1] if "--segments" in cmd else "p,q"
                calls.append((label, segs))
                out = cmd[cmd.index("--out") + 1]
                with open(os.path.join(out, "bench-x-1.json"), "w") as f:
                    json.dump(run(label, [seg(n, {"city": gpu[label] if n == "p" else 3.0}, 1.0) for n in segs.split(",")]), f)
                return 0
            orig = bench_ab.subprocess.call
            bench_ab.subprocess.call = fake_call
            try:
                with contextlib.redirect_stderr(io.StringIO()):
                    base, new = bench_ab.run_ab(bench_ab.Path(d), "eo-app --bench --no-x", "eo-app --bench", 2)
                res = bench_ab.compare([bench_ab.load_run(p) for p in base], [bench_ab.load_run(p) for p in new])
            finally:
                bench_ab.subprocess.call = orig
        self.assertEqual(calls[4:], [("new-retry1", "p"), ("base-retry1", "p")])
        self.assertEqual(len(calls), 6)  # clean after one retry: no second
        p = res["segments"][0]
        self.assertFalse(p["needs_rerun"])
        self.assertEqual(p["disturbed"]["new"], [5.5])
        self.assertEqual(p["gpu"]["verdict"], "within noise")


if __name__ == "__main__":
    unittest.main()
