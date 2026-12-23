// node --test scripts/qa/apple/app-store-script.spec-node.mjs
// ios/app-store.sh archives the app and sends it to App Store Connect. It runs only on a Mac with Xcode, so
// these checks use its dry run: they read the export options it writes and the xcodebuild commands it prints.
import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const script = path.join(root, 'ios/app-store.sh');
const TEAM = 'ABCDE12345';
const KEY_ID = 'KEY0123456';
const ISSUER = '01234567-89ab-cdef-0123-456789abcdef';

function scratch() {
  const dir = mkdtempSync(path.join(tmpdir(), 'app-store-'));
  const site = path.join(dir, 'site');
  mkdirSync(path.join(site, 'city-assets/tiles/sf'), { recursive: true });
  writeFileSync(path.join(site, 'index.html'), '<!doctype html><title>Fog City</title>\n');
  writeFileSync(path.join(site, 'release.json'), '{"revision":"0000000000000000000000000000000000000000"}\n');
  writeFileSync(path.join(site, 'city-assets/tiles/sf/roads.json'), '{}\n');
  return { dir, site, out: path.join(dir, 'out') };
}

function run(args, env = {}) {
  const { dir } = scratch();
  const result = spawnSync('bash', [script, ...args], {
    cwd: root,
    encoding: 'utf8',
    env: { PATH: process.env.PATH, HOME: dir, FOG_CITY_DRY_RUN: '1', FOG_CITY_ALLOW_CHANGES: '1', ...env },
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

const lines = (stdout, start) => stdout.split('\n').filter((line) => line.startsWith(start));

test('the iPhone and iPad upload archives for the team with automatic signing and sends with app-store-connect', () => {
  const s = scratch();
  const r = run(['FogCityGame', s.out, 'upload'], { FOG_CITY_TEAM: TEAM, FOG_CITY_BUILD: '261223.2110', FOG_CITY_SITE_DIR: s.site });
  assert.equal(r.status, 0, r.stderr);
  const [archive] = lines(r.stdout, 'xcodebuild archive ');
  assert.ok(archive, r.stdout);
  for (const part of ['-scheme FogCityGame', '-configuration Release', '-destination generic/platform=iOS', '-allowProvisioningUpdates',
    `DEVELOPMENT_TEAM=${TEAM}`, 'CODE_SIGN_STYLE=Automatic', 'CURRENT_PROJECT_VERSION=261223.2110', `FOG_CITY_SITE_DIR=${s.site} `]) {
    assert.ok(archive.includes(part), `${part} in ${archive}`);
  }
  const [exported] = lines(r.stdout, 'xcodebuild -exportArchive ');
  assert.ok(exported?.includes(`-exportOptionsPlist ${s.out}/ExportOptions.plist`), r.stdout);
  const options = readFileSync(path.join(s.out, 'ExportOptions.plist'), 'utf8');
  for (const [key, value] of [['method', 'app-store-connect'], ['destination', 'upload'], ['teamID', TEAM], ['signingStyle', 'automatic']]) {
    assert.match(options, new RegExp(`<key>${key}</key><string>${value}</string>`));
  }
  assert.doesNotMatch(r.stdout, /waterfront\/build\.mjs/, 'a given built game is not built again');
  assert.match(r.stdout, /Note: the game in FOG_CITY_SITE_DIR was not built from this commit/);
});

test('the Mac archive builds and stamps the game from this checkout when no built game is given', () => {
  const s = scratch();
  const r = run(['FogCityMac', s.out], { FOG_CITY_TEAM: TEAM, FOG_CITY_BUILD: '7' });
  assert.equal(r.status, 0, r.stderr);
  const head = spawnSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
  assert.ok(lines(r.stdout, 'node ').some((line) => line.includes('waterfront/build.mjs --public-release --check-host-limits')), r.stdout);
  assert.ok(lines(r.stdout, 'node ').some((line) => line.includes(`stamp-pages.mjs ${s.out}/site ${head}`)), r.stdout);
  const [archive] = lines(r.stdout, 'xcodebuild archive ');
  assert.ok(archive.includes('-scheme FogCityMac') && archive.includes('-destination generic/platform=macOS'), archive);
  assert.ok(archive.includes(`FOG_CITY_SITE_DIR=${s.out}/site`), archive);
  assert.match(readFileSync(path.join(s.out, 'ExportOptions.plist'), 'utf8'), /<key>destination<\/key><string>export<\/string>/);
});

test('an App Store Connect API key goes to Xcode by its path; the script never reads the key', () => {
  const s = scratch();
  const keyPath = path.join(s.dir, 'AuthKey.p8');
  writeFileSync(keyPath, 'SECRET-KEY-BODY\n');
  const r = run(['FogCityGame', s.out, 'upload'], {
    FOG_CITY_TEAM: TEAM, FOG_CITY_SITE_DIR: s.site, FOG_CITY_ASC_KEY_ID: KEY_ID, FOG_CITY_ASC_ISSUER_ID: ISSUER, FOG_CITY_ASC_KEY_PATH: keyPath,
  });
  assert.equal(r.status, 0, r.stderr);
  const auth = `-authenticationKeyPath ${keyPath} -authenticationKeyID ${KEY_ID} -authenticationKeyIssuerID ${ISSUER}`;
  assert.ok(lines(r.stdout, 'xcodebuild archive ')[0].includes(auth), r.stdout);
  assert.ok(lines(r.stdout, 'xcodebuild -exportArchive ')[0].includes(auth), r.stdout);
  assert.doesNotMatch(r.stdout + r.stderr, /SECRET-KEY-BODY/);
  assert.doesNotMatch(readFileSync(path.join(s.out, 'ExportOptions.plist'), 'utf8'), /SECRET-KEY-BODY/);
  const defaultPath = run(['FogCityGame', scratch().out], { FOG_CITY_TEAM: TEAM, FOG_CITY_SITE_DIR: s.site, FOG_CITY_ASC_KEY_ID: KEY_ID, FOG_CITY_ASC_ISSUER_ID: ISSUER });
  assert.match(defaultPath.stdout, new RegExp(`-authenticationKeyPath \\S*/\\.appstoreconnect/private_keys/AuthKey_${KEY_ID}\\.p8 `));
});

test('the build number defaults to the UTC date and time, as the Mac download does', () => {
  const s = scratch();
  const r = run(['FogCityGame', s.out], { FOG_CITY_TEAM: TEAM, FOG_CITY_SITE_DIR: s.site });
  assert.equal(r.status, 0, r.stderr);
  assert.match(lines(r.stdout, 'xcodebuild archive ')[0], /CURRENT_PROJECT_VERSION=\d{6}\.\d{1,4} /);
});

test('wrong input stops before anything runs', () => {
  const s = scratch();
  const cases = [
    [[], {}, /Usage/],
    [['FogCityWatch', s.out], { FOG_CITY_TEAM: TEAM }, /Usage/],
    [['FogCityGame', s.out, 'submit'], { FOG_CITY_TEAM: TEAM }, /Usage/],
    [['FogCityGame', s.out], {}, /FOG_CITY_TEAM/],
    [['FogCityGame', s.out], { FOG_CITY_TEAM: 'daringly' }, /FOG_CITY_TEAM/],
    [['FogCityGame', s.out], { FOG_CITY_TEAM: TEAM, FOG_CITY_BUILD: '1.2.3.4' }, /FOG_CITY_BUILD/],
    [['FogCityGame', s.out], { FOG_CITY_TEAM: TEAM, FOG_CITY_ASC_KEY_ID: KEY_ID }, /FOG_CITY_ASC_ISSUER_ID/],
    [['FogCityGame', s.out], { FOG_CITY_TEAM: TEAM, FOG_CITY_ASC_ISSUER_ID: ISSUER }, /FOG_CITY_ASC_KEY_ID/],
    [['FogCityGame', s.out], { FOG_CITY_TEAM: TEAM, FOG_CITY_SITE_DIR: s.dir }, /missing index\.html/],
    [['FogCityGame', s.site], { FOG_CITY_TEAM: TEAM }, /must be empty/],
  ];
  for (const [args, env, message] of cases) {
    const r = run(args, env);
    assert.equal(r.status, 2, `${args.join(' ')} ${JSON.stringify(env)}: ${r.stdout}`);
    assert.match(r.stderr, message);
    assert.doesNotMatch(r.stdout, /xcodebuild/);
  }
});
