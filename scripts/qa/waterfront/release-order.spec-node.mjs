// Which builds of main go live: the release job's own step (.github/workflows/waterfront-pages.yml), run with stand-ins
// for the site and for GitHub.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

const workflow = readFileSync(new URL('../../../.github/workflows/waterfront-pages.yml', import.meta.url), 'utf8');
const step = /- name: Confirm this build is newer than the live site\n[\s\S]*?\n {8}run: \|\n([\s\S]*?)\n {6}- name: Publish\n/.exec(workflow)?.[1].replace(/^ {10}/gm, '');

/** Does a build of commit `built` go live? The commits of main, oldest first; `live` is null when the site does not answer. */
function publishes(t, { main, live, built }) {
  const dir = mkdtempSync(join(tmpdir(), 'release-order-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const stub = (name, text) => { writeFileSync(join(dir, name), '#!/bin/sh\n' + text); chmodSync(join(dir, name), 0o755); };
  stub('curl', live === null ? 'exit 22\n' : `echo '{"revision":"${live}","builtAt":"2026-12-24"}'\n`);
  const from = main.indexOf(live), to = main.indexOf(built);
  const order = from < 0 || to < 0 ? 'diverged' : to > from ? 'ahead' : to < from ? 'behind' : 'identical';
  stub('gh', `case "$2" in
    repos/o/r/compare/${live}...${built}) ${live === 'unknown' ? 'echo "{}"; exit 1' : `echo ${order}`} ;;
    repos/o/r/git/ref/heads/main) echo ${main.at(-1)} ;;
    *) echo "unexpected: $*" >&2; exit 9 ;;
  esac\n`);
  const output = join(dir, 'output');
  // (GitHub runs a step with `bash -e`)
  const run = spawnSync('bash', ['-e', '-c', step], { encoding: 'utf8', env: {
    PATH: dir + delimiter + process.env.PATH, GITHUB_REPOSITORY: 'o/r', GITHUB_SHA: built, GITHUB_RUN_ID: '1', GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: join(dir, 'summary') } });
  assert.equal(run.status, 0, run.stderr);
  const written = readFileSync(output, 'utf8').trim();
  assert.match(written, /^current=(true|false)$/);
  return written === 'current=true';
}

test('a build goes live when it is newer than the live site, also after main has moved on', (t) => {
  assert.ok(step, 'the step is in the workflow');
  const main = ['a', 'b', 'c', 'd'];
  assert.equal(publishes(t, { main, live: 'a', built: 'd' }), true);
  assert.equal(publishes(t, { main, live: 'a', built: 'b' }), true, 'c and d came during the build');
});

test('an older build never replaces a newer live one', (t) => {
  const main = ['a', 'b', 'c', 'd'];
  assert.equal(publishes(t, { main, live: 'c', built: 'b' }), false);
  assert.equal(publishes(t, { main, live: 'c', built: 'from another branch' }), false);
  assert.equal(publishes(t, { main, live: 'c', built: 'c' }), true, 'the same build again does no harm');
});

test('when the live site or GitHub cannot tell, only the newest commit of main goes live', (t) => {
  const main = ['a', 'b', 'c'];
  for (const live of [null, 'unknown']) {
    assert.equal(publishes(t, { main, live, built: 'c' }), true);
    assert.equal(publishes(t, { main, live, built: 'b' }), false);
  }
});

test('nothing goes live before its own checks have passed', () => {
  const job = /\n {2}build:\n([\s\S]*?)\n {2}[a-z]+:\n/.exec(workflow)[1];
  const publish = job.indexOf('- name: Publish\n');
  assert.equal(workflow.split('actions/deploy-pages@').length, 2, 'one step publishes');
  assert.match(job.slice(publish), /^- name: Publish\n {8}id: deploy\n {8}if: steps\.latest\.outputs\.current == 'true'\n {8}uses: actions\/deploy-pages@/);
  for (const check of ['pnpm typecheck', 'waterfront-touch-layout.spec.ts', 'portable-subpath.mjs', 'live.mjs http://127.0.0.1:4174/', 'smoke.mjs http://127.0.0.1:4176/']) {
    const at = job.indexOf(check);
    assert.ok(at > 0 && at < publish, check);
    assert.doesNotMatch(job.slice(job.lastIndexOf('\n      - ', at), at), /continue-on-error|\n {8}if:/, check);
  }
  const steps = job.slice(0, publish).split(/\n {6}- /).filter((step) => /\n {8}continue-on-error:/.test(step));
  assert.deepEqual(steps.map((step) => /^name: (.+)/.exec(step)[1]), [
    'Open the small race with a phone (a test page, so a fault there does not stop the release)',
    'Sign the list of files for the Mac app', // (without the list the Mac app keeps its game, and the job's last step is red)
  ], 'only these two may fail');
});

test('each release plays the public site alone, and joins its online lobby', () => {
  const job = /\n {2}build:\n([\s\S]*?)\n {2}[a-z]+:\n/.exec(workflow)[1], after = job.slice(job.indexOf('- name: Publish\n'));
  assert.match(after, /run: node scripts\/qa\/waterfront\/live\.mjs https:\/\/fogcity\.fun\//);
  // (its own step, also after a red drive, and red by itself)
  assert.match(after, /- name: Join the online lobby on the public site\n {8}if: \$\{\{ !cancelled\(\) && steps\.deploy\.outcome == 'success' \}\}\n {8}run: node scripts\/qa\/waterfront\/lobby\.mjs https:\/\/fogcity\.fun\//);
  assert.match(readFileSync(new URL('./live.mjs', import.meta.url), 'utf8'), /searchParams\.set\('mp', '0'\)/);
  assert.doesNotMatch(readFileSync(new URL('./lobby.mjs', import.meta.url), 'utf8'), /'mp'/);
});

test('only main can publish', () => {
  assert.match(workflow, /name: \$\{\{ github\.ref == 'refs\/heads\/main' && github\.event_name != 'pull_request' && 'github-pages' \|\| '' \}\}/);
  assert.match(workflow, /id: latest\n {8}if: github\.ref == 'refs\/heads\/main' && github\.event_name != 'pull_request'\n/);
});

function actionStep(job, action) {
  return job.split(/\n {6}- /).find((step) => step.includes(`uses: actions/${action}@`));
}

test('rebuilding the same commit leaves exactly one Pages bundle for each Publish step', () => {
  const build = workflow.split('\n  preview:')[0];
  const template = /^      PAGES_BUNDLE: (.+)$/m.exec(build)?.[1] ?? 'github-pages';
  const names = [1, 2].map((attempt) => template.replace('${{ github.run_attempt }}', String(attempt)));
  assert.notEqual(names[0], names[1], 'Pages looks up a bundle by name across all attempts of a run');
  assert.match(actionStep(build, 'upload-pages-artifact'), /^          name: \$\{\{ env\.PAGES_BUNDLE \}\}$/m);
  assert.match(actionStep(build, 'deploy-pages'), /^          artifact_name: \$\{\{ env\.PAGES_BUNDLE \}\}$/m);
});

test('a preview-only retry downloads the preceding build’s upload, even on a new run attempt', () => {
  const [build, preview] = workflow.split('\n  preview:');
  assert.match(actionStep(build, 'upload-pages-artifact'), /^id: pack\n/);
  const outputs = build.split('\n    outputs:\n')[1].split('\n    steps:')[0];
  assert.match(outputs, /^      bundle_id: \$\{\{ steps\.pack\.outputs\.artifact_id \}\}$/m);
  assert.match(preview, /needs\.build\.outputs\.packed == 'success' \}\}\n    needs: build\n/);
  const download = actionStep(preview, 'download-artifact');
  assert.match(download, /^          artifact-ids: \$\{\{ needs\.build\.outputs\.bundle_id \}\}$/m);
  assert.doesNotMatch(download, /^          name:|github\.run_attempt/m);
});
