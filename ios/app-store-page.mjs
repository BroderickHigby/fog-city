#!/usr/bin/env node
// Fill in FogCity's page on the App Store and send a build to App Review, through Apple's App Store
// Connect API. The texts and answers are in app-store/: page.json, description.txt, review-notes.txt.
//
//   node ios/app-store-page.mjs status                      read the page and list what is missing
//   node ios/app-store-page.mjs fill [--shots FOLDER]       write the texts, answers and screenshots
//   node ios/app-store-page.mjs testflight --build NUMBER   give a build to the public TestFlight link
//   node ios/app-store-page.mjs submit --build NUMBER       attach a build and send it to App Review
//
//   --platform IOS|MAC_OS   one page has a version for each (default IOS)
//   --version NUMBER        the version on the page (default: MARKETING_VERSION in project.yml)
//   --shots FOLDER          the screenshots: one folder for each display, named in page.json
//   --dry-run               read only: say what the command would write
//
// It signs in with the same App Store Connect API key as app-store.sh: FOG_CITY_ASC_KEY_ID,
// FOG_CITY_ASC_ISSUER_ID and FOG_CITY_ASC_KEY_PATH (default ~/.appstoreconnect/private_keys). The key
// signs a ten-minute token in this process; neither is ever printed. The review contact is copied from
// the app's TestFlight page and is not printed either.
//
// Apple's API cannot set the App Privacy answers, accept an agreement or set the EU trader status. The
// owner does these in App Store Connect; `status` names them.
import { createHash, createPrivateKey, sign } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APPLE = 'https://api.appstoreconnect.apple.com';
const text = name => readFileSync(path.join(HERE, 'app-store', name), 'utf8').trim();

/** What the page must say: page.json with the two long texts. */
export const loadPage = () => ({ ...JSON.parse(text('page.json')), description: text('description.txt'), reviewNotes: text('review-notes.txt') });
/** The version of the full game's app: project.yml also holds the older Marina app. */
const projectVersion = () => /^ {2}FogCityGame:[\s\S]*?MARKETING_VERSION:\s*"?([\d.]+)/m.exec(readFileSync(path.join(HERE, 'project.yml'), 'utf8'))[1];

/** Something the person must know or do. It is printed without a stack. */
class Stop extends Error {}

class ApiError extends Error {
  constructor(method, url, status, errors) {
    super(`${method} ${url}: ${status} ${errors.map(error => [error.code, error.detail ?? error.title].filter(Boolean).join(': ')).join(' | ')}`);
    this.status = status;
    this.codes = errors.map(error => error.code ?? '');
  }
}

// --- Apple's API ----------------------------------------------------------------------------------

/** A signed-in connection. `write` calls do nothing in a dry run. */
export function connect({ keyId, issuerId, keyPath, base = APPLE }) {
  const key = createPrivateKey(readFileSync(keyPath));
  let token = '';
  let expires = 0;
  const bearer = () => {
    const now = Math.floor(Date.now() / 1000);
    if (now > expires - 60) {
      expires = now + 600;
      const part = value => Buffer.from(JSON.stringify(value)).toString('base64url');
      const claim = `${part({ alg: 'ES256', kid: keyId, typ: 'JWT' })}.${part({ iss: issuerId, iat: now, exp: expires, aud: 'appstoreconnect-v1' })}`;
      token = `${claim}.${sign('sha256', Buffer.from(claim), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
    }
    return token;
  };

  async function call(method, url, body) {
    for (let attempt = 1; ; attempt += 1) {
      const response = await fetch(url.startsWith('http') ? url : base + url, {
        method,
        headers: { authorization: `Bearer ${bearer()}`, ...(body && { 'content-type': 'application/json' }) },
        body: body && JSON.stringify(body),
      });
      // Only a read is sent again after a server error: a write may have gone through.
      if ((response.status === 429 || (response.status >= 500 && method === 'GET')) && attempt < 4) {
        await new Promise(resolve => { setTimeout(resolve, attempt * 2000); });
        continue;
      }
      const raw = await response.text();
      const json = raw ? JSON.parse(raw) : {};
      if (!response.ok) throw new ApiError(method, url.replace(base, ''), response.status, json.errors ?? [{ title: response.statusText }]);
      return json;
    }
  }
  const link = related => Object.fromEntries(Object.entries(related).map(([name, value]) =>
    [name, { data: Array.isArray(value) ? value.map(({ type, id }) => ({ type, id })) : { type: value.type, id: value.id } }]));

  return {
    get: url => call('GET', url),
    /** One resource, or null when Apple has none. */
    async find(url) {
      try { return (await call('GET', url)).data ?? null; } catch (error) {
        if (error.status === 404) return null;
        throw error;
      }
    },
    /** Every page of a list. */
    async list(url) {
      const items = [];
      for (let next = url; next;) {
        const page = await call('GET', next);
        items.push(...page.data);
        next = page.links?.next;
      }
      return items;
    },
    async create(type, attributes, related, { api = 'v1', included } = {}) {
      return (await call('POST', `/${api}/${type}`, { data: { type, attributes, relationships: link(related) }, ...(included && { included }) })).data;
    },
    async change(item, attributes, related) {
      return (await call('PATCH', `/v1/${item.type}/${item.id}`,
        { data: { type: item.type, id: item.id, ...(attributes && { attributes }), ...(related && { relationships: link(related) }) } })).data;
    },
    attach: (item, relation, value, method = 'PATCH') => call(method, `/v1/${item.type}/${item.id}/relationships/${relation}`, { data: link({ value }).value.data }),
  };
}

// --- The page, item by item -----------------------------------------------------------------------
// Each item says if the page already has what page.json wants (`ok`), and holds the write that makes
// it so. `fill` runs the write before it asks for the next item, so a later item reads what it made.

const EDITABLE = new Set(['PREPARE_FOR_SUBMISSION', 'READY_FOR_REVIEW', 'DEVELOPER_REJECTED', 'REJECTED', 'METADATA_REJECTED', 'INVALID_BINARY']);
const stateOf = item => item.attributes.state ?? item.attributes.appVersionState ?? item.attributes.appStoreState;
const editable = items => items.find(item => EDITABLE.has(stateOf(item))) ?? null;

/** An item for the attributes of one resource: it writes only those that differ. */
function attributes(api, label, item, want) {
  const changed = Object.keys(want).filter(name => (item.attributes[name] ?? null) !== want[name]);
  return { label, ok: !changed.length, note: changed.join(', '), write: () => api.change(item, Object.fromEntries(changed.map(name => [name, want[name]]))) };
}

async function findApp(api, page) {
  const apps = await api.list(`/v1/apps?filter[bundleId]=${page.bundleId}&limit=50`);
  const app = apps.find(item => item.attributes.bundleId === page.bundleId);
  if (!app) throw new Stop(`No app with the bundle ID ${page.bundleId} in this App Store Connect account.`);
  return app;
}

async function findVersion(api, app, platform) {
  return editable(await api.list(`/v1/apps/${app.id}/appStoreVersions?filter[platform]=${platform}&limit=50`));
}

/** Set the name; when another app has it, use the backup name. */
async function writeName(api, item, page, log) {
  try {
    await api.change(item, { name: page.name });
  } catch (error) {
    if (!(error instanceof ApiError) || !/DUPLICATE/.test(error.codes.join()) || !page.backupName) throw error;
    log(`  "${page.name}" is taken; using "${page.backupName}"`);
    await api.change(item, { name: page.backupName });
  }
}

/** The age rating questions that Apple leaves out of the count when they are empty (gracRatingClassificationNumber:
 *  the number of a rating from Korea's game board, for a game that has one). */
const OPTIONAL_AGE_QUESTIONS = /^(kidsAgeBand|.*[oO]verride(V2)?|developerAgeRatingInfoUrl|gracRatingClassificationNumber)$/;

function* ageItems(api, declaration, page) {
  const live = declaration.attributes;
  const known = Object.fromEntries(Object.entries(page.ageRating).filter(([name]) => name in live));
  yield attributes(api, 'Age rating answers', declaration, known);
  const open = Object.keys(live).filter(name => live[name] === null && !(name in page.ageRating) && !OPTIONAL_AGE_QUESTIONS.test(name));
  if (open.length) yield { label: 'Age rating questions without an answer in page.json', ok: false, note: open.join(', ') };
}

/** Free in every country: one price of 0 in the base country, from Apple's own price list. */
async function* priceItems(api, app) {
  const schedule = await api.find(`/v1/apps/${app.id}/appPriceSchedule`);
  let price = null;
  if (schedule) {
    const prices = await api.get(`/v1/appPriceSchedules/${schedule.id}/manualPrices?include=appPricePoint&limit=50`);
    price = (prices.included ?? []).find(item => item.type === 'appPricePoints')?.attributes.customerPrice ?? null;
  }
  yield {
    label: 'Price: free', ok: price !== null && Number(price) === 0, note: price === null ? 'no price yet' : `the page has ${price}`,
    async write() {
      const points = await api.list(`/v1/apps/${app.id}/appPricePoints?filter[territory]=USA&limit=200`);
      const free = points.find(item => Number(item.attributes.customerPrice) === 0);
      if (!free) throw new Stop('Apple lists no free price for this app.');
      const local = { type: 'appPrices', id: '${free}' };
      await api.create('appPriceSchedules', undefined, { app, baseTerritory: { type: 'territories', id: 'USA' }, manualPrices: [local] },
        { included: [{ ...local, attributes: { startDate: null }, relationships: { appPricePoint: { data: { type: 'appPricePoints', id: free.id } } } }] });
    },
  };
}

/** Every country that Apple serves, now and later. The answer names the countries that Apple holds back. */
async function* countryItems(api, app, log) {
  const availability = await api.find(`/v1/apps/${app.id}/appAvailabilityV2`);
  yield {
    label: 'Countries: all', ok: Boolean(availability), note: 'not set',
    async write() {
      const territories = await api.list('/v1/territories?limit=200');
      const local = territories.map(({ id }) => ({ type: 'territoryAvailabilities', id: `\${${id}}` }));
      await api.create('appAvailabilities', { availableInNewTerritories: true }, { app, territoryAvailabilities: local }, {
        api: 'v2',
        included: territories.map(({ id }, index) => ({ ...local[index], attributes: { available: true }, relationships: { territory: { data: { type: 'territories', id } } } })),
      });
    },
  };
  if (!availability) return;
  const held = {};
  for (const { attributes: { available, contentStatuses = [] } } of await api.list(`/v2/appAvailabilities/${availability.id}/territoryAvailabilities?limit=200`)) {
    const reason = available ? contentStatuses.join('+') || 'AVAILABLE' : 'NOT_CHOSEN';
    held[reason] = (held[reason] ?? 0) + 1;
  }
  for (const [reason, count] of Object.entries(held)) log(`  countries: ${count} ${reason}`);
}

/** Width x height of a PNG, and whether it has an alpha channel (Apple refuses one). */
function pngFacts(bytes, name) {
  if (bytes.toString('latin1', 1, 4) !== 'PNG') throw new Stop(`${name} is not a PNG`);
  return { size: `${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`, alpha: bytes[25] === 4 || bytes[25] === 6 };
}

function readShots(folder, { folder: name, sizes }) {
  const dir = path.join(folder, name);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter(file => file.endsWith('.png')).sort().map(file => {
    const bytes = readFileSync(path.join(dir, file));
    const { size, alpha } = pngFacts(bytes, file);
    if (!sizes.includes(size)) throw new Stop(`${name}/${file} is ${size}; this display takes ${sizes.join(' or ')}`);
    if (alpha) throw new Stop(`${name}/${file} has an alpha channel, which App Store Connect refuses`);
    return { file, bytes, checksum: createHash('md5').update(bytes).digest('hex') };
  });
}

/** Reserve a picture, send its parts to the addresses Apple gives, and confirm it with its checksum. */
async function sendShot(api, set, shot) {
  const made = await api.create('appScreenshots', { fileName: shot.file, fileSize: shot.bytes.length }, { appScreenshotSet: set });
  for (const part of made.attributes.uploadOperations) {
    const response = await fetch(part.url, {
      method: part.method,
      headers: Object.fromEntries(part.requestHeaders.map(({ name, value }) => [name, value])),
      body: shot.bytes.subarray(part.offset, part.offset + part.length),
    });
    if (!response.ok) throw new Error(`Apple did not take ${shot.file}: ${response.status}`);
  }
  await api.change(made, { uploaded: true, sourceFileChecksum: shot.checksum });
  return made;
}

async function* shotItems(api, localization, page, platform, folder) {
  const sets = await api.list(`/v1/appStoreVersionLocalizations/${localization.id}/appScreenshotSets?limit=50`);
  for (const display of page.screenshots[platform]) {
    const label = `Screenshots ${display.folder}`;
    const set = sets.find(item => item.attributes.screenshotDisplayType === display.type);
    const live = set ? await api.list(`/v1/appScreenshotSets/${set.id}/appScreenshots?limit=50`) : [];
    if (!folder) { yield { label, ok: live.length > 0, note: 'none yet; give --shots FOLDER' }; continue; }
    const shots = readShots(folder, display);
    if (!shots.length) { yield { label, ok: live.length > 0, note: `no pictures in ${display.folder}` }; continue; }
    const same = live.length === shots.length && live.every((item, index) => item.attributes.sourceFileChecksum === shots[index].checksum);
    if (live.length && !same) { yield { label, ok: false, note: `the page has ${live.length} other pictures; remove them in App Store Connect first` }; continue; }
    yield {
      label, ok: same, note: `${shots.length} pictures`,
      async write() {
        const target = set ?? await api.create('appScreenshotSets', { screenshotDisplayType: display.type }, { appStoreVersionLocalization: localization });
        const sent = [];
        for (const shot of shots) sent.push(await sendShot(api, target, shot));
        await api.attach(target, 'appScreenshots', sent);
      },
    };
  }
}

/** The person App Review can call: the page's own contact, or the one on the TestFlight page. */
const CONTACT = ['contactFirstName', 'contactLastName', 'contactPhone', 'contactEmail'];

async function* reviewItems(api, app, version, page) {
  const detail = await api.find(`/v1/appStoreVersions/${version.id}/appStoreReviewDetail`);
  const beta = await api.find(`/v1/apps/${app.id}/betaAppReviewDetail`);
  const contact = Object.fromEntries(CONTACT.map(name => [name, detail?.attributes[name] || beta?.attributes[name] || null]));
  const missing = CONTACT.filter(name => !contact[name]);
  const want = { ...Object.fromEntries(Object.entries(contact).filter(([, value]) => value)), demoAccountRequired: false, notes: page.reviewNotes };
  yield detail ? attributes(api, 'Review contact and notes', detail, want)
    : { label: 'Review contact and notes', ok: false, note: 'not set', write: () => api.create('appStoreReviewDetails', want, { appStoreVersion: version }) };
  if (missing.length) yield { label: 'Review contact', ok: false, owner: true, note: `App Store Connect needs ${missing.join(', ')} (App Review Information)` };
}

export async function* pageItems(api, page, { platform, version: number, shots, log }) {
  const app = await findApp(api, page);
  log(`App record: "${app.attributes.name}", Apple ID ${app.id}`);
  yield attributes(api, 'Third-party content', app, { contentRightsDeclaration: page.contentRights });

  const info = editable(await api.list(`/v1/apps/${app.id}/appInfos?limit=10`));
  if (!info) throw new Stop('The app information is locked: a version is in review or on sale and no new version is open.');
  const infoText = (await api.list(`/v1/appInfos/${info.id}/appInfoLocalizations?limit=50`)).find(item => item.attributes.locale === page.locale);
  if (!infoText) throw new Stop(`The page has no ${page.locale} text. Add this language in App Store Connect.`);
  yield { label: `Name: ${page.name}`, ok: [page.name, page.backupName].includes(infoText.attributes.name), note: `the page has "${infoText.attributes.name}"`, write: () => writeName(api, infoText, page, log) };
  yield attributes(api, 'Subtitle and privacy addresses', infoText, { subtitle: page.subtitle, privacyPolicyUrl: page.privacyPolicyUrl, privacyChoicesUrl: page.privacyChoicesUrl });

  const categories = {};
  for (const [name, id] of Object.entries(page.categories)) {
    if ((await api.find(`/v1/appInfos/${info.id}/${name}`))?.id !== id) categories[name] = { type: 'appCategories', id };
  }
  yield { label: 'Categories', ok: !Object.keys(categories).length, note: Object.values(categories).map(({ id }) => id).join(', '), write: () => api.change(info, undefined, categories) };

  yield* ageItems(api, await api.find(`/v1/appInfos/${info.id}/ageRatingDeclaration`), page);
  const rating = (await api.find(`/v1/appInfos/${info.id}`)).attributes.appStoreAgeRating ?? null;
  yield { label: `Age rating ${page.expectedAgeRating}`, ok: rating === page.expectedAgeRating, note: `Apple shows ${rating}` };

  yield* priceItems(api, app);
  yield* countryItems(api, app, log);

  let version = await findVersion(api, app, platform);
  const versionWant = { versionString: number, copyright: page.copyright, releaseType: page.releaseType };
  yield version ? attributes(api, `Version ${number} (${platform})`, version, versionWant)
    : { label: `Version ${number} (${platform})`, ok: false, note: 'not made yet', write: async () => { version = await api.create('appStoreVersions', { platform, ...versionWant }, { app }); } };
  if (!version) { yield { label: 'Texts, screenshots and review notes', ok: false, note: 'after the version is made' }; return; }

  const localization = (await api.list(`/v1/appStoreVersions/${version.id}/appStoreVersionLocalizations?limit=50`)).find(item => item.attributes.locale === page.locale);
  if (!localization) throw new Stop(`Version ${number} has no ${page.locale} text. Add this language in App Store Connect.`);
  const { description, keywords, promotionalText, supportUrl, marketingUrl } = page;
  yield attributes(api, 'Description, keywords and links', localization, { description, keywords, promotionalText, supportUrl, marketingUrl });
  yield* shotItems(api, localization, page, platform, shots);
  yield* reviewItems(api, app, version, page);
}

const OWNER_STEPS = [
  'App Privacy: enter and publish the answers of docs/app-store-privacy.md (App Store Connect, App Privacy).',
  'Agreements, and the EU trader status (App Store Connect, Business), when Apple asks for them.',
];

/** Read every item; in `fill`, write the ones that differ. Returns the labels that are still open. */
async function walk(api, page, options, writes) {
  const open = [];
  for await (const item of pageItems(api, page, options)) {
    if (item.ok) { options.log(`ok     ${item.label}`); continue; }
    if (item.write && writes) {
      await item.write();
      options.log(`wrote  ${item.label}`);
      continue;
    }
    open.push(item.label);
    options.log(`${item.owner ? 'owner ' : item.write ? 'write ' : 'open  '} ${item.label}${item.note ? ` (${item.note})` : ''}`);
  }
  return open;
}

// --- Builds ---------------------------------------------------------------------------------------

async function findBuild(api, app, { platform, version, build }) {
  const query = `filter[app]=${app.id}&filter[version]=${build}&filter[preReleaseVersion.version]=${version}&filter[preReleaseVersion.platform]=${platform}`;
  const [found] = await api.list(`/v1/builds?${query}&limit=10`);
  if (!found) throw new Stop(`App Store Connect has no ${platform} build ${version} (${build}) yet. After an upload it needs 5 to 30 minutes.`);
  const { processingState, expired } = found.attributes;
  if (processingState !== 'VALID') throw new Stop(`Build ${build} is not ready: Apple says ${processingState}.`);
  if (expired) throw new Stop(`Build ${build} has expired.`);
  return found;
}

/** Give a build to the group behind the public TestFlight link; Apple reviews it for testers. */
async function toTestFlight(api, page, options, dry) {
  const app = await findApp(api, page);
  const build = await findBuild(api, app, options);
  const groups = (await api.list(`/v1/apps/${app.id}/betaGroups?limit=50`)).filter(item => item.attributes.publicLinkEnabled);
  if (!groups.length) throw new Stop('No TestFlight group has a public link.');
  const names = groups.map(item => `"${item.attributes.name}"`).join(', ');
  if (dry) { options.log(`Would give build ${options.build} to ${names} and send it to Beta App Review.`); return; }
  const notes = (await api.list(`/v1/builds/${build.id}/betaBuildLocalizations?limit=50`)).find(item => item.attributes.locale === page.locale);
  const whatsNew = page.testNotes;
  if (notes) await api.change(notes, { whatsNew });
  else await api.create('betaBuildLocalizations', { locale: page.locale, whatsNew }, { build });
  for (const group of groups) await api.attach(group, 'builds', [build], 'POST');
  const state = (await api.find(`/v1/builds/${build.id}/buildBetaDetail`))?.attributes.externalBuildState;
  if (state === 'READY_FOR_BETA_SUBMISSION') await api.create('betaAppReviewSubmissions', undefined, { build });
  options.log(`Build ${options.build} goes to ${names}. TestFlight state before the review request: ${state}`);
}

/** Attach the build and send the version to App Review. It stops while anything on the page is open. */
async function toReview(api, page, options, dry) {
  const open = await walk(api, page, options, false);
  if (open.length) throw new Stop(`Not sent to App Review. Still open: ${open.join('; ')}`);
  const app = await findApp(api, page);
  const build = await findBuild(api, app, options);
  const version = await findVersion(api, app, options.platform);
  if (dry) { options.log(`Would attach build ${options.build} to version ${options.version} and send it to App Review.`); return; }
  await api.attach(version, 'build', build);
  const drafts = await api.list(`/v1/reviewSubmissions?filter[app]=${app.id}&filter[platform]=${options.platform}&filter[state]=READY_FOR_REVIEW&limit=10`);
  const submission = drafts[0] ?? await api.create('reviewSubmissions', { platform: options.platform }, { app });
  if (!(await api.list(`/v1/reviewSubmissions/${submission.id}/items?limit=50`)).length) {
    await api.create('reviewSubmissionItems', undefined, { reviewSubmission: submission, appStoreVersion: version });
  }
  await api.change(submission, { submitted: true });
  options.log(`Sent to App Review: version ${options.version}, build ${options.build}. Release: ${page.releaseType}.`);
}

// --- Command line ---------------------------------------------------------------------------------

function signIn(env) {
  const { FOG_CITY_ASC_KEY_ID: keyId = '', FOG_CITY_ASC_ISSUER_ID: issuerId = '' } = env;
  if (!/^[A-Z0-9]{10}$/.test(keyId)) throw new Stop('Set FOG_CITY_ASC_KEY_ID to the 10-character key ID from App Store Connect.');
  if (!/^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(issuerId)) throw new Stop('Set FOG_CITY_ASC_ISSUER_ID to the issuer ID (a UUID) from App Store Connect.');
  const keyPath = env.FOG_CITY_ASC_KEY_PATH || path.join(homedir(), `.appstoreconnect/private_keys/AuthKey_${keyId}.p8`);
  if (!existsSync(keyPath)) throw new Stop(`No API key file at ${keyPath}`);
  return { keyId, issuerId, keyPath };
}

export async function main(argv, env = process.env, { log = console.log, base } = {}) {
  const { values, positionals: [command] } = parseArgs({
    args: argv, allowPositionals: true,
    options: { platform: { type: 'string', default: 'IOS' }, version: { type: 'string', default: projectVersion() }, build: { type: 'string' }, shots: { type: 'string' }, 'dry-run': { type: 'boolean', default: false } },
  });
  if (!['status', 'fill', 'testflight', 'submit'].includes(command)) throw new Stop('Say what to do: status, fill, testflight or submit (see the top of ios/app-store-page.mjs).');
  if (!['IOS', 'MAC_OS'].includes(values.platform)) throw new Stop('--platform is IOS or MAC_OS.');
  if (['testflight', 'submit'].includes(command) && !values.build) throw new Stop('Give the build number: --build NUMBER.');
  const page = loadPage();
  const api = connect({ ...signIn(env), base });
  const options = { ...values, log };
  const dry = values['dry-run'];
  if (command === 'testflight') return toTestFlight(api, page, options, dry);
  if (command === 'submit') return toReview(api, page, options, dry);
  const open = await walk(api, page, options, command === 'fill' && !dry);
  log(open.length ? `Open: ${open.length}` : 'Everything that the API can set is set.');
  for (const step of OWNER_STEPS) log(`owner  ${step}`);
  return undefined;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error instanceof Stop || error instanceof ApiError ? error.message : error);
    process.exitCode = 1;
  });
}
