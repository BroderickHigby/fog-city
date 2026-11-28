import json
from pathlib import Path
import tempfile
import unittest

from publish import publish


class PublishTest(unittest.TestCase):
    def test_an_unexpected_preview_is_protected_and_a_partial_publication_can_resume(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            assets = root / "city"
            assets.mkdir()
            def build(name, version):
                folder = root / name
                (folder / "assets").mkdir(parents=True)
                (folder / "city-assets").symlink_to(assets)
                (folder / "index.html").write_text(f'<script src="./assets/game-{version}.js"></script>')
                (folder / "assets" / f"game-{version}.js").write_text(version)
                return folder

            stage, first, second = build("stage", "new"), build("first", "old"), build("second", "other")
            qa = root / "qa"
            for side, version in (("reference", "old"), ("candidate", "new")):
                (qa / side).mkdir(parents=True)
                (qa / side / "capture.json").write_text(json.dumps({"entry": f"./assets/game-{version}.js"}))
            (qa / "summary.json").write_text(json.dumps({"checks": [{"exit": 0}], "frameReview": []}))
            with self.assertRaisesRegex(ValueError, "Another build"):
                publish(stage, qa, [first, second])
            self.assertFalse((first / "assets/game-new.js").exists())
            (second / "index.html").write_text((first / "index.html").read_text())
            publish(stage, qa, [first])
            publish(stage, qa, [first, second])
            for preview in (first, second):
                self.assertEqual((preview / "index.html").read_bytes(), (stage / "index.html").read_bytes())
                self.assertEqual((preview / "assets/game-new.js").read_text(), "new")

    def test_failed_qa_stops_before_any_files_are_copied(self):
        with tempfile.TemporaryDirectory() as directory:
            qa = Path(directory)
            (qa / "summary.json").write_text(json.dumps({"checks": [{"exit": 1}], "frameReview": []}))
            with self.assertRaisesRegex(ValueError, "outstanding QA"):
                publish(qa / "stage", qa, [qa / "preview"])


if __name__ == "__main__":
    unittest.main()
