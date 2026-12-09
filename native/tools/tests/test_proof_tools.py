"""The proof track's tools: each check finds a planted fault (plan part 2, "every check is checked").

  python3 -I -m unittest discover -s native/tools/tests -p 'test_proof_tools.py' -v
"""

import importlib.util
import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]


def load(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    return mod


registry = load("switch_registry", ROOT / "native/tools/switch_registry.py")
ledger = load("step_ledger", ROOT / "native/tools/step_ledger.py")
layers = load("layer_manifest", ROOT / "scripts/world-data/layer_manifest.py")
passes = load("pass_timer_census", ROOT / "native/tools/pass_timer_census.py")

PLANTED = '''
fn parse(s: &str) {
    match s {
        "--qa-planted-inert" | "--no-qa-planted-inert" => {}
        "--qa-live" => {}
        _ => {}
    }
}
fn live() -> bool { std::env::args().any(|a| a == "--qa-live") }
fn helper() -> bool { last_switch(&std::env::args().collect::<Vec<_>>(), "qa-helper").unwrap_or(false) }
fn refused() -> bool { std::env::args().any(|a| a == "--qa-refused") }
#[cfg(test)]
mod tests {
    #[test]
    fn t() { assert!(std::env::args().any(|a| a == "--qa-test-only")); }
}
'''


def accepted(name):
    v = {"verdict": "accepted"}
    return {"name": name, "main": v, "main_play_look": v, "play": v, "net": v, "ui": v}


def refused(name):
    v = {"verdict": "unknown"}
    return {"name": name, "main": v, "main_play_look": v, "play": v, "net": v, "ui": v}


class SwitchRegistry(unittest.TestCase):
    def test_a_planted_inert_switch_and_a_refused_one_are_caught(self):
        with tempfile.TemporaryDirectory() as d:
            f = Path(d) / "eo-qa" / "src" / "lib.rs"
            f.parent.mkdir(parents=True)
            f.write_text(PLANTED)
            sites = registry.scan([f])
            self.assertIn("--qa-planted-inert", sites)
            self.assertIn("--qa-helper", sites)  # a bare name through a switch helper, nested call and all
            self.assertNotIn("--qa-test-only", sites)  # test modules are left out
            census = {"names": [accepted(n) for n in sites if n != "--qa-refused"] + [refused("--qa-refused")], "play_look_defaults": []}
            reg, md = registry.build(None, files=[f], census=census)
            status = {r["feature"]: r["status"] for r in reg["switches"]}
            self.assertEqual(status["qa-planted-inert"], ["accepted_unread"])
            self.assertEqual(status["qa-live"], [])
            self.assertEqual(status["qa-helper"], [])
            self.assertEqual(status["qa-refused"], ["refused"])
            self.assertIn("qa-planted-inert", md)


class StepLedger(unittest.TestCase):
    PLAN = "| Step | What |\n| --- | --- |\n| **EN12** The switch registry | x |\n| **V2a** Light under trees | y |\n| **LI0** | Truth tools: z |\n"

    def test_the_plan_rows_are_read(self):
        steps = ledger.plan_steps(self.PLAN)
        self.assertEqual([s["id"] for s in steps], ["EN12", "V2a", "LI0"])
        self.assertEqual(steps[1]["stream"], "VG")
        self.assertTrue(steps[2]["title"].startswith("Truth tools"))

    def test_planted_bad_rows_are_refused(self):
        steps = ledger.plan_steps(self.PLAN)
        bad = [
            {"id": "XX1", "rung": 1, "commit": "a", "evidence": "e"},
            {"id": "EN12", "rung": 2},
            {"id": "V2a", "rung": 7, "commit": "a", "evidence": "e", "built_by": "me", "confirmed_by": "me"},
            {"id": "LI0", "rung": 1, "commit": "a", "evidence": "e", "note": "done"},
        ]
        errs = " ".join(ledger.validate(steps, bad))
        for want in ("not a step", "needs a commit", "not the builder", "name the rung"):
            self.assertIn(want, errs)
        self.assertEqual(ledger.validate(steps, [{"id": "EN12", "rung": 1, "commit": "a", "evidence": "e"}]), [])


class LayerManifest(unittest.TestCase):
    def test_a_layer_without_a_notice_and_a_changed_file_are_found(self):
        with tempfile.TemporaryDirectory() as d:
            place = Path(d)
            (place / "a.json").write_text("{}")
            (place / "a.NOTICE.txt").write_text("License: PDDL 1.0\nOutput sha256: " + "0" * 64 + " (a.json)\nProduced by: scripts/x.py\n")
            (place / "b.bin.gz").write_bytes(b"x")
            ls = layers.layers(place)
            self.assertEqual([(n, nt is not None) for n, _, nt in ls], [("a.json", True), ("b.bin.gz", False)])
            r = layers.row("a.json", place / "a.json", place / "a.NOTICE.txt", [("eo-x", 'load("a.json")')], {})
            self.assertEqual(r["licences"], ["PDDL-1.0"])
            self.assertIs(r["digest_matches_notice"], False)
            self.assertEqual(r["readers"], ["eo-x"])
            self.assertIs(r["builder_in_repo"], False)

    def test_a_crate_table_without_a_notice_is_listed(self):
        with tempfile.TemporaryDirectory() as d:
            native = Path(d)
            data = native / "eo-qa" / "data"
            data.mkdir(parents=True)
            (data / "kept.json").write_text("{}")
            (data / "kept.NOTICE.txt").write_text("CC0\n")
            (data / "planted.json.gz").write_bytes(b"x")
            (data / "build-kept.py").write_text("")
            (native / "assets").mkdir()
            (native / "assets" / "people-manifest.json").write_text("{}")
            got = [(Path(n).name, nt is not None) for n, _, nt in layers.crate_tables(native)]
            self.assertEqual(got, [("kept.json", True), ("planted.json.gz", False)])

    def test_the_tracked_manifest_is_fresh_and_under_its_ceiling(self):
        man = layers.build()
        self.assertLessEqual(len(man["crate_table_gaps"]["no_notice"]), layers.CRATE_TABLES_WITHOUT_NOTICE_CEILING)
        self.assertEqual(man["gaps"]["no_notice"], [])


class PassTimers(unittest.TestCase):
    def test_the_census_counts_every_site(self):
        c = passes.census()
        self.assertEqual(c["counts"]["sites"], c["counts"]["timed"] + c["counts"]["untimed"] + c["counts"]["unknown"])
        self.assertGreater(c["counts"]["sites"], 50)


if __name__ == "__main__":
    unittest.main()
