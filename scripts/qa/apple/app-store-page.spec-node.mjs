// node --test scripts/qa/apple/app-store-page.spec-node.mjs
// ios/app-store-page.mjs fills in the App Store page through Apple's App Store Connect API. These checks run
// it against a small copy of that API on this machine: no request leaves it, and the key is made for the test.
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { createHash, generateKeyPairSync, verify } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import { loadPage, main } from '../../../ios/app-store-page.mjs';

const KEY_ID = 'KEY0123456';
const ISSUER = '01234567-89ab-cdef-0123-456789abcdef';
const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const PEM = privateKey.export({ type: 'pkcs8', format: 'pem' });
const HOME = mkdtempSync(path.join(tmpdir(), 'app-store-page-')); // (every folder of these tests is in it)
after(() => rmSync(HOME, { recursive: true, force: true }));
const keyPath = path.join(HOME, 'key.p8');
writeFileSync(keyPath, PEM);
const env = { FOG_CITY_ASC_KEY_ID: KEY_ID, FOG_CITY_ASC_ISSUER_ID: ISSUER, FOG_CITY_ASC_KEY_PATH: keyPath };
const PHONE = '+1 415 555 0100';

/** A PNG of one color. `alpha` gives it the channel that App Store Connect refuses. */
function png(width, height, alpha = false) {
  const chunk = (name, data) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    return Buffer.concat([length, Buffer.from(name, 'latin1'), data, Buffer.alloc(4)]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, alpha ? 6 : 2], 8);
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.from(`${width}`))), chunk('IEND', Buffer.alloc(0))]);
}

/** Apple's side: one app with a TestFlight build and an empty page, as after the first upload. */
async function apple({ takenNames = [], questions = {} } = {}) {
  const store = new Map();
  let count = 0;
  const put = (type, attributes = {}, relationships = {}, id = `${type}-${count += 1}`) => {
    const item = { type, id, attributes, relationships };
    store.set(`${type}/${id}`, item);
    return item;
  };
  const link = ({ type, id }) => ({ data: { type, id } });
  const app = put('apps', { bundleId: 'fun.fogcity.player', name: 'Fog City', contentRightsDeclaration: null }, {}, '6000000001');
  put('apps', { bundleId: 'fun.fogcity.player.other', name: 'Other' });
  const info = put('appInfos', { state: 'PREPARE_FOR_SUBMISSION', appStoreAgeRating: null }, { app: link(app) });
  put('appInfoLocalizations', { locale: 'en-US', name: 'Fog City', subtitle: null, privacyPolicyUrl: null, privacyChoicesUrl: null }, { appInfo: link(info) });
  const { ageRating } = loadPage();
  const declaration = put('ageRatingDeclarations', { ...Object.fromEntries(Object.keys(ageRating).map(name => [name, null])), kidsAgeBand: null, gracRatingClassificationNumber: null, ageRatingOverrideV2: 'NONE', ...questions });
  info.relationships.ageRatingDeclaration = link(declaration);
  app.relationships.betaAppReviewDetail = link(put('betaAppReviewDetails', { contactFirstName: 'Ada', contactLastName: 'Example', contactPhone: PHONE, contactEmail: 'ada@example.com' }));
  put('appPricePoints', { customerPrice: '0.99' }, { app: link(app) });
  const free = put('appPricePoints', { customerPrice: '0.0' }, { app: link(app) });
  for (const id of ['USA', 'DEU', 'JPN']) put('territories', { currency: 'X' }, {}, id);
  const group = put('betaGroups', { name: 'Public testers', publicLinkEnabled: true, isInternalGroup: false }, { app: link(app) });
  put('betaGroups', { name: 'Team', publicLinkEnabled: false, isInternalGroup: true }, { app: link(app) });
  const build = put('builds', { version: '261223.2200', processingState: 'VALID', expired: false }, { app: link(app) });
  build.relationships.buildBetaDetail = link(put('buildBetaDetails', { externalBuildState: 'READY_FOR_BETA_SUBMISSION' }));

  const requests = [];
  const uploads = new Map();
  const children = (type, relation, id) => [...store.values()].filter(item => item.type === type && item.relationships[relation]?.data.id === id);
  /** Which relation of a listed type points back at the item in the address. */
  const PARENT = { appInfos: 'app', appStoreVersions: 'app', appPricePoints: 'app', betaGroups: 'app', appInfoLocalizations: 'appInfo', appStoreVersionLocalizations: 'appStoreVersion', appScreenshotSets: 'appStoreVersionLocalization', appScreenshots: 'appScreenshotSet', betaBuildLocalizations: 'build', items: 'reviewSubmission' };
  const fail = (status, code, detail) => Object.assign(new Error(code), { status, code, detail });

  function answer(method, url, body) {
    const [, , type, id, relation, name] = url.pathname.split('/');
    if (method === 'GET') {
      if (type === 'reviewSubmissions' && !id) return { data: children(type, 'app', url.searchParams.get('filter[app]')).filter(item => !item.attributes.submitted) };
      if (type === 'builds' && !id) return { data: [...store.values()].filter(item => item.type === 'builds' && item.attributes.version === url.searchParams.get('filter[version]')) };
      if (!id) return { data: [...store.values()].filter(item => item.type === type) };
      if (relation === 'manualPrices') return { data: [], included: [free] };
      if (relation === 'territoryAvailabilities') return { data: [{ attributes: { available: true, contentStatuses: ['AVAILABLE_FOR_SALE_UNRELEASED_APP'] } }, { attributes: { available: true, contentStatuses: ['TRADER_STATUS_NOT_PROVIDED'] } }, { attributes: { available: true, contentStatuses: ['TRADER_STATUS_NOT_PROVIDED'] } }] };
      const parent = store.get(`${type}/${id}`);
      if (!parent) throw fail(404, 'NOT_FOUND', `${type} ${id}`);
      if (!relation) return { data: parent };
      if (PARENT[relation]) return { data: children(relation === 'items' ? 'reviewSubmissionItems' : relation, PARENT[relation], id) };
      const linked = parent.relationships[relation]?.data;
      if (!linked) throw fail(404, 'NOT_FOUND', relation);
      return { data: store.get(`${linked.type}/${linked.id}`) ?? linked };
    }
    if (relation === 'relationships') { store.get(`${type}/${id}`).relationships[name] = body; return {}; }
    if (method === 'PATCH') {
      const item = store.get(`${type}/${id}`);
      if (takenNames.includes(body.data.attributes?.name)) throw fail(409, 'ENTITY_ERROR.ATTRIBUTE.INVALID.DUPLICATE.DIFFERENT_ACCOUNT', 'The app name you entered is already being used.');
      for (const key of Object.keys(body.data.attributes ?? {})) {
        if (!(key in item.attributes) && !['uploaded', 'sourceFileChecksum', 'submitted'].includes(key)) throw fail(409, 'ENTITY_ERROR.ATTRIBUTE.UNKNOWN', key);
      }
      Object.assign(item.attributes, body.data.attributes);
      Object.assign(item.relationships, body.data.relationships);
      if (type === 'ageRatingDeclarations') info.attributes.appStoreAgeRating = item.attributes.contests === 'FREQUENT' ? 'THIRTEEN_PLUS' : 'FOUR_PLUS';
      return { data: item };
    }
    const made = put(type, { ...body.data.attributes }, body.data.relationships);
    if (type === 'appPriceSchedules') app.relationships.appPriceSchedule = link(made);
    if (type === 'appAvailabilities') app.relationships.appAvailabilityV2 = link(made);
    if (type === 'appStoreReviewDetails') store.get(`appStoreVersions/${body.data.relationships.appStoreVersion.data.id}`).relationships.appStoreReviewDetail = link(made);
    if (type === 'appStoreVersions') {
      made.attributes.appVersionState = 'PREPARE_FOR_SUBMISSION';
      put('appStoreVersionLocalizations', { locale: 'en-US', description: null, keywords: null, promotionalText: null, supportUrl: null, marketingUrl: null }, { appStoreVersion: link(made) });
    }
    if (type === 'appScreenshots') {
      const half = Math.ceil(made.attributes.fileSize / 2);
      made.attributes.uploadOperations = [[0, half], [half, made.attributes.fileSize - half]].map(([offset, length]) => ({
        method: 'PUT', url: `http://127.0.0.1:${server.address().port}/upload/${made.id}/${offset}`, offset, length, requestHeaders: [{ name: 'Content-Type', value: 'image/png' }],
      }));
    }
    return { data: made };
  }

  const server = createServer(async (request, response) => {
    const parts = [];
    for await (const part of request) parts.push(part);
    const raw = Buffer.concat(parts);
    const url = new URL(request.url, 'http://127.0.0.1');
    const send = (status, json) => { response.writeHead(status, { 'content-type': 'application/json' }); response.end(json && JSON.stringify(json)); };
    if (url.pathname.startsWith('/upload/')) {
      assert.equal(request.headers.authorization, undefined, 'the sign-in token stays with the API');
      const [, , id, offset] = url.pathname.split('/');
      uploads.set(id, [...(uploads.get(id) ?? []), [Number(offset), raw]]);
      send(200);
      return;
    }
    const [head, claims, signature] = request.headers.authorization.replace('Bearer ', '').split('.');
    const read = value => JSON.parse(Buffer.from(value, 'base64url'));
    assert.deepEqual(read(head), { alg: 'ES256', kid: KEY_ID, typ: 'JWT' });
    assert.equal(read(claims).iss, ISSUER);
    assert.equal(read(claims).aud, 'appstoreconnect-v1');
    assert.ok(read(claims).exp - read(claims).iat <= 1200, "Apple's limit is 20 minutes");
    assert.ok(verify('sha256', Buffer.from(`${head}.${claims}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url')));
    const body = raw.length ? JSON.parse(raw) : undefined;
    requests.push({ method: request.method, path: url.pathname, body });
    try { send(request.method === 'POST' ? 201 : 200, answer(request.method, url, body)); } catch (error) {
      if (!error.status) throw error;
      send(error.status, { errors: [{ code: error.code, detail: error.detail }] });
    }
  });
  await new Promise(resolve => { server.listen(0, '127.0.0.1', resolve); });
  const lines = [];
  return {
    store, requests, uploads, app, info, build, group, lines,
    all: type => [...store.values()].filter(item => item.type === type),
    writes: () => requests.filter(item => item.method !== 'GET'),
    run: argv => main(argv, env, { base: `http://127.0.0.1:${server.address().port}`, log: line => lines.push(line) }),
    close: () => server.close(),
  };
}

function shotFolder(alpha = false) {
  const dir = mkdtempSync(path.join(HOME, 'shots-'));
  for (const { folder, sizes } of loadPage().screenshots.IOS) {
    mkdirSync(path.join(dir, folder));
    const [width, height] = sizes[0].split('x').map(Number);
    for (const name of ['2-golden-gate', '1-race']) writeFileSync(path.join(dir, folder, `${name}.png`), png(width, height + 0, alpha));
  }
  return dir;
}

test("the texts fit Apple's limits and say nothing about another store", () => {
  const page = loadPage();
  for (const [name, limit] of Object.entries({ name: 30, backupName: 30, subtitle: 30, promotionalText: 170, keywords: 100, description: 4000, reviewNotes: 4000 })) {
    assert.ok(page[name].length > 0 && page[name].length <= limit, `${name}: ${page[name].length} of ${limit}`);
  }
  assert.doesNotMatch(page.description + page.promotionalText + page.keywords, /android|google play|steam|windows/i);
  const words = page.keywords.split(',');
  assert.equal(new Set(words).size, words.length);
  const searched = `${page.name} ${page.subtitle}`.toLowerCase().split(' ');
  assert.deepEqual(words.filter(word => searched.includes(word)), [], 'Apple already searches the name and the subtitle');
});

test('status only reads, and says what is missing', async t => {
  const api = await apple();
  t.after(api.close);
  await api.run(['status']);
  assert.equal(api.writes().length, 0);
  const report = api.lines.join('\n');
  for (const missing of [/^write {2}Name: FogCity \(the page has "Fog City"\)/m, /^write {2}Age rating answers/m, /^write {2}Price: free/m, /^write {2}Countries: all/m, /^write {2}Version 1\.1\.0/m, /App Privacy/]) assert.match(report, missing);
});

test('fill writes the whole page once; a second run writes nothing', async t => {
  const api = await apple();
  t.after(api.close);
  const shots = shotFolder();
  const page = loadPage();
  await api.run(['fill', '--shots', shots]);
  const [version] = api.all('appStoreVersions');
  assert.deepEqual([version.attributes.versionString, version.attributes.platform, version.attributes.releaseType], ['1.1.0', 'IOS', 'AFTER_APPROVAL']);
  const [title] = api.all('appInfoLocalizations');
  assert.deepEqual([title.attributes.name, title.attributes.subtitle], ['FogCity', 'San Francisco racing']);
  assert.equal(api.info.relationships.primarySubcategoryOne.data.id, 'GAMES_RACING');
  assert.equal(api.all('appStoreVersionLocalizations')[0].attributes.description, page.description);
  assert.equal(api.info.attributes.appStoreAgeRating, 'THIRTEEN_PLUS');
  const [review] = api.all('appStoreReviewDetails');
  assert.deepEqual([review.attributes.contactPhone, review.attributes.demoAccountRequired], [PHONE, false]);
  const price = api.writes().find(item => item.path === '/v1/appPriceSchedules').body;
  assert.equal(api.store.get(`appPricePoints/${price.included[0].relationships.appPricePoint.data.id}`).attributes.customerPrice, '0.0');
  const countries = api.writes().find(item => item.path === '/v2/appAvailabilities').body;
  assert.equal(countries.included.length, 3);

  // Every picture arrived whole, with its checksum, in the order of the file names.
  const pictures = api.all('appScreenshots');
  assert.equal(pictures.length, 6);
  for (const picture of pictures) {
    const bytes = Buffer.concat(api.uploads.get(picture.id).sort((a, b) => a[0] - b[0]).map(([, part]) => part));
    assert.equal(createHash('md5').update(bytes).digest('hex'), picture.attributes.sourceFileChecksum);
    assert.equal(picture.attributes.uploaded, true);
  }
  for (const set of api.all('appScreenshotSets')) {
    assert.deepEqual(set.relationships.appScreenshots.data.map(({ id }) => api.store.get(`appScreenshots/${id}`).attributes.fileName), ['1-race.png', '2-golden-gate.png']);
  }

  const before = api.writes().length;
  await api.run(['fill', '--shots', shots]);
  assert.equal(api.writes().length, before);
  assert.ok(api.lines.includes('Everything that the API can set is set.'));
  assert.ok(api.lines.includes('  countries: 2 TRADER_STATUS_NOT_PROVIDED'), 'the countries that Apple holds back are named');

  // What the run prints holds no key, no token and no contact.
  const printed = api.lines.join('\n');
  for (const secret of [PEM.split('\n')[1], 'Bearer', 'eyJ', PHONE, 'ada@example.com']) assert.ok(!printed.includes(secret), secret);
});

test('a taken name gives the backup name', async t => {
  const api = await apple({ takenNames: ['FogCity'] });
  t.after(api.close);
  await api.run(['fill']);
  assert.equal(api.all('appInfoLocalizations')[0].attributes.name, 'FogCity - San Francisco racing');
});

test('a question that page.json does not answer stays open', async t => {
  const api = await apple({ questions: { newQuestion: null } });
  t.after(api.close);
  await api.run(['fill', '--shots', shotFolder()]);
  assert.match(api.lines.join('\n'), /^open {3}Age rating questions without an answer in page\.json \(newQuestion\)/m);
  await assert.rejects(api.run(['submit', '--build', '261223.2200']), /Not sent to App Review\. Still open: Age rating questions/);
  assert.equal(api.all('reviewSubmissions').length, 0);
});

test('a picture with an alpha channel or a wrong size is refused before anything is sent for it', async t => {
  const api = await apple();
  t.after(api.close);
  await assert.rejects(api.run(['fill', '--shots', shotFolder(true)]), /alpha channel/);
  const wrong = shotFolder();
  writeFileSync(path.join(wrong, 'iphone-6.9in', '1-race.png'), png(100, 50));
  await assert.rejects(api.run(['fill', '--shots', wrong]), /1-race\.png is 100x50/);
  assert.equal(api.all('appScreenshots').length, 0);
});

test('submit attaches the build and sends the version once the page is complete', async t => {
  const api = await apple();
  t.after(api.close);
  await assert.rejects(api.run(['submit', '--build', '261223.2200']), /Still open/);
  assert.equal(api.writes().length, 0);
  await api.run(['fill', '--shots', shotFolder()]);
  await assert.rejects(api.run(['submit', '--build', '999.1']), /no IOS build 1\.1\.0 \(999\.1\)/);
  await api.run(['submit', '--build', '261223.2200', '--dry-run']);
  assert.equal(api.all('reviewSubmissions').length, 0);
  await api.run(['submit', '--build', '261223.2200']);
  const [submission] = api.all('reviewSubmissions');
  const [item] = api.all('reviewSubmissionItems');
  const [version] = api.all('appStoreVersions');
  assert.equal(submission.attributes.submitted, true);
  assert.equal(item.relationships.appStoreVersion.data.id, version.id);
  assert.equal(version.relationships.build.data.id, api.build.id);
});

test('testflight gives the build to the group with the public link', async t => {
  const api = await apple();
  t.after(api.close);
  await api.run(['testflight', '--build', '261223.2200']);
  assert.deepEqual(api.group.relationships.builds.data, [{ type: 'builds', id: api.build.id }]);
  assert.equal(api.all('betaAppReviewSubmissions').length, 1);
  assert.equal(api.all('betaBuildLocalizations')[0].attributes.whatsNew, loadPage().testNotes);
});

test("it stops without a key, and talks only to Apple's API", async () => {
  await assert.rejects(main(['status'], {}), /FOG_CITY_ASC_KEY_ID/);
  await assert.rejects(main(['status'], { ...env, FOG_CITY_ASC_KEY_PATH: '/nowhere/key.p8' }), /No API key file at/);
  await assert.rejects(main(['send'], env), /Say what to do/);
  const source = readFileSync(new URL('../../../ios/app-store-page.mjs', import.meta.url), 'utf8');
  assert.deepEqual(source.match(/https:\/\/[\w.]+/g), ['https://api.appstoreconnect.apple.com']);
});
