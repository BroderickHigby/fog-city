import hashlib
import json
from pathlib import Path
import tempfile
import unittest

from publish import accepted_visual_review


class VisualReviewTest(unittest.TestCase):
    def test_decisions_are_complete_and_bound_to_both_frames(self):
        with tempfile.TemporaryDirectory() as folder:
            qa = Path(folder)
            result = {"regions": {"hut": {"hills": {"review": True}, "span": {"review": False}}}}
            hashes = {}
            def record(name, data):
                f = qa / name
                f.parent.mkdir(exist_ok=True)
                f.write_text(json.dumps(data))
                hashes[name] = hashlib.sha256(f.read_bytes()).hexdigest()

            for side in ("reference", "candidate"):
                entry = "./assets/game-" + side + ".js"
                result[side] = entry
                image = side.encode()
                record(side + "/capture.json", {"entry": entry, "views": {"hut": {
                    "pngSha256": hashlib.sha256(image).hexdigest()}}})
                (qa / side / "hut.png").write_bytes(image)
            record("comparison/results.json", result)
            approval = qa / "review.json"
            review = {"hashes": hashes, "reviewer": "independent reviewer", "accepted": []}
            approval.write_text(json.dumps(review))
            self.assertFalse(accepted_visual_review(qa, approval))
            review["accepted"].append({"scene": "hut", "region": "hills", "observation": "Walk is brighter."})
            approval.write_text(json.dumps(review))
            self.assertTrue(accepted_visual_review(qa, approval))
            (qa / "candidate/hut.png").write_bytes(b"other build")
            self.assertFalse(accepted_visual_review(qa, approval))
