// Postcard accept: make a candidate capture the new baseline. The baseline lives outside the game tree
// with baseline.json: when it was accepted, from which capture, and the game folder's change list.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const git = (dir, ...args) => execFileSync('git', ['--no-optional-locks', '-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

/** A cheap fingerprint of a game folder without git: names, sizes and modification times of its source files. */
function fingerprint(dir) {
  const h = createHash('sha256');
  let files = 0;
  const walk = (rel) => {
    const abs = path.join(dir, rel);
    if (!existsSync(abs)) return;
    for (const e of readdirSync(abs, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
      const r = path.join(rel, e.name);
      if (e.isDirectory()) walk(r);
      else { const s = statSync(path.join(dir, r)); h.update(`${r}\0${s.size}\0${Math.round(s.mtimeMs)}\n`); files++; }
    }
  };
  for (const top of ['waterfront', 'src', 'content', 'public/models', 'assets/blender/models', 'scripts/qa/waterfront']) walk(top);
  return { files, sha256: h.digest('hex') };
}

/** The game folder's change list: the git commit, branch and changed files, or a fingerprint without git. */
export function changeList(game, changesFile = null) {
  const out = { folder: game };
  if (changesFile) out.changes = readFileSync(changesFile, 'utf8').split('\n').filter(Boolean), out.changesFrom = changesFile;
  if (existsSync(path.join(game, '.git'))) {
    try {
      out.commit = git(game, 'rev-parse', 'HEAD');
      out.branch = git(game, 'branch', '--show-current');
      out.subject = git(game, 'log', '-1', '--format=%h %ci %s');
      if (!changesFile) out.changes = git(game, 'status', '--porcelain').split('\n').filter(Boolean);
    } catch (error) { out.gitError = String(error.message).slice(0, 200); }
  } else out.fingerprint = fingerprint(game);
  return out;
}

/**
 * accept({ candidate, baseline, game, changes, note }): copies the candidate's pictures and capture.json
 * to `baseline` (the old baseline moves to <baseline>-history/<time>; the newest three are kept) and
 * writes baseline.json.
 */
export function accept({ candidate, baseline, game, changes = null, note = null, keep = 3 }) {
  const manifestFile = path.join(candidate, 'capture.json');
  if (!existsSync(manifestFile)) throw Error('no capture.json in ' + candidate);
  const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
  const ids = manifest.order ?? Object.keys(manifest.views);
  const failed = ids.filter((id) => manifest.views[id]?.error || !existsSync(path.join(candidate, id + '.png')));
  if (failed.length) throw Error('the candidate has views without a picture: ' + failed.join(', '));
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const tmp = baseline + '.incoming-' + stamp;
  mkdirSync(tmp, { recursive: true });
  for (const id of ids) cpSync(path.join(candidate, id + '.png'), path.join(tmp, id + '.png'));
  cpSync(manifestFile, path.join(tmp, 'capture.json'));
  const record = { acceptedAt: new Date().toISOString(), candidate, capturedAt: manifest.capturedAt, browser: manifest.browser,
    url: manifest.url, views: ids.length, recipe: manifest.recipe, note, game: changeList(game, changes) };
  writeFileSync(path.join(tmp, 'baseline.json'), JSON.stringify(record, null, 1));
  if (existsSync(baseline)) {
    const history = baseline + '-history';
    mkdirSync(history, { recursive: true });
    // Two accepts in the same millisecond would share a stamp: number the later one above every number
    // already used for that stamp (zero-padded, so it sorts after them even if retention removed the bare stamp).
    const used = readdirSync(history).filter((name) => name === stamp || name.startsWith(stamp + '-'))
      .map((name) => name === stamp ? 0 : Number(name.slice(stamp.length + 1)));
    const slot = path.join(history, used.length ? stamp + '-' + String(Math.max(...used) + 1).padStart(4, '0') : stamp);
    renameSync(baseline, slot);
    const old = readdirSync(history).sort();
    for (const name of old.slice(0, Math.max(0, old.length - keep))) rmSync(path.join(history, name), { recursive: true, force: true });
  }
  renameSync(tmp, baseline);
  return record;
}
