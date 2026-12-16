"""Receipt regression tests. The fixture never starts an app."""
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from verify_drive import verify


class DriveReceiptTest(unittest.TestCase):
    revision = "a" * 40

    def check_receipt(self, *, street=None, frames=None, bad_image=False, accepted=False):
        raw = {
            "pass": True, "source": "bundled", "screenshotJPEG": "YWJj",
            "driving": {
                "soundOff": True, "grounded": True, "keys": [["w", True]], "httpResources": 0,
                "metres": 105, "presentation": {
                    "nativeCount": 60, "backgroundCount": 0, "visibility": "visible", **(frames or {}),
                },
            },
            "street": {
                "revision": self.revision, "vehicle": "taxi", "metres": 106, "tiles": 4,
                "ferry": "detail", "missing": [], "pedestrians": 40, "vehicles": 6,
                "nearbyPedestrians": 2, "nearbyVehicles": 1, "httpResources": 0,
                "quality": "cinema", "cinematic": True, **(street or {}),
            },
        }

        def fake_run(command, **kwargs):
            if command[0] == "/usr/bin/sips":
                if bad_image:
                    raise subprocess.CalledProcessError(1, command)
            else:
                kwargs["stdout"].write(json.dumps(raw) + "\n")

        with tempfile.TemporaryDirectory() as tmp, patch("subprocess.run", side_effect=fake_run):
            out = Path(tmp)
            if accepted:
                verify("fixture", out, "demo", self.revision)
            else:
                with self.assertRaises((ValueError, subprocess.CalledProcessError)):
                    verify("fixture", out, "demo", self.revision)
            self.assertEqual(json.loads((out/"smoke.stdout").read_text()), raw)
            receipt = json.loads((out/"smoke.json").read_text())
            self.assertEqual(receipt["mode"], "demo")
            self.assertEqual(receipt["revision"], self.revision)
            self.assertIs(receipt["pass"], accepted)
            if not accepted:
                self.assertTrue(receipt["verificationError"])

    def test_valid_demo(self):
        self.check_receipt(accepted=True)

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
                        verify("fixture", out, mode, self.revision)
                    run.assert_called_once()
                receipt = json.loads((out/"smoke.json").read_text())
                self.assertIs(receipt["pass"], False)
                self.assertEqual(receipt["stage"], "display")
                self.assertEqual(receipt["verificationError"], raw["error"])
                self.assertFalse((out/"driving.jpg").exists())

    def test_reject_after_app_reports_success(self):
        for field, value in (("revision", "b" * 40), ("metres", 99), ("cinematic", False),
                             ("nearbyVehicles", 0), ("nearbyPedestrians", 0)):
            with self.subTest(field=field):
                self.check_receipt(street={field: value})
        self.check_receipt(frames={"visibility": "hidden"})
        self.check_receipt(bad_image=True)


if __name__ == "__main__":
    unittest.main()
