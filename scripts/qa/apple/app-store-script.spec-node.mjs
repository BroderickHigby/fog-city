// node --test scripts/qa/apple/app-store-script.spec-node.mjs
// ios/app-store.sh archives the app and sends it to App Store Connect. It runs only on a Mac with Xcode, so
// these checks use its dry run: they read the export options it writes and the xcodebuild commands it prints.
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const script = path.join(root, 'ios/app-store.sh');
const TEAM = 'ABCDE12345';
const KEY_ID = 'KEY0123456';
const ISSUER = '01234567-89ab-cdef-0123-456789abcdef';
const HOME = mkdtempSync(path.join(tmpdir(), 'app-store-')); // (every folder of these tests is in it)
after(() => rmSync(HOME, { recursive: true, force: true }));

/** An empty folder with a built game: the small race of the iPhone and iPad app, or the full game's App Store edition for the Mac. */
function scratch(game = 'small race') {
  const dir = mkdtempSync(path.join(HOME, 'run-'));
  const site = path.join(dir, 'site');
  const files = { 'index.html': '<!doctype html><title>Fog City</title>\n', 'release.json': '{"revision":"0000000000000000000000000000000000000000"}\n' };
  if (game === 'small race') files['street/street-list.json'] = '{}\n';
  else Object.assign(files, { 'city-assets/tiles/sf/roads.json': '{}\n', 'app-store.json': '{"edition":"app-store","songs":15}\n' });
  for (const [name, text] of Object.entries(files)) { mkdirSync(path.dirname(path.join(site, name)), { recursive: true }); writeFileSync(path.join(site, name), text); }
  return { dir, site, out: path.join(dir, 'out') };
}

/** A stand-in for Xcode's command-line tools that reports one Xcode version. */
function fakeXcode(build, developer) {
  const bin = mkdtempSync(path.join(HOME, 'fake-xcode-'));
  writeFileSync(path.join(bin, 'xcodebuild'), `#!/bin/sh\n[ "$1" = -version ] && printf 'Xcode 27\\nBuild version ${build}\\n'\nexit 0\n`, { mode: 0o755 });
  writeFileSync(path.join(bin, 'xcode-select'), `#!/bin/sh\necho '${developer}'\n`, { mode: 0o755 });
  return bin;
}
const RELEASE_XCODE = fakeXcode('27B52', '/Applications/Xcode.app/Contents/Developer');

function run(args, env = {}, xcode = RELEASE_XCODE) {
  const { dir } = scratch();
  const result = spawnSync('bash', [script, ...args], {
    cwd: root,
    encoding: 'utf8',
    env: { PATH: `${xcode}:${process.env.PATH}`, HOME: dir, FOG_CITY_DRY_RUN: '1', FOG_CITY_ALLOW_CHANGES: '1', ...env },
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
  assert.match(r.stdout, /^Export options: app-store-connect, destination upload/m, 'the export step sends it');
});

test('the Mac archive builds and stamps the game from this checkout when no built game is given', () => {
  const s = scratch();
  const r = run(['FogCityMac', s.out], { FOG_CITY_TEAM: TEAM, FOG_CITY_BUILD: '7' });
  assert.equal(r.status, 0, r.stderr);
  const head = spawnSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
  assert.ok(lines(r.stdout, 'node ').some((line) => line.includes('waterfront/build.mjs --public-release --app-store --check-host-limits')), r.stdout);
  assert.ok(lines(r.stdout, 'node ').some((line) => line.includes(`stamp-pages.mjs ${s.out}/site ${head}`)), r.stdout);
  const [archive] = lines(r.stdout, 'xcodebuild archive ');
  assert.ok(archive.includes('-scheme FogCityMac') && archive.includes('-destination generic/platform=macOS'), archive);
  assert.ok(archive.includes(`FOG_CITY_SITE_DIR=${s.out}/site`), archive);
  assert.match(readFileSync(path.join(s.out, 'ExportOptions.plist'), 'utf8'), /<key>destination<\/key><string>export<\/string>/);
});

test('the iPhone and iPad archive builds the small race from this checkout when no built game is given', () => {
  const s = scratch();
  const r = run(['FogCityGame', s.out], { FOG_CITY_TEAM: TEAM, FOG_CITY_BUILD: '7' });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(lines(r.stdout, 'node ').some((line) => line.includes(`waterfront/phone-race/build.mjs ${s.out}/site`)), r.stdout);
  assert.doesNotMatch(r.stdout, /waterfront\/build\.mjs|stamp-pages/, 'the small race writes its commit itself, and the full game stays out of the phone');
  assert.ok(lines(r.stdout, 'xcodebuild archive ')[0].includes(`FOG_CITY_SITE_DIR=${s.out}/site`), r.stdout);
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

test('a certificate and a profile on this Mac sign the export; the archive keeps automatic development signing', () => {
  const s = scratch();
  const phone = run(['FogCityGame', s.out, 'upload'], {
    FOG_CITY_TEAM: TEAM, FOG_CITY_SITE_DIR: s.site, FOG_CITY_PROFILE: 'Fog City iOS', FOG_CITY_CERTIFICATE: `iPhone Distribution: Fog & Co (${TEAM})`,
  });
  assert.equal(phone.status, 0, phone.stderr);
  const options = readFileSync(path.join(s.out, 'ExportOptions.plist'), 'utf8');
  assert.match(options, /<key>signingStyle<\/key><string>manual<\/string>/);
  assert.ok(options.includes(`<key>signingCertificate</key><string>iPhone Distribution: Fog &amp; Co (${TEAM})</string>`), options);
  assert.ok(options.includes('<key>provisioningProfiles</key><dict><key>fun.fogcity.player</key><string>Fog City iOS</string></dict>'), options);
  assert.doesNotMatch(options, /automatic|installerSigningCertificate/);
  assert.match(phone.stdout, /^Export options: app-store-connect, destination upload, signed with the profile "Fog City iOS" /m);
  assert.ok(lines(phone.stdout, 'xcodebuild archive ')[0].includes('CODE_SIGN_STYLE=Automatic'), phone.stdout);

  const mac = scratch('full game');
  const env = { FOG_CITY_TEAM: TEAM, FOG_CITY_SITE_DIR: mac.site, FOG_CITY_PROFILE: 'Fog City Mac', FOG_CITY_CERTIFICATE: 'Apple Distribution' };
  assert.equal(run(['FogCityMac', mac.out], { ...env, FOG_CITY_INSTALLER_CERTIFICATE: 'Mac Installer Distribution' }).status, 0);
  assert.ok(readFileSync(path.join(mac.out, 'ExportOptions.plist'), 'utf8').includes('<key>installerSigningCertificate</key><string>Mac Installer Distribution</string>'));
  for (const [scheme, given, message] of [
    ['FogCityMac', env, /FOG_CITY_INSTALLER_CERTIFICATE/],
    ['FogCityGame', { ...env, FOG_CITY_CERTIFICATE: '' }, /FOG_CITY_PROFILE and FOG_CITY_CERTIFICATE together/],
    ['FogCityGame', { ...env, FOG_CITY_PROFILE: '' }, /FOG_CITY_PROFILE and FOG_CITY_CERTIFICATE together/],
  ]) {
    const stopped = run([scheme, scratch().out], given);
    assert.equal(stopped.status, 2, stopped.stdout);
    assert.match(stopped.stderr, message);
  }
});

test('the build number defaults to the UTC date and time, as the Mac download does', () => {
  const s = scratch();
  const r = run(['FogCityGame', s.out], { FOG_CITY_TEAM: TEAM, FOG_CITY_SITE_DIR: s.site });
  assert.equal(r.status, 0, r.stderr);
  assert.match(lines(r.stdout, 'xcodebuild archive ')[0], /CURRENT_PROJECT_VERSION=\d{6}\.\d{1,4} /);
});

test('wrong input stops before anything runs', () => {
  const s = scratch(), mac = scratch('full game'), website = scratch('full game');
  rmSync(path.join(website.site, 'app-store.json'));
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
    [['FogCityGame', s.out], { FOG_CITY_TEAM: TEAM, FOG_CITY_SITE_DIR: mac.site }, /carries the small race.*phone-race\/build\.mjs/],
    [['FogCityMac', s.out], { FOG_CITY_TEAM: TEAM, FOG_CITY_SITE_DIR: s.site }, /missing city-assets\/tiles\/sf\/roads\.json/],
    [['FogCityMac', s.out], { FOG_CITY_TEAM: TEAM, FOG_CITY_SITE_DIR: website.site }, /is the website's\. Build it with --app-store/],
    [['FogCityGame', s.site], { FOG_CITY_TEAM: TEAM }, /must be empty/],
  ];
  for (const [args, env, message] of cases) {
    const r = run(args, env);
    assert.equal(r.status, 2, `${args.join(' ')} ${JSON.stringify(env)}: ${r.stdout}`);
    assert.match(r.stderr, message);
    assert.doesNotMatch(r.stdout, /xcodebuild/);
  }
});

test('an upload stops when the Xcode is a beta, which App Review does not take', () => {
  const s = scratch();
  const env = { FOG_CITY_TEAM: TEAM, FOG_CITY_SITE_DIR: s.site };
  const beta = fakeXcode('27A5209h', '/Applications/Xcode-beta.app/Contents/Developer');
  const stopped = run(['FogCityGame', scratch().out, 'upload'], env, beta);
  assert.equal(stopped.status, 2, stopped.stdout);
  assert.match(stopped.stderr, /beta/);
  assert.doesNotMatch(stopped.stdout, /xcodebuild archive/);
  const renamed = run(['FogCityGame', scratch().out, 'upload'], env, fakeXcode('27C47', '/Users/me/Xcode-beta.app/Contents/Developer'));
  assert.equal(renamed.status, 2, 'a beta is known by its folder name too');
  const testflight = run(['FogCityGame', scratch().out, 'upload'], { ...env, FOG_CITY_ALLOW_BETA_XCODE: '1' }, beta);
  assert.equal(testflight.status, 0, testflight.stderr);
  assert.match(testflight.stdout, /Note: this Xcode is a beta/);
  const exported = run(['FogCityGame', scratch().out], env, beta);
  assert.equal(exported.status, 0, 'an export only notes it');
  assert.match(exported.stdout, /Note: this Xcode is a beta/);
  const release = run(['FogCityGame', scratch().out, 'upload'], env);
  assert.equal(release.status, 0, release.stderr);
  assert.match(release.stdout, /^Xcode: Xcode 27 Build version 27B52 \(\/Applications\/Xcode\.app\/Contents\/Developer\)$/m);
  assert.doesNotMatch(release.stdout, /beta/);
});
