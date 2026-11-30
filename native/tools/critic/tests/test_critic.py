"""Unit tests for the critic tools; no GPU, no network.

  python3 -I -m unittest discover -s native/tools/critic/tests -v
"""

import datetime as dt
import json
import math
import os
import random
import shutil
import subprocess
import sys
import tempfile
import unittest

TOOLS = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, TOOLS)


import aggregate  # noqa: E402
import blind_pack  # noqa: E402
import capture_round  # noqa: E402
import common  # noqa: E402
from PIL import Image, ImageDraw  # noqa: E402
import gpu_lock  # noqa: E402
import imaging as im  # noqa: E402
import metrics  # noqa: E402
import photoref_lib as pl  # noqa: E402
import pose_fit  # noqa: E402
import pose_from_photo  # noqa: E402
import report  # noqa: E402

SKY = (135, 180, 235)
LEAF_SUN = (96, 140, 52)
LEAF_SHADE = (22, 44, 18)
ROAD = (110, 108, 104)


def scene(w=96, h=64):
    """Sky on top, a sunlit and a shaded leaf block bottom left, road bottom right."""
    img = Image.new("RGB", (w, h), SKY)
    d = ImageDraw.Draw(img)
    d.rectangle([0, h // 2, w // 2 - 1, h - 1], fill=LEAF_SUN)
    d.rectangle([0, 3 * h // 4, w // 2 - 1, h - 1], fill=LEAF_SHADE)
    d.rectangle([w // 2, h // 2, w - 1, h - 1], fill=ROAD)
    return img


class TempDirs(unittest.TestCase):
    """EO_CRITIC_DIR, EO_PHOTOREF_DIR and EO_GPU_LOCK_DIR in a fresh temporary folder (outside every worktree)."""

    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix="eo-critic-test-")
        self.env = {k: os.environ.get(k) for k in ("EO_CRITIC_DIR", "EO_PHOTOREF_DIR", "EO_GPU_LOCK_DIR")}
        os.environ["EO_CRITIC_DIR"] = os.path.join(self.tmp, "critic")
        os.environ["EO_PHOTOREF_DIR"] = os.path.join(self.tmp, "photoref")
        os.environ["EO_GPU_LOCK_DIR"] = os.path.join(self.tmp, ".lock")

    def tearDown(self):
        for k, v in self.env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        shutil.rmtree(self.tmp, ignore_errors=True)


# ---------------------------------------------------------------------------


class ColourTests(unittest.TestCase):
    def test_srgb_round_trip_and_lut(self):
        for i in range(256):
            v = i / 255.0
            self.assertAlmostEqual(im.linear_to_srgb(im.srgb_to_linear(v)), v, places=9)
        self.assertAlmostEqual(im.LUT[255], 1.0)
        self.assertAlmostEqual(im.LUT[128], 0.2158605, places=6)

    def test_oklab_reference_values(self):
        L, a, b = im.oklab(1.0, 1.0, 1.0)
        self.assertAlmostEqual(L, 1.0, places=4)
        self.assertAlmostEqual(a, 0.0, places=4)
        self.assertAlmostEqual(b, 0.0, places=4)
        L, a, b = im.oklab(1.0, 0.0, 0.0)  # sRGB red (Ottosson's published value)
        self.assertAlmostEqual(L, 0.62796, places=4)
        self.assertAlmostEqual(a, 0.22486, places=4)
        self.assertAlmostEqual(b, 0.12585, places=4)
        L, C, h = im.oklch(0.0, 1.0, 0.0)
        self.assertTrue(130 < h < 150 and C > 0.2)

    def test_ciede2000_sharma_pairs(self):
        self.assertAlmostEqual(im.ciede2000((50.0, 2.6772, -79.7751), (50.0, 0.0, -82.7485)), 2.0425, places=4)
        self.assertAlmostEqual(im.ciede2000((50.0, 3.1571, -77.2803), (50.0, 0.0, -82.7485)), 2.8615, places=4)
        self.assertAlmostEqual(im.ciede2000((50.0, 2.5, 0.0), (73.0, 25.0, -18.0)), 27.1492, places=4)
        self.assertEqual(im.ciede2000((40, 10, 10), (40, 10, 10)), 0.0)

    def test_cielab_white(self):
        L, a, b = im.cielab(1.0, 1.0, 1.0)
        self.assertAlmostEqual(L, 100.0, places=3)
        self.assertAlmostEqual(a, 0.0, places=2)
        self.assertAlmostEqual(b, 0.0, places=2)

    def test_emd_of_a_shift_is_the_shift(self):
        qa = im.quantiles([random.Random(1).gauss(0, 1) for _ in range(500)])
        qb = [q + 0.75 for q in qa]
        self.assertAlmostEqual(im.emd_1d(qa, qb), 0.75, places=9)
        self.assertEqual(im.emd_1d(qa, qa), 0.0)

    def test_box_reduce_happens_in_linear_light(self):
        img = Image.new("RGB", (2, 1))
        img.putpixel((0, 0), (0, 0, 0))
        img.putpixel((1, 0), (255, 255, 255))
        fr = im.frame_from_image(img, max_edge=1)
        self.assertAlmostEqual(fr.r[0], 0.5, places=6)  # half the light, not half the code value


class MaskTests(unittest.TestCase):
    def test_auto_masks_find_sky_and_leaves(self):
        fr = im.frame_from_image(scene())
        m = im.auto_masks(fr)
        w, h = fr.w, fr.h
        at = lambda k, x, y: m[k][y * w + x]
        self.assertEqual(at("sky", 10, 5), 1)
        self.assertEqual(at("sky", 70, 50), 0)
        self.assertEqual(at("veg", 10, 40), 1)
        self.assertEqual(at("veg", 10, 60), 1)
        self.assertEqual(at("veg", 70, 50), 0)  # grey road is not a leaf
        self.assertEqual(at("veg_sun", 10, 40), 1)
        self.assertEqual(at("veg_shade", 10, 60), 1)
        self.assertEqual(at("veg_sun", 10, 60), 0)

    def test_sky_must_touch_the_top(self):
        img = scene()
        ImageDraw.Draw(img).rectangle([60, 40, 70, 50], fill=SKY)  # a sky-coloured patch inside the road
        m = im.auto_masks(im.frame_from_image(img))
        self.assertEqual(m["sky"][45 * 96 + 65], 0)

    def test_polygon_and_image_masks(self):
        m = im.mask_from_polygons([[[0, 0], [0.5, 0], [0.5, 0.5], [0, 0.5]]], (10, 10))
        self.assertEqual(m[2 * 10 + 2], 1)
        self.assertEqual(m[8 * 10 + 8], 0)
        mp = im.mask_from_polygons([[[0, 0], [50, 0], [50, 50], [0, 50]]], (10, 10), "px", (100, 100))
        self.assertEqual(mp, m)
        d = tempfile.mkdtemp()
        try:
            p = os.path.join(d, "m.png")
            im.mask_to_image(m, (10, 10)).save(p)
            self.assertEqual(im.mask_from_image(p, (10, 10)), m)
        finally:
            shutil.rmtree(d)

    def test_closing_fills_small_gaps(self):
        m = [1] * 100
        m[55] = 0
        self.assertEqual(im.closing(m, (10, 10), 3)[55], 1)


class MetricTests(unittest.TestCase):
    def setUp(self):
        self.fr = im.frame_from_image(scene())
        self.out = metrics.analyse_frame(self.fr)

    def test_ratios_in_both_spaces(self):
        v = self.out["regions"]["veg_sun"]
        r, g, b = (c / 255.0 for c in LEAF_SUN)
        self.assertAlmostEqual(v["ratios"]["b_g"], b / g, places=3)
        self.assertAlmostEqual(v["ratios"]["r_g"], r / g, places=3)
        lr, lg, lb = (im.srgb_to_linear(c) for c in (r, g, b))
        self.assertAlmostEqual(v["ratios_linear"]["b_g"], lb / lg, places=4)
        self.assertEqual(v["ratios"]["space"], im.SRGB)
        self.assertEqual(v["ratios_linear"]["space"], im.LINEAR)
        self.assertAlmostEqual(v["saturation"]["of_mean"], (g - b) / g, places=3)

    def test_every_group_names_its_colour_space(self):
        for cls, reg in self.out["regions"].items():
            for k, grp in reg.items():
                if isinstance(grp, dict):
                    self.assertIn("space", grp, f"{cls}.{k}")
        for g in self.out["sun_shade_ev_gap"].values():
            self.assertIn("space", g)

    def test_oklab_and_over_sky(self):
        v = self.out["regions"]["veg_sun"]
        L, C, h = im.oklch(*(im.srgb_to_linear(c / 255.0) for c in LEAF_SUN))
        self.assertAlmostEqual(v["oklab"]["of_mean"]["L"], L, places=4)
        self.assertAlmostEqual(v["oklab"]["of_mean"]["C"], C, places=4)
        sky_y = im.luminance(*(im.srgb_to_linear(c / 255.0) for c in SKY))
        leaf_y = im.luminance(*(im.srgb_to_linear(c / 255.0) for c in LEAF_SUN))
        self.assertAlmostEqual(v["over_sky"]["value"], leaf_y / sky_y, places=3)

    def test_sun_shade_ev_gap(self):
        ys = im.luminance(*(im.srgb_to_linear(c / 255.0) for c in LEAF_SUN))
        yd = im.luminance(*(im.srgb_to_linear(c / 255.0) for c in LEAF_SHADE))
        self.assertAlmostEqual(self.out["sun_shade_ev_gap"]["veg"]["ev"], math.log2(ys / yd), places=3)

    def test_dog_bands_separate_fine_and_coarse(self):
        w = h = 48
        checker = [((x + y) % 2) * 1.0 for y in range(h) for x in range(w)]
        ramp = [x / float(w) for y in range(h) for x in range(w)]
        bc = metrics.im.dog_bands(checker, (w, h), (1, 2, 4))
        br = metrics.im.dog_bands(ramp, (w, h), (1, 2, 4))
        e = lambda band: sum(v * v for v in band) / len(band)
        self.assertGreater(e(bc[0]), 10 * e(bc[2]))
        self.assertGreater(e(bc[0]), 100 * e(br[0]))

    def test_crown_gaps(self):
        img = Image.new("RGB", (60, 40), SKY)
        d = ImageDraw.Draw(img)
        d.rectangle([10, 10, 49, 39], fill=LEAF_SUN)
        for x in range(14, 46, 6):
            d.rectangle([x, 14, x + 1, 15], fill=SKY)  # holes, not touching the top: auto sky misses them
        out = metrics.analyse_frame(im.frame_from_image(img))
        c = out["regions"]["veg"]["crown"]
        self.assertGreater(c["non_leaf_fraction"], 0.0)
        self.assertEqual(c["sky_gap_fraction"], 0.0)

    def test_compare_identical_and_different(self):
        d = tempfile.mkdtemp()
        try:
            a, b = os.path.join(d, "a.png"), os.path.join(d, "b.png")
            scene().save(a)
            img = scene()
            ImageDraw.Draw(img).rectangle([0, 0, 40, 20], fill=(200, 60, 60))
            img.save(b)
            same = metrics.compare(a, a)
            self.assertAlmostEqual(same["ssim"]["value"], 1.0, places=4)
            self.assertEqual(same["delta_e2000"]["mean"], 0.0)
            diff = metrics.compare(a, b)
            self.assertLess(diff["ssim"]["value"], 0.95)
            self.assertGreater(diff["delta_e2000"]["p95"], 10)
            self.assertIn("space", diff["delta_e2000"])
        finally:
            shutil.rmtree(d)

    def test_bands_and_against(self):
        rows = []
        for k, g in enumerate((130, 140, 150, 160)):
            img = scene()
            ImageDraw.Draw(img).rectangle([0, 32, 47, 47], fill=(96, g, 52))
            rows.append({"hour": 12.0 + 0.1 * k, "metrics": metrics.analyse_frame(im.frame_from_image(img))})
        bands = metrics.bands_from(rows)
        self.assertIn("11-13", bands["veg_sun"])
        bg = bands["veg_sun"]["11-13"]["ratios.b_g"]
        self.assertEqual(bg["n"], 4)
        self.assertLessEqual(bg["q25"], bg["median"])
        self.assertEqual(bg["space"], im.SRGB)
        res = metrics.against_bands(rows[0]["metrics"]["regions"]["veg_sun"], bands["veg_sun"], 12.0)
        self.assertIn("ratios.b_g", res["metrics"])
        self.assertIn("log2_luminance", res["emd"])


# ---------------------------------------------------------------------------


class GuardAndLockTests(TempDirs):
    def test_worktree_guard(self):
        with self.assertRaises(common.Refused):
            common.check_outside_worktrees(os.path.join(common.REPO, "native", "not-made-yet"))
        common.check_outside_worktrees(os.path.join(self.tmp, "fine", "deeper"))
        wt = os.path.join(self.tmp, "otherwt")
        os.makedirs(wt)
        with open(os.path.join(wt, ".git"), "w") as f:
            f.write("gitdir: /elsewhere\n")
        with self.assertRaises(common.Refused):
            common.check_outside_worktrees(os.path.join(wt, "a", "b"))
        link = os.path.join(self.tmp, "link-into-repo")
        os.symlink(common.REPO, link)
        with self.assertRaises(common.Refused):
            common.check_outside_worktrees(os.path.join(link, "x"))
        os.environ["EO_CRITIC_DIR"] = os.path.join(common.REPO, "native", "bench-out-critic")
        with self.assertRaises(common.Refused):
            common.critic_dir(create=False)

    def test_lock_is_exclusive_and_released(self):
        a = gpu_lock.GpuLock("a")
        a.acquire()
        self.assertTrue(os.path.isdir(gpu_lock.lock_path()))
        b = gpu_lock.GpuLock("b")
        with self.assertRaises(gpu_lock.Busy):
            b.acquire(wait_s=0)
        self.assertEqual(b.holder()["owner"], "a")
        b.release()  # not held: nothing happens
        self.assertTrue(os.path.isdir(gpu_lock.lock_path()))
        a.release()
        self.assertFalse(os.path.exists(gpu_lock.lock_path()))
        b.acquire(wait_s=0)
        b.release()

    def test_stale_lock_is_broken(self):
        p = gpu_lock.lock_path()
        os.makedirs(p)
        import socket
        common.save_json(os.path.join(p, "owner.json"), {"owner": "dead", "pid": 999999, "host": socket.gethostname()})
        lk = gpu_lock.GpuLock("me")
        self.assertIn("gone", lk.stale_reason())
        lk.acquire(wait_s=0)
        self.assertEqual(lk.holder()["owner"], "me")
        lk.release()

    def test_another_hosts_lock_is_never_broken(self):
        p = gpu_lock.lock_path()
        os.makedirs(p)
        common.save_json(os.path.join(p, "owner.json"), {"owner": "far", "pid": 999999, "host": "some-other-host"})
        self.assertIsNone(gpu_lock.GpuLock("me").stale_reason())

    def test_overlap_watch(self):
        me = os.getpid()
        procs = [(4242, me, "eo-app --shots mine")]  # our own child
        w = gpu_lock.OverlapWatch(root=me, lister=lambda: procs, parent=lambda pid: None)
        w.sample()
        self.assertTrue(w.report()["valid"])
        procs.append((5151, 1, "eo-app --bench theirs"))
        w.sample()
        r = w.report()
        self.assertFalse(r["valid"])
        self.assertEqual([o["pid"] for o in r["overlapping_eo_app"]], [5151])

    def test_eo_app_names(self):
        import re
        for name in ("eo-app", "eo-app-fix", "eo-app-base-8ab8"):
            self.assertTrue(re.fullmatch(gpu_lock.EO_APP_NAME, name), name)
        for name in ("eo_app-d0240572a275", "xeo-app", "eo-apps", "run-eo.sh"):
            self.assertFalse(re.fullmatch(gpu_lock.EO_APP_NAME, name), name)

    def test_overlap_watch_ignores_the_queue(self):
        # ours waits in the shared runner while another session's eo-app runs: no overlap
        me = os.getpid()
        procs = [(5151, 1, "eo-app theirs")]
        w = gpu_lock.OverlapWatch(root=me, lister=lambda: procs, parent=lambda pid: None)
        w.sample()
        procs[:] = [(4242, me, "eo-app mine")]
        w.sample()
        r = w.report()
        self.assertTrue(r["valid"])
        self.assertEqual((r["queued_samples"], r["own_samples"]), (1, 1))
        procs.append((6161, 1, "eo-app late"))
        w.sample()
        self.assertEqual([o["pid"] for o in w.report()["overlapping_eo_app"]], [6161])

    def test_overlap_watch_follows_grandchildren(self):
        me = os.getpid()
        tree = {7001: 7000, 7000: me}
        w = gpu_lock.OverlapWatch(root=me, lister=lambda: [(7001, 7000, "eo-app")], parent=lambda pid: tree.get(pid))
        w.sample()
        self.assertTrue(w.report()["valid"])

    def test_wait_quiet(self):
        t = gpu_lock.wait_quiet(0.0, 5.0, lister=lambda: [], every_s=0.01)
        self.assertLess(t, 1.0)
        # 0 means no wait, even with another eo-app running
        self.assertEqual(gpu_lock.wait_quiet(0.0, 0.05, lister=lambda: [(1, 1, "eo-app other")], parent=lambda p: None, every_s=0.01), 0.0)
        self.assertLess(gpu_lock.wait_quiet(0.05, 5.0, lister=lambda: [], every_s=0.01), 1.0)
        with self.assertRaises(gpu_lock.Busy):
            gpu_lock.wait_quiet(1.0, 0.05, lister=lambda: [(1, 1, "eo-app other")], parent=lambda p: None, every_s=0.01)


# ---------------------------------------------------------------------------


class CaptureTests(TempDirs):
    def test_play_look_refusal(self):
        good = {"switches": {"play_look": True}, "taa": {"converged": True}, "settle": {"settled": True}, "notes": []}
        self.assertEqual(capture_round.check_manifest(good, "native", []), [])
        bad = dict(good, switches={})
        self.assertIn("manifest lacks play_look: true", capture_round.check_manifest(bad, "native", []))
        ex = dict(good, switches={}, command_line=["eo-app"] + capture_round.PLAY_LOOK_EXPLICIT)
        self.assertEqual(capture_round.check_manifest(ex, "explicit", []), [])
        ex2 = dict(ex, command_line=["eo-app", "--quality", "high"])
        self.assertTrue(capture_round.check_manifest(ex2, "explicit", []))
        noted = dict(good, notes=["streaming did not settle within 600 s: x"])
        self.assertTrue(capture_round.check_manifest(noted, "native", []))

    def test_shop_lights_alone_do_not_refuse_a_play_look_still(self):
        ok = ("kit maps ready true, models done true, uploads pending 0, kit settled true, street settled true, structures settled true, "
              "far settled true, far trees state 0 (0 done), cc0 settled true, shop lights pending true, x")
        self.assertTrue(capture_round.settled_but_shop_lights(ok))
        self.assertFalse(capture_round.settled_but_shop_lights(ok.replace("street settled true", "street settled false")))
        self.assertFalse(capture_round.settled_but_shop_lights(ok.replace("uploads pending 0", "uploads pending 3")))
        self.assertFalse(capture_round.settled_but_shop_lights(ok.replace("shop lights pending true", "shop lights pending false")))
        m = {"switches": {"play_look": True}, "taa": {"converged": True}, "settle": {"settled": False, "unsettled": ok},
             "notes": [f"streaming did not settle within 150 s: {ok}"]}
        self.assertEqual(capture_round.check_manifest(m, "native", []), [])
        m["settle"]["unsettled"] = ok.replace("far settled true", "far settled false")
        self.assertTrue(capture_round.check_manifest(m, "native", []))
        self.assertEqual(capture_round.play_flags("native"), ["--play-look", "--settle-timeout", str(capture_round.PLAY_LOOK_SETTLE_S)])
        self.assertEqual(capture_round.play_flags("native", settle=False), ["--play-look"])

    def test_gpu_gate_prefix(self):
        os.environ.pop("EO_GPU_GATE", None)
        self.assertEqual(capture_round.gated(["eo-app", "--x"]), ["eo-app", "--x"])
        # the shared runner in the critic folder is used when present and executable
        runner = os.path.join(os.environ["EO_CRITIC_DIR"], "tools", "run-eo.sh")
        os.makedirs(os.path.dirname(runner))
        with open(runner, "w") as f:
            f.write("#!/bin/sh\nexec \"$@\"\n")
        self.assertEqual(capture_round.gated(["eo-app"]), ["eo-app"])  # not executable yet
        os.chmod(runner, 0o755)
        self.assertEqual(capture_round.gated(["eo-app"]), [os.path.join(common.critic_dir(create=False), "tools", "run-eo.sh"), "eo-app"])
        os.environ["EO_GPU_GATE"] = "/some/gate.sh --slot"
        try:
            self.assertEqual(capture_round.gated(["eo-app"]), ["/some/gate.sh", "--slot", "eo-app"])
        finally:
            os.environ.pop("EO_GPU_GATE")

    def test_play_look_workarounds(self):
        yes = lambda b, f: True
        self.assertEqual(capture_round.workarounds("eo-app", "native", yes), capture_round.PLAY_LOOK_WORKAROUNDS)
        self.assertEqual(capture_round.workarounds("eo-app", "explicit", yes), [])
        self.assertEqual(capture_round.workarounds("eo-app", "native", lambda b, f: False), [])

    def test_run_limit_starts_with_eo_app(self):
        import time as _t

        class W:
            own_started = None
        # queued (no eo-app of ours yet) longer than the queue limit: stopped as a queue timeout
        w = W()
        code, queued, ran = capture_round.run_gated(["sleep", "30"], self.tmp, subprocess.DEVNULL, w, run_limit_s=100, queue_limit_s=0.3, poll_s=0.05)
        self.assertEqual(code, "queue timeout")
        self.assertEqual(ran, 0.0)
        # a long queue wait is not counted against the run: it finishes normally
        w = W()
        code, queued, ran = capture_round.run_gated(["sleep", "0.4"], self.tmp, subprocess.DEVNULL, w, run_limit_s=0.2, queue_limit_s=10, poll_s=0.05)
        self.assertEqual(code, 0)
        # eo-app running past the run limit: stopped, the whole process group with it
        w = W()
        w.own_started = _t.time()
        t0 = _t.time()
        code, queued, ran = capture_round.run_gated(["sh", "-c", "sleep 30 & sleep 30"], self.tmp, subprocess.DEVNULL, w, run_limit_s=0.2, queue_limit_s=10, poll_s=0.05)
        self.assertEqual(code, "timeout")
        self.assertLess(_t.time() - t0, 10)

    def test_checkout_dir(self):
        # a prebuilt binary outside any checkout runs in the checkout named by --checkout
        co = os.path.join(self.tmp, "wt")
        os.makedirs(os.path.join(co, "native", "eo-data"))
        os.makedirs(os.path.join(co, "public", "data", "sf"))
        open(os.path.join(co, "public", "data", "sf", "sf-city.json.gz"), "w").close()
        loose = os.path.join(self.tmp, "bin", "eo-app")
        with self.assertRaises(common.Refused):
            capture_round.checkout_dir(loose)
        self.assertEqual(capture_round.checkout_dir(loose, os.path.join(co, "native")), os.path.join(co, "native"))
        self.assertEqual(capture_round.checkout_dir(os.path.join(co, "native", "target", "release", "eo-app")), os.path.join(co, "native"))
        was = {"commit": "abc", "changed_tracked_files": 0}
        self.assertIsNone(capture_round.checkout_moved(was, dict(was)))
        self.assertIn("changed during the side", capture_round.checkout_moved(was, {"commit": "def", "changed_tracked_files": 0}))
        self.assertIn("changed during the side", capture_round.checkout_moved(was, {"commit": "abc", "changed_tracked_files": 2}))

    def test_binary_detection(self):
        # a stand-in for eo-app's parser: refuses switches it does not know before loading anything
        new = os.path.join(self.tmp, "new-eo-app")
        old = os.path.join(self.tmp, "old-eo-app")
        for p, known in ((new, "--play-look --shots --out"), (old, "--shots --out")):
            with open(p, "w") as f:
                f.write("#!/bin/sh\nfor a in \"$@\"; do case \"$a\" in --*) case \" %s \" in *\" $a \"*) ;; *) echo \"Error: unknown argument $a\"; exit 1;; esac;; esac; done\nexit 1\n" % known)
            os.chmod(p, 0o755)
        self.assertTrue(capture_round.accepts(new, "--play-look"))
        self.assertFalse(capture_round.accepts(old, "--play-look"))
        self.assertEqual(capture_round.play_mode(new, "auto"), "native")
        self.assertEqual(capture_round.play_mode(old, "auto"), "explicit")
        with self.assertRaises(common.Refused):
            capture_round.play_mode(old, "native")

    def test_switch_digest_keeps_order(self):
        self.assertNotEqual(capture_round.switch_digest(["--a", "--no-a"]), capture_round.switch_digest(["--no-a", "--a"]))

    def test_cards_file(self):
        cards = common.load_json(os.path.join(TOOLS, "cards", "veg-cards.shots.json"))
        names = [c["name"] for c in cards]
        self.assertEqual(len(names), len(set(names)))
        for want in ("veg-plane-fidi", "veg-fig-unionsq", "veg-box-soma", "veg-nzx-sunset", "veg-watergum-excelsior", "veg-palms-dolores",
                     "veg-cypress-presidio", "veg-pine-presidio", "veg-bluegum-sutro", "veg-kerb-weeds", "veg-front-gardens", "veg-ivy-walls", "veg-park-lawn"):
            self.assertIn(want, names)
        known = {"name", "eye", "yaw", "pitch", "fov", "time_of_day", "day_of_year", "weather", "what"}
        for c in cards:
            self.assertEqual(set(k for k in c if not k.startswith("_")) - known, set(), c["name"])
            self.assertEqual(len(c["eye"]), 3)
            p = c["_place"]
            self.assertAlmostEqual(c["eye"][1], p["probe"]["drawn_ground_y"] + 1.6, places=1)
            text = json.dumps(c).lower()
            for bad in ("http", "commons", "inaturalist", "gbif", "/users/", "\\"):
                self.assertNotIn(bad, text, c["name"])


# ---------------------------------------------------------------------------


def make_round(tmp, cards=("veg-a", "veg-b"), sentinel=True, extra=()):
    """A round with synthetic captures and an approved photo per card."""
    rid = "test-round"
    rd = common.round_dir(rid)
    ref = common.photoref_dir()
    os.makedirs(os.path.join(ref, "files"), exist_ok=True)
    man = {"id": rid, "cards": {}, "sides": {s: {"size": [96, 54], "play_look": "explicit", "provisional": True, "binary_sha256": "0" * 64,
                                                  "checkout": {"commit": "abc", "branch": "b", "changed_tracked_files": 0}, "switches": []}
                                              for s in ("before", "after", "sentinel") + tuple(extra)}, "captures": {}}
    lib = {"version": 1, "photos": [], "batches": {}}
    for k, card in enumerate(cards):
        man["cards"][card] = {"name": card, "_brief": "Eye-level view along a street with trees, midday.", "_subject": "trees", "_where": "Somewhere", "time_of_day": 12.5}
        for side, tint in (("before", 0), ("after", 20), ("sentinel", 60)) + tuple((x, 30 + 5 * i) for i, x in enumerate(extra)):
            if side == "sentinel" and not sentinel:
                continue
            d = os.path.join(rd, "captures", side)
            os.makedirs(d, exist_ok=True)
            img = scene(96, 54)
            ImageDraw.Draw(img).rectangle([0, 30, 40, 50], fill=(90 + tint, 130, 50))
            p = os.path.join(d, card + ".png")
            img.save(p)
            man["captures"].setdefault(card, {})[side] = {"png": os.path.relpath(p, rd), "sha256": common.sha256_file(p), "valid": True, "problems": [], "seconds": 1.0}
        ph = scene(120, 90).resize((240, 180))
        exif = Image.Exif()
        exif[0x010F] = "SomeCamera"
        pp = os.path.join(ref, "files", f"c-{k:012d}.jpg")
        ph.save(pp, "JPEG", quality=95, exif=exif.tobytes(), comment=b"made by someone")
        lib["photos"].append({"id": f"c-{k:012d}", "card": card, "approved": True, "file": os.path.relpath(pp, ref), "sha256": common.sha256_file(pp),
                              "title": "File:x.jpg", "artist": "A. Person", "licence": "CC BY 4.0", "page_url": "https://example.org/x", "kind": "scene", "status": "downloaded"})
    common.save_json(os.path.join(rd, "round.json"), man)
    common.save_json(os.path.join(ref, "manifest.json"), lib)
    return rid, rd


def fill_forms(rd, scorer):
    """Fill every packet's form with scorer(role, critic_persona) -> int."""
    key = common.load_json(os.path.join(rd, "blind-key.json"))
    for cid, c in key["critics"].items():
        fp = os.path.join(c["folder"], "form.json")
        form = common.load_json(fp)
        roles = {s["set"]: s["labels"] for s in c["sets"]}
        for s in form["sets"]:
            labs = roles[s["set"]]
            photo = next(l for l, r in labs.items() if r["role"] == "photo")
            s["photo_pick"] = photo
            s["photo_confidence"] = 0.9
            for lab, r in labs.items():
                v = scorer(r["role"], c["persona_id"])
                for k, _ in blind_pack.ITEMS:
                    s["scores"][lab][k] = None if k in blind_pack.NULLABLE else v
                if v >= 4:
                    s["earned"][lab] = {k: "visible bark texture" for k, _ in blind_pack.ITEMS}
                if r["role"] != "photo":
                    s["defects"].append({"image": lab, "region": "r2c1", "tag": "leaf_colour_sun", "evidence": "lime-green leaves in sun"})
        common.save_json(fp, form)
    return key


class BlindTests(TempDirs):
    def test_pack_hides_labels(self):
        rid, rd = make_round(self.tmp)
        self.assertEqual(blind_pack.main(["pack", "--round", rid, "--critics", "3"]), 0)
        key = common.load_json(os.path.join(rd, "blind-key.json"))
        self.assertEqual(len(key["critics"]), 3)
        seen_orders = set()
        for cid, c in key["critics"].items():
            folder = c["folder"]
            self.assertNotIn(rid, folder)
            self.assertFalse(folder.startswith(rd))
            self.assertEqual(blind_pack.audit(folder), [])
            self.assertEqual(sorted(os.listdir(folder)), ["brief.md", "form.json", "images"])
            form = common.load_json(os.path.join(folder, "form.json"))
            self.assertEqual(len(form["sets"]), 3)  # two cards and one sentinel set
            with open(os.path.join(folder, "brief.md")) as f:
                blob = json.dumps(form) + f.read()
            for word in ("veg-a", "veg-b", "before", "after", "sentinel", "photo_id", "c-000000000000", rid):
                self.assertNotIn(word, blob)
            for n in os.listdir(os.path.join(folder, "images")):
                with Image.open(os.path.join(folder, "images", n)) as j:
                    self.assertEqual(len(j.getexif()), 0)
                    self.assertNotIn("comment", j.info)
                    self.assertNotIn("icc_profile", j.info)
                    self.assertIn(max(j.size), (blind_pack.LONG_EDGE, blind_pack.CROP))
            for s in c["sets"]:
                roles = sorted(r["role"] for r in s["labels"].values())
                self.assertIn(roles, (["after", "before", "photo"], ["after", "photo", "sentinel"]))
                seen_orders.add(tuple(s["labels"][l]["role"] for l in "XYZ"))
            # every image of a set has the capture's aspect and one size
            sizes = {tuple(r["size"]) for s in c["sets"] for r in s["labels"].values()}
            self.assertEqual(len(sizes), 1)
        self.assertGreater(len(seen_orders), 1)  # labels are shuffled

    def test_photo_choice_prefers_a_near_landscape_scene(self):
        ps = [{"id": "a", "kind": "leaf", "file_size": [3000, 2000]}, {"id": "b", "kind": "scene", "file_size": [2000, 3000], "distance_m": 10},
              {"id": "c", "kind": "scene", "file_size": [3000, 2000], "distance_m": 250}, {"id": "d", "kind": "scene", "file_size": [3000, 2000], "distance_m": 40},
              {"id": "e", "kind": "species", "file_size": [3000, 2000]}]
        self.assertEqual([p["id"] for p in sorted(ps, key=blind_pack.photo_rank)], ["d", "c", "b", "e", "a"])

    def test_audit_catches_leaks(self):
        d = os.path.join(self.tmp, "packet")
        os.makedirs(os.path.join(d, "images"))
        with open(os.path.join(d, "brief.md"), "w") as f:
            f.write("Compare the before and after renders.")
        exif = Image.Exif()
        exif[0x010F] = "Cam"
        scene().save(os.path.join(d, "images", "a" * 32 + ".jpg"), "JPEG", exif=exif.tobytes())
        scene().save(os.path.join(d, "images", "photo-1.jpg"), "JPEG")
        with open(os.path.join(d, "metrics.json"), "w") as f:
            f.write("{}")
        probs = " | ".join(blind_pack.audit(d))
        for want in ("'before'", "'render'", "metadata", "not a UUID", "unexpected file metrics.json"):
            self.assertIn(want, probs)

    def test_lock_validate_and_reveal(self):
        rid, rd = make_round(self.tmp)
        blind_pack.main(["pack", "--round", rid, "--critics", "3"])
        # an unfilled form is not locked
        self.assertEqual(blind_pack.main(["lock", "--round", rid]), 1)
        self.assertEqual(common.load_json(os.path.join(rd, "locks.json"))["forms"], {})
        scores = {"photo": 5, "after": 3, "before": 2, "sentinel": 1}
        key = fill_forms(rd, lambda role, persona: scores[role] if persona != "photographer" else {"photo": 5, "after": 2, "before": 2, "sentinel": 4}[role])
        self.assertEqual(blind_pack.main(["lock", "--round", rid]), 0)
        locked = common.load_json(os.path.join(rd, "locks.json"))["forms"]
        self.assertEqual(len(locked), 3)
        self.assertFalse(any("after_an_aggregate" in e for e in locked.values()))
        # locking again changes nothing: a locked form is never relocked
        self.assertEqual(blind_pack.main(["lock", "--round", rid]), 0)
        self.assertEqual(common.load_json(os.path.join(rd, "locks.json"))["forms"], locked)
        out = aggregate.aggregate(rd)
        self.assertEqual(out["forms_locked"], 3)
        self.assertEqual(out["sentinel"]["dropped"], [cid for cid, c in key["critics"].items() if c["persona_id"] == "photographer"])
        k = out["kept"]
        self.assertAlmostEqual(k["rubric"]["photo"]["_overall"]["mean"], 5.0)
        self.assertAlmostEqual(k["rubric"]["after"]["crown_form"]["mean"], 3.0)
        self.assertEqual(k["photo_detection"]["rate"], 1.0)
        self.assertEqual(k["preference"]["after_better"], 4)
        self.assertEqual(k["preference"]["before_better"], 0)
        self.assertAlmostEqual(k["agreement"]["all_items"], 1.0)
        self.assertGreater(k["defects"]["by_tag"]["leaf_colour_sun"]["total"], 0)
        # a form changed after the lock is refused
        cid = next(iter(key["critics"]))
        fp = os.path.join(key["critics"][cid]["folder"], "form.json")
        form = common.load_json(fp)
        form["sets"][0]["photo_confidence"] = 0.5
        common.save_json(fp, form)
        with self.assertRaises(common.Refused):
            aggregate.aggregate(rd)

    def test_a_high_score_needs_a_named_feature(self):
        rid, rd = make_round(self.tmp, sentinel=False)
        blind_pack.main(["pack", "--round", rid, "--critics", "1"])
        key = fill_forms(rd, lambda role, persona: 4)
        c = next(iter(key["critics"].values()))
        form = common.load_json(os.path.join(c["folder"], "form.json"))
        self.assertEqual(blind_pack.validate_form(form, c), [])
        form["sets"][0]["earned"] = {}
        self.assertTrue(any("names no feature" in p for p in blind_pack.validate_form(form, c)))
        form["sets"][0]["scores"]["X"]["crown_form"] = 7
        self.assertTrue(any("not an integer 0-5" in p for p in blind_pack.validate_form(form, c)))

    def test_a_late_form_is_added_and_marked(self):
        rid, rd = make_round(self.tmp)
        blind_pack.main(["pack", "--round", rid, "--critics", "2"])
        key = fill_forms(rd, lambda role, persona: {"photo": 5, "after": 3, "before": 2, "sentinel": 1}[role])
        late = sorted(key["critics"])[0]
        fp = os.path.join(key["critics"][late]["folder"], "form.json")
        good = common.load_json(fp)
        broken = json.loads(json.dumps(good))
        broken["sets"][0]["photo_pick"] = None
        common.save_json(fp, broken)
        self.assertEqual(blind_pack.main(["lock", "--round", rid]), 1)
        first = common.load_json(os.path.join(rd, "locks.json"))["forms"]
        self.assertEqual(list(first), [c for c in sorted(key["critics"]) if c != late])
        common.save_json(os.path.join(rd, "aggregate.json"), aggregate.aggregate(rd))
        common.save_json(fp, good)
        self.assertEqual(blind_pack.main(["lock", "--round", rid, "--note", "checked against a snapshot"]), 0)
        now = common.load_json(os.path.join(rd, "locks.json"))["forms"]
        self.assertEqual({k: v for k, v in now.items() if k != late}, first)
        self.assertEqual(now[late]["after_an_aggregate"], "checked against a snapshot")

    def test_report(self):
        rid, rd = make_round(self.tmp)
        blind_pack.main(["pack", "--round", rid, "--critics", "2"])
        fill_forms(rd, lambda role, persona: {"photo": 5, "after": 3, "before": 2, "sentinel": 1}[role])
        blind_pack.main(["lock", "--round", rid])
        common.save_json(os.path.join(rd, "aggregate.json"), aggregate.aggregate(rd))
        md, html_p = report.build(rd, ["the bench (not asked)"], 4)
        with open(md) as f:
            text = f.read()
        self.assertEqual(text.count(report.VERDICT), 2)
        self.assertIn("A. Person, CC BY 4.0", text)
        self.assertIn("leaf_colour_sun", text)
        self.assertIn("the bench (not asked)", text)
        with open(html_p) as f:
            self.assertIn(report.VERDICT, f.read())


    def test_report_extra_side(self):
        # a third game side (after2) is measured and shown, never packed
        rid, rd = make_round(self.tmp, extra=("after2",))
        metrics.main(["round", rid])
        blind_pack.main(["pack", "--round", rid, "--critics", "2"])
        key = common.load_json(os.path.join(rd, "blind-key.json"))
        self.assertNotIn("after2", json.dumps(key))
        fill_forms(rd, lambda role, persona: {"photo": 5, "after": 3, "before": 2, "sentinel": 1}[role])
        blind_pack.main(["lock", "--round", rid])
        common.save_json(os.path.join(rd, "aggregate.json"), aggregate.aggregate(rd))
        md, _ = report.build(rd, [], 4)
        with open(md) as f:
            text = f.read()
        self.assertIn("| before | after | after2 |", text)
        self.assertIn("![after2]", text)


class EarnedTests(unittest.TestCase):
    def test_flat_and_nested_reasons(self):
        e = {"X": {"crown_form": "dense lobes"}, "Y.stability": "no shimmer", "Y.crown_form": "", "Z": "not a dict"}
        self.assertEqual(blind_pack.earned_for(e, "X"), {"crown_form": "dense lobes"})
        self.assertEqual(blind_pack.earned_for(e, "Y"), {"stability": "no shimmer", "crown_form": ""})
        self.assertEqual(blind_pack.earned_for(e, "Z"), {})
        self.assertEqual(blind_pack.earned_for(None, "X"), {})


class AgreementTests(unittest.TestCase):
    # Krippendorff (2011), "Computing Krippendorff's Alpha-Reliability": 4 observers, 12 units, missing data
    DATA = [
        [1, None, 1, 1], [2, 2, 3, 2], [3, 3, 3, 3], [3, 3, 3, 3], [2, 2, 2, 2], [1, 2, 3, 4],
        [4, 4, 4, 4], [1, 1, 2, 1], [2, 2, 2, 2], [None, 5, 5, 5], [None, None, 1, 1], [None, 3, None, None],
    ]

    def units(self):
        return [[v for v in u if v is not None] for u in self.DATA]

    def test_published_values(self):
        self.assertAlmostEqual(aggregate.krippendorff_alpha(self.units(), "nominal"), 0.743, places=3)
        self.assertAlmostEqual(aggregate.krippendorff_alpha(self.units(), "interval"), 0.849, places=3)

    def test_perfect_and_degenerate(self):
        self.assertEqual(aggregate.krippendorff_alpha([[3, 3], [4, 4], [1, 1]]), 1.0)
        self.assertIsNone(aggregate.krippendorff_alpha([[3, 3], [3, 3]]))
        self.assertIsNone(aggregate.krippendorff_alpha([[3]]))

    def test_sign_test(self):
        self.assertAlmostEqual(aggregate.sign_test(5, 0), 0.0625)
        self.assertEqual(aggregate.sign_test(3, 3), 1.0)
        self.assertIsNone(aggregate.sign_test(0, 0))

    def test_gate_weighted_overall(self):
        s = {k: 4 for k, _ in blind_pack.ITEMS}
        self.assertAlmostEqual(aggregate.overall(s)["gate_100"], 80.0)
        s.update(water_weather=None, character_grounding=None, npc_traffic=None)
        self.assertAlmostEqual(aggregate.overall(s)["gate_100"], 80.0)


# ---------------------------------------------------------------------------


class LibraryTests(unittest.TestCase):
    def test_licences(self):
        ok = lambda *a: pl.licence_verdict(*a)[0]
        for s in ("CC BY 4.0", "CC BY 2.0", "CC BY 3.0 us", "cc-by-2.5", "CC0", "Public domain", "PD-USGov"):
            self.assertTrue(ok(s), s)
        for s in ("CC BY-SA 4.0", "CC BY-SA 3.0", "CC BY-NC 2.0", "CC BY-ND 4.0", "CC BY-NC-SA 4.0", "CC BY 1.0", "GFDL", "", "Attribution", "All rights reserved", "CC BY"):
            self.assertFalse(ok(s), s)
        self.assertTrue(ok(None, "http://creativecommons.org/licenses/by/4.0/"))
        self.assertTrue(ok(None, "http://creativecommons.org/publicdomain/zero/1.0/"))
        self.assertFalse(ok(None, "http://creativecommons.org/licenses/by-nc/4.0/"))
        self.assertEqual(pl.licence_verdict("CC BY 3.0 de")[1], "CC BY 3.0 (de)")

    def test_rendition_url(self):
        import photoref_fetch
        u = "https://upload.wikimedia.org/wikipedia/commons/1/1e/Name_%27A%27.jpg?utm_source=commons.wikimedia.org&utm_content=original"
        self.assertEqual(photoref_fetch.rendition_url(u, 3840), "https://upload.wikimedia.org/wikipedia/commons/thumb/1/1e/Name_%27A%27.jpg/3840px-Name_%27A%27.jpg")

    def test_game_time(self):
        summer = pl.to_game_time(dt.datetime(2019, 6, 2, 13, 5))  # PDT is UTC-7: the game's clock
        self.assertAlmostEqual(summer["hour"], 13.0833, places=3)
        winter = pl.to_game_time(dt.datetime(2019, 1, 15, 12, 0))  # PST is UTC-8: an hour later on the game's clock
        self.assertAlmostEqual(winter["hour"], 13.0)
        self.assertEqual(winter["day_of_year"], 15)
        abroad = pl.to_game_time(dt.datetime(2019, 6, 2, 13, 0), offset_h=2.0)
        self.assertAlmostEqual(abroad["hour"], 4.0)
        utc = pl.to_game_time(utc=dt.datetime(2019, 6, 2, 20, 30))
        self.assertAlmostEqual(utc["hour"], 13.5)
        self.assertEqual(pl.us_pacific_offset(dt.datetime(2006, 4, 1, 12)), -8.0)  # before 2007 DST began in April
        self.assertEqual(pl.us_pacific_offset(dt.datetime(2006, 4, 3, 12)), -7.0)
        self.assertEqual(pl.us_pacific_offset(dt.datetime(2021, 3, 14, 3)), -7.0)
        self.assertEqual(pl.us_pacific_offset(dt.datetime(2021, 11, 7, 3)), -8.0)
        self.assertEqual(pl.parse_exif_datetime("<time>2019:06:02 13:05:11</time>"), dt.datetime(2019, 6, 2, 13, 5, 11))
        self.assertEqual(pl.parse_offset("-07:00"), -7.0)


class PoseTests(unittest.TestCase):
    def test_vfov_from_35mm(self):
        self.assertAlmostEqual(pose_from_photo.vfov_from_35mm(50, 3000, 2000), 2 * math.degrees(math.atan(12 / 50.0)), places=2)
        # a 3:2 frame cut to 16:9 keeps its width: the height (and the vertical field) shrinks
        self.assertAlmostEqual(pose_from_photo.vfov_from_35mm(24, 3000, 2000, 16 / 9.0), 2 * math.degrees(math.atan(24 * 1.5 / (16 / 9.0) / 48.0)), places=2)
        # a 4:3 frame: the diagonal is 43.27 mm at the 35 mm-equivalent focal length
        self.assertAlmostEqual(pose_from_photo.vfov_from_35mm(50, 4000, 3000), 2 * math.degrees(math.atan(43.2666 * 0.6 / 100.0)), places=2)

    def test_pose_from_exif(self):
        ex = {"width": 4032, "height": 3024, "focal_35mm": 26, "DateTimeOriginal": "2021:05:30 12:00:00", "lat": 37.79, "lon": -122.4,
              "GPSImgDirection": 100.0, "GPSImgDirectionRef": "M"}
        p = pose_from_photo.pose(ex, {"_place": {"pitch": 2.0, "heading": 0.0}})
        self.assertAlmostEqual(p["_place"]["heading"], 100.0 + pose_from_photo.SF_DECLINATION_DEG, places=2)
        self.assertAlmostEqual(p["time_of_day"], 12.0)
        self.assertEqual(p["day_of_year"], 150)
        self.assertTrue(40 < p["_place"]["fov"] < 50)
        q = pose_from_photo.pose({"width": 10, "height": 10}, {"_place": {"lat": 1, "lon": 2, "heading": 33, "fov": 50}})
        self.assertEqual(q["_place"]["heading"], 33)
        self.assertTrue(any("card's heading" in n for n in q["_notes"]))

    def test_camera_round_trip(self):
        b = pose_fit.basis(37.0, -8.0)
        for px, py in ((0, 0), (100, 40), (159, 89)):
            d = pose_fit.pixel_to_dir(px, py, 160, 90, 50.0, b)
            q = pose_fit.dir_to_pixel(d, 160, 90, 50.0, b)
            self.assertAlmostEqual(q[0], px, places=6)
            self.assertAlmostEqual(q[1], py, places=6)
        f, r, u = pose_fit.basis(90.0, 0.0)  # yaw 90 looks east (+x)
        self.assertAlmostEqual(f[0], 1.0)
        f, r, u = pose_fit.basis(0.0, 0.0)  # yaw 0 looks north (-z)
        self.assertAlmostEqual(f[2], -1.0)

    def test_chamfer_distance(self):
        w = h = 9
        e = [0] * (w * h)
        e[4 * w + 4] = 1
        d = pose_fit.chamfer_dt(e, w, h)
        self.assertEqual(d[4 * w + 4], 0)
        self.assertAlmostEqual(d[4 * w + 7], 3.0)
        self.assertAlmostEqual(d[7 * w + 7], 4.0)  # 3 diagonal steps of 4/3

    def test_rotation_search_recovers_a_known_pose(self):
        rng = random.Random(3)
        ww, wh, wv = 280, 200, 70.0
        wide = Image.new("L", (ww, wh), 0)
        d = ImageDraw.Draw(wide)
        for _ in range(28):
            x0, y0 = rng.randrange(ww), rng.randrange(wh)
            d.line([x0, y0, x0 + rng.randrange(-90, 90), y0 + rng.randrange(-90, 90)], fill=255, width=2)
        we = [1 if v else 0 for v in wide.getdata()]
        true_yaw, true_pitch, true_fov = 4.5, -2.0, 45.0 * 1.05
        tw, th = 160, 90
        wb, tb = pose_fit.basis(0.0, 0.0), pose_fit.basis(true_yaw, true_pitch)
        te = []
        for y in range(th):
            for x in range(tw):
                q = pose_fit.dir_to_pixel(pose_fit.pixel_to_dir(x, y, tw, th, true_fov, tb), ww, wh, wv, wb)
                te.append(1 if q and 0 <= q[0] < ww and 0 <= q[1] < wh and we[int(q[1]) * ww + int(q[0])] else 0)
        target = pose_fit.Target(te, tw, th)
        w = pose_fit.Wide(we, ww, wh, 0.0, 0.0, wv)
        s, yaw, pitch, fov = pose_fit.fit_rotation(target, w, 0.0, 0.0, 45.0)
        self.assertLess(abs(yaw - true_yaw), 0.76)
        self.assertLess(abs(pitch - true_pitch), 0.76)
        self.assertLess(abs(fov / true_fov - 1), 0.03)
        self.assertLess(s, pose_fit.score(target, w, 0.0, 0.0, 45.0))


if __name__ == "__main__":
    unittest.main()
