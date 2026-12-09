"""Unit tests for cargo_test_summary.py; no cargo needed.

  python3 -I -m unittest discover -s native/tools/tests -v
"""

import contextlib
import io
import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import cargo_test_summary as cts  # noqa: E402

FAILING = """   Compiling eo-street v0.1.0 (/x/native/eo-street)
    Finished `release` profile [optimized] target(s) in 41.20s
     Running unittests src/lib.rs (target/release/deps/eo_street-0123456789abcdef)

running 3 tests
test ground::tests::verge_bank ... FAILED
test ground::tests::flat ... ok
test mesh::tests::fighting_surfaces ... FAILED

failures:

---- ground::tests::verge_bank stdout ----

thread 'ground::tests::verge_bank' panicked at eo-street/src/ground.rs:812:9:
assertion `left == right` failed
  left: 3
 right: 0
note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace

---- mesh::tests::fighting_surfaces stdout ----

thread 'mesh::tests::fighting_surfaces' panicked at eo-street/src/mesh.rs:90:5:
12 fighting surfaces

failures:
    ground::tests::verge_bank
    mesh::tests::fighting_surfaces

test result: FAILED. 1 passed; 2 failed; 0 ignored; 0 measured; 4 filtered out; finished in 0.31s

error: test failed, to rerun pass `-p eo-street --lib`
"""

PASSING = """     Running unittests src/lib.rs (target/release/deps/eo_landmarks-89abcdef01234567)

running 2 tests
test plaza::tests::a ... ok
test plaza::tests::b ... ok

test result: ok. 2 passed; 0 failed; 0 ignored; 0 measured; 9 filtered out; finished in 0.01s

     Running tests/integration.rs (target/release/deps/integration-fedcba9876543210)

running 0 tests

test result: ok. 0 passed; 0 failed; 0 ignored; 0 measured; 40 filtered out; finished in 0.00s

   Doc-tests eo_landmarks

running 1 test
test src/lib.rs - doc (line 3) ... ok

test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.20s
"""

NO_BUILD = """   Compiling eo-render v0.1.0 (/x/native/eo-render)
error[E0308]: mismatched types
  --> eo-render/src/cc0.rs:40:9
   |
40 |         1.0
   |         ^^^ expected `u32`, found floating-point number

warning: unused variable: `x`
error: could not compile `eo-render` (lib test) due to 1 previous error
"""


class Summary(unittest.TestCase):
    def test_failures_name_the_tests_and_their_panics(self):
        s, failed = cts.summarize(FAILING)
        self.assertTrue(failed)
        self.assertIn("cargo test: FAILED: 1 passed, 2 failed", s)
        self.assertIn("  ground::tests::verge_bank", s)
        self.assertIn("ground.rs:812:9", s)
        self.assertIn("left: 3", s)
        self.assertIn("12 fighting surfaces", s)
        self.assertIn("--no-fail-fast", s)
        self.assertNotIn("test ground::tests::flat ... ok", s)
        self.assertNotIn("RUST_BACKTRACE", s)
        self.assertLess(len(s.splitlines()), 20)

    def test_pass_is_one_line_per_binary_that_ran(self):
        s, failed = cts.summarize(PASSING)
        self.assertFalse(failed)
        self.assertEqual(s.splitlines()[0], "cargo test: ok: 3 passed, 0 failed, 0 ignored, 49 filtered out, 2 test binaries")
        self.assertIn("unittests src/lib.rs (eo_landmarks): 2 passed", s)
        self.assertIn("doc-tests eo_landmarks: 1 passed", s)
        self.assertNotIn("integration", s)  # ran nothing: not listed

    def test_compile_error_is_shown_not_counted(self):
        s, failed = cts.summarize(NO_BUILD)
        self.assertTrue(failed)
        self.assertTrue(s.startswith("cargo test: did not compile (1 error(s))"))
        self.assertIn("error[E0308]: mismatched types", s)
        self.assertIn("cc0.rs:40:9", s)

    def test_long_failure_lists_are_capped(self):
        many = "\n".join(f"test t{i} ... FAILED" for i in range(30)) + \
            "\ntest result: FAILED. 0 passed; 30 failed; 0 ignored; 0 measured; 0 filtered out; finished in 1s\n"
        s, _ = cts.summarize(many)
        self.assertIn("... and 10 more", s)
        self.assertLess(len(s.splitlines()), 30)

    def test_run_keeps_the_full_log_and_cargo_exit(self):
        with tempfile.TemporaryDirectory() as d:
            log = Path(d) / "t.log"
            with contextlib.redirect_stdout(io.StringIO()) as out:
                rc = cts.run([sys.executable, "-c", f"import sys; sys.stdout.write({PASSING!r}); sys.exit(3)"], None, log)
            self.assertIn("cargo test: ok: 3 passed", out.getvalue())
            self.assertIn(f"exit 3 in", out.getvalue())
            self.assertEqual(rc, 3)
            self.assertIn("plaza::tests::a ... ok", log.read_text())


if __name__ == "__main__":
    unittest.main()
