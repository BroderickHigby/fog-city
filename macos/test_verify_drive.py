"""Receipt regression tests. The fixture never starts an app."""
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from verify_drive import verify


class DriveReceiptTest(unittest.TestCase):
    revision = "a" * 40
    version = "1.2.0 (7)"

    def check_receipt(self, *, street=None, frames=None, bad_image=False, accepted=False,
                      mode="demo", drive=None, fields=None, options=None):
        options = options or {}
        raw = {
            "pass": True, "source": "bundled", "screenshotJPEG": "YWJj",
            "appVersion": self.version, "unusedKeys": 1,
            "menu": {"url": "fogcity-game://local/?mp=0&board=0&analytics=off&perf=1&view=ferry"},
            "gun": {"id": "arc", "shots": 1},
            "driving": {
                "soundOff": True, "grounded": True, "keys": [["w", True]], "httpResources": 0,
                "shell": "mac", "macLink": "none",
                "metres": 105, "presentation": {
                    "nativeCount": 60, "backgroundCount": 0, "visibility": "visible", **(frames or {}),
                }, **(drive or {}),
            },
            "street": {
                "revision": self.revision, "vehicle": "taxi", "metres": 106, "tiles": 4,
                "ferry": "detail", "missing": [], "pedestrians": 40, "vehicles": 6,
                "nearbyPedestrians": 2, "nearbyVehicles": 1, "httpResources": 0,
                "quality": "cinema", "cinematic": True, **(street or {}),
            },
        }

        raw.update(fields or {})

        def fake_run(command, **kwargs):
            if command[0] == "/usr/bin/sips":
                if bad_image:
                    raise subprocess.CalledProcessError(1, command)
            else:
                self.assertEqual("--system-frames" in command, mode != "local" or "FOG_CITY_COMPOSITOR_PROBE" in options)
                self.assertEqual("--cinematic" in command, mode == "demo")
                self.assertEqual("--front" in command, "FOG_CITY_FRONT" in options)
                self.assertEqual("--look" in command, "FOG_CITY_LOOK" in options)
                kwargs["stdout"].write(json.dumps(raw) + "\n")

        env = {"FOG_CITY_FRONT": "0", "FOG_CITY_LOOK": "0", "FOG_CITY_COMPOSITOR_PROBE": "0", **options}
        with patch.dict(os.environ, env), tempfile.TemporaryDirectory() as tmp, patch("subprocess.run", side_effect=fake_run):
            out = Path(tmp)
            if accepted:
                verify("fixture", out, mode, self.revision, self.version)
            else:
                with self.assertRaises((ValueError, subprocess.CalledProcessError)):
                    verify("fixture", out, mode, self.revision, self.version)
            self.assertEqual(json.loads((out/"smoke.stdout").read_text()), raw)
            receipt = json.loads((out/"smoke.json").read_text())
            self.assertEqual(receipt["mode"], mode)
            self.assertEqual(receipt["revision"], self.revision)
            self.assertIs(receipt["pass"], accepted)
            if accepted and options.get("FOG_CITY_LOOK"):
                self.assertEqual((out/"look-05.jpg").read_bytes(), b"abc")
                self.assertNotIn("jpeg", receipt["look"]["pictures"][0])
            if not accepted:
                self.assertTrue(receipt["verificationError"])

    def test_valid_demo(self):
        self.check_receipt(accepted=True)

    def test_local_and_release_keep_their_checks(self):
        for mode in ("demo", "local", "release"):
            with self.subTest(mode=mode):
                self.check_receipt(accepted=True, mode=mode)
                for fields in ({"appVersion": "old"}, {"gun": {"id": "arc", "shots": 0}},
                               {"gun": {"id": "wrong", "shots": 1}}, {"menu": {"url": "?mp=0&board=0"}},
                               {"menu": {"url": "?mp=0&board=0&analytics=off&mp=1"}}):
                    self.check_receipt(mode=mode, fields=fields)
                for drive in ({"shell": "browser"}, {"macLink": "block"}, {"keys": [["w", False]]},
                              {"httpResources": 1}, {"grounded": False}):
                    self.check_receipt(mode=mode, drive=drive)

    def test_local_front_look_and_native_controls(self):
        self.check_receipt(mode="local", options={"FOG_CITY_FRONT": "1"}, fields={"unusedKeys": 0})
        self.check_receipt(mode="local", options={"FOG_CITY_FRONT": "1", "FOG_CITY_LOOK": "1"},
                           fields={"look": {"pictures": [{"second": 5, "jpeg": "YWJj"}], "frames": {"frames": 30}}},
                           accepted=True)
        self.check_receipt(mode="local", options={"FOG_CITY_COMPOSITOR_PROBE": "1"}, frames={"backgroundCount": 1})
        self.check_receipt(mode="local", frames={"backgroundCount": 1, "visibility": "hidden"}, accepted=True,
                           street={"quality": "medium", "cinematic": False, "metres": 6}, drive={"metres": 6})

    def test_display_failure_cannot_fall_back_to_hidden_ticks(self):
        raw = {"pass": False, "stage": "display", "error": "No active display"}
        for mode in ("demo", "release"):
            with self.subTest(mode=mode), tempfile.TemporaryDirectory() as tmp:
                def hidden(command, **kwargs):
                    self.assertIn("--system-frames", command)
                    kwargs["stdout"].write(json.dumps(raw) + "\n")

                out = Path(tmp)
                with patch("subprocess.run", side_effect=hidden) as run:
                    with self.assertRaisesRegex(ValueError, raw["error"]):
                        verify("fixture", out, mode, self.revision, self.version)
                    run.assert_called_once()
                receipt = json.loads((out/"smoke.json").read_text())
                self.assertIs(receipt["pass"], False)
                self.assertEqual(receipt["stage"], "display")
                self.assertEqual(receipt["verificationError"], raw["error"])
                self.assertFalse((out/"driving.jpg").exists())

    def test_reject_after_app_reports_success(self):
        for field, value in (("revision", "b" * 40), ("metres", 99), ("cinematic", False),
                             ("vehicle", "foschia-spider"), ("quality", "medium"), ("tiles", 0),
                             ("nearbyVehicles", 0), ("nearbyPedestrians", 0)):
            with self.subTest(field=field):
                self.check_receipt(street={field: value})
        self.check_receipt(frames={"visibility": "hidden"})
        self.check_receipt(bad_image=True)


if __name__ == "__main__":
    unittest.main()
