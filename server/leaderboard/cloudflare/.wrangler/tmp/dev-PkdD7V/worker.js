var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// ../courses.mjs
var COURSES = Object.freeze({
  north: Object.freeze({ name: "Ferry Building to the Marina", floorMs: 45e3 }),
  wharf: Object.freeze({ name: "Fisherman's Wharf sprint", floorMs: 25e3 }),
  ggp: Object.freeze({ name: "Golden Gate Park loop", floorMs: 6e4 }),
  alamo: Object.freeze({ name: "Alamo Square and the Panhandle", floorMs: 25e3 }),
  // (2.22 km, 31.7 s at 70 m/s. The game's course of this id is not on GitHub yet: the length is the owner's figure)
  opening: Object.freeze({ name: "Opening race", floorMs: 3e4 })
});
var MAX_TIME_MS = 30 * 6e4;

// ../consent.mjs
var CONSENT_TEXTS = Object.freeze({
  "2026-11-30": "Send me occasional Fog City update emails. I can unsubscribe at any time with the link in each email, and delete my data from this menu."
});

// ../daily.mjs
var DAILY_TIME_ZONE = "America/Los_Angeles";
var DAILY_GRACE_MS = 10 * 6e4;
var DAILY_DATA_VERSION = 1;
var DAILY_TOP = 20;
var HISTORY_DAYS = 30;
var FARE_BASE_CENTS = 1250;
var FARE_CENTS_PER_METRE = 1.25;
var LONGEST_RIDE_M = 3e3;
var BEST_FARE_CENTS = FARE_BASE_CENTS + Math.round(LONGEST_RIDE_M * FARE_CENTS_PER_METRE);
var TOP_MULTIPLIER = 4;
var MOST_FARES = 12;
var FIRST_PLACE_CENTS = 5e4;
var PART_CEILINGS = Object.freeze({
  fares: MOST_FARES * BEST_FARE_CENTS * TOP_MULTIPLIER,
  race: FIRST_PLACE_CENTS
});
var DAILY_CEILING_CENTS = Object.values(PART_CEILINGS).reduce((sum, cents) => sum + cents, 0);
var TOP_SPEED_MPS = 70;
var SHORTEST_RIDE_M = 240;
var CURB_HOLD_MS = 1e3;
var FEWEST_FARES = 1;
var SHORTEST_RACE_MS = Math.min(...Object.values(COURSES).map((course) => course.floorMs));
var SHORTEST_FARE_MS = Math.ceil(SHORTEST_RIDE_M / TOP_SPEED_MPS * 1e3) + 2 * CURB_HOLD_MS;
var DAILY_MIN_SHIFT_MS = FEWEST_FARES * SHORTEST_FARE_MS + SHORTEST_RACE_MS;
var SF_DATE = new Intl.DateTimeFormat("en-US", { timeZone: DAILY_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
var DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
var utcDay = /* @__PURE__ */ __name((y, m, d) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10), "utcDay");
function dayOf(ms) {
  const part = Object.fromEntries(SF_DATE.formatToParts(ms).map((p) => [p.type, p.value]));
  return `${part.year}-${part.month}-${part.day}`;
}
__name(dayOf, "dayOf");
function isDay(text) {
  const m = typeof text === "string" && DAY.exec(text);
  return Boolean(m) && utcDay(+m[1], +m[2], +m[3]) === text;
}
__name(isDay, "isDay");
function addDays(day, n) {
  const [, y, m, d] = DAY.exec(day);
  return utcDay(+y, +m, +d + n);
}
__name(addDays, "addDays");
function dayStart(day) {
  const [, y, m, d] = DAY.exec(day);
  for (const hoursBehind of [7, 8]) {
    const t = Date.UTC(+y, +m - 1, +d, hoursBehind);
    if (dayOf(t) === day && dayOf(t - 1) !== day) return t;
  }
  throw Error("No midnight found for " + day);
}
__name(dayStart, "dayStart");
var dayEnd = /* @__PURE__ */ __name((day) => dayStart(addDays(day, 1)), "dayEnd");
var dailyRunKey = /* @__PURE__ */ __name((day) => "daily:" + day, "dailyRunKey");
function totalProblem(totalCents, parts) {
  if (!Number.isSafeInteger(totalCents) || totalCents < 0) return ["bad_total", "The total is not a whole number of cents, zero or more."];
  if (totalCents > DAILY_CEILING_CENTS) return ["over_ceiling", "That total is more than a shift can earn."];
  const names = Object.keys(PART_CEILINGS);
  if (!parts || typeof parts !== "object" || Array.isArray(parts) || Object.keys(parts).length !== names.length || !names.every((name) => Object.hasOwn(parts, name) && Number.isSafeInteger(parts[name]) && parts[name] >= 0))
    return ["bad_parts", "Send the parts " + names.join(" and ") + " as whole cents, zero or more."];
  if (names.some((name) => parts[name] > PART_CEILINGS[name])) return ["over_ceiling", "One part is more than a shift can earn."];
  if (names.reduce((sum, name) => sum + parts[name], 0) !== totalCents) return ["bad_parts", "The parts do not add up to the total."];
  return null;
}
__name(totalProblem, "totalProblem");
var cleanParts = /* @__PURE__ */ __name((parts) => Object.fromEntries(Object.keys(PART_CEILINGS).map((name) => [name, parts[name]])), "cleanParts");
function countStreak(days, today, from = null) {
  let streak = from?.streak ?? 0, expect = from?.expect ?? today;
  for (const day of days) {
    if (streak === 0 && expect === today && day === addDays(today, -1)) expect = day;
    if (day !== expect) return { streak, open: false, expect };
    streak++;
    expect = addDays(day, -1);
  }
  return { streak, open: true, expect };
}
__name(countStreak, "countStreak");

// ../names.mjs
import { randomInt } from "node:crypto";
var PREFIXES = [
  "FogRunner",
  "BayDrifter",
  "HillClimber",
  "PierRacer",
  "MarinaDash",
  "CableSprinter",
  "WharfRocket",
  "GoldenGlider",
  "MissionMover",
  "EmbarcaderoAce",
  "PresidioPilot",
  "SunsetSlider"
];
function friendlyName(pick = randomInt) {
  for (; ; ) {
    const name = PREFIXES[pick(PREFIXES.length)] + "-" + String(pick(1e4)).padStart(4, "0");
    if (!isProfane(name)) return name;
  }
}
__name(friendlyName, "friendlyName");
var NAME_RULE = /^[A-Za-z0-9][A-Za-z0-9_-]{2,19}$/;
var nameKey = /* @__PURE__ */ __name((name) => name.toLowerCase().replace(/[_-]/g, ""), "nameKey");
var BLOCKED = [
  "fuck",
  "shit",
  "cunt",
  "bitch",
  "dick",
  "cock",
  "pussy",
  "whore",
  "slut",
  "nazi",
  "fag",
  "nigg",
  "retard",
  "rape",
  "twat",
  "wank",
  "bastard",
  "asshole",
  "kike",
  "spic",
  "chink",
  "tranny",
  "porn",
  "hitler",
  "kkk"
];
var SWAPS = { 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", 8: "b", 9: "g", "@": "a", $: "s", "!": "i" };
var fold = /* @__PURE__ */ __name((text) => text.toLowerCase().split("").map((c) => SWAPS[c] ?? c).join("").replace(/[^a-z]/g, ""), "fold");
var collapse = /* @__PURE__ */ __name((text) => text.replace(/(.)\1+/g, "$1"), "collapse");
function isProfane(name) {
  const plain = fold(name), short = collapse(plain);
  return BLOCKED.some((word) => plain.includes(word) || collapse(word).length >= 3 && short.includes(collapse(word)));
}
__name(isProfane, "isProfane");
function nameProblem(name) {
  if (typeof name !== "string" || !NAME_RULE.test(name)) return "Use 3 to 20 letters, digits, - or _, starting with a letter or digit.";
  if (isProfane(name)) return "Pick a different name.";
  return null;
}
__name(nameProblem, "nameProblem");

// ../rate-limit.mjs
var DEFAULT_RATES = Object.freeze({
  ip: { limit: 120, windowMs: 6e4 },
  // any request, per client IP
  player: { limit: 60, windowMs: 6e4 },
  // any signed-in request, per player
  create: { limit: 10, windowMs: 60 * 6e4 },
  // new players, per IP
  email: { limit: 5, windowMs: 60 * 6e4 },
  // email sign-ups, per player
  emailLink: { limit: 20, windowMs: 60 * 6e4 },
  // confirm and unsubscribe links, per IP
  dailyRun: { limit: 60, windowMs: 10 * 6e4 }
  // daily shift starts, per player
});
function createRateLimiter(rules, now = Date.now) {
  const windows = /* @__PURE__ */ new Map();
  let sweptAt = now();
  return {
    /** null when allowed, else the seconds to wait. */
    hit(bucket, key) {
      const rule = rules[bucket];
      if (!rule) throw Error("No rate rule: " + bucket);
      const t = now();
      if (t - sweptAt > 6e4) {
        for (const [k, w2] of windows) if (w2.until <= t) windows.delete(k);
        sweptAt = t;
      }
      const id = bucket + ":" + key;
      let w = windows.get(id);
      if (!w || w.until <= t) {
        w = { until: t + rule.windowMs, count: 0 };
        windows.set(id, w);
      }
      w.count++;
      return w.count > rule.limit ? Math.ceil((w.until - t) / 1e3) : null;
    },
    size: /* @__PURE__ */ __name(() => windows.size, "size")
  };
}
__name(createRateLimiter, "createRateLimiter");
function addressKey(address) {
  const a = String(address ?? "").trim().toLowerCase().replace(/^\[|\]$/g, "").replace(/%.*$/, "");
  if (!a) return "unknown";
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(a);
  if (mapped) return mapped[1];
  if (!a.includes(":")) return a;
  const [head, tail] = a.split("::");
  const first = head ? head.split(":") : [], last = tail ? tail.split(":") : [];
  const width = first.length + last.length + (/\./.test(last.at(-1) ?? first.at(-1) ?? "") ? 1 : 0);
  const groups = tail === void 0 ? first : [...first, ...Array(Math.max(0, 8 - width)).fill("0"), ...last];
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":") + "::/64";
}
__name(addressKey, "addressKey");

// ../tokens.mjs
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
var randomId = /* @__PURE__ */ __name((bytes = 16) => randomBytes(bytes).toString("base64url"), "randomId");
var sha256 = /* @__PURE__ */ __name((text) => createHash("sha256").update(text).digest("hex"), "sha256");
function sameText(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}
__name(sameText, "sameText");
function signRun(secret, run) {
  const body = Buffer.from(JSON.stringify({ r: run.id, p: run.playerId, c: run.courseId, i: run.issuedAt })).toString("base64url");
  return body + "." + createHmac("sha256", secret).update(body).digest("base64url");
}
__name(signRun, "signRun");
function readRun(secret, token) {
  if (typeof token !== "string" || token.length > 512) return null;
  const [body, mac, extra] = token.split(".");
  if (!body || !mac || extra !== void 0) return null;
  if (!sameText(mac, createHmac("sha256", secret).update(body).digest("base64url"))) return null;
  try {
    const { r, p, c, i } = JSON.parse(Buffer.from(body, "base64url").toString());
    if (typeof r !== "string" || typeof p !== "string" || typeof c !== "string" || !Number.isInteger(i)) return null;
    return { id: r, playerId: p, courseId: c, issuedAt: i };
  } catch {
    return null;
  }
}
__name(readRun, "readRun");

// ../app.mjs
var MAX_BODY = 4096;
var TOP = 20;
var HISTORY_PAGE = 64;
var DAILY_RUN = dailyRunKey("");
var EMAIL_IN_TEXT = /[^\s@<>()",;:]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
var EMAIL = /^[^\s@<>()",;:]{1,64}@[A-Za-z0-9.-]{1,253}\.[A-Za-z]{2,63}$/;
var LOOPBACK = /* @__PURE__ */ new Set(["127.0.0.1", "localhost", "[::1]"]);
var HttpError = class extends Error {
  static {
    __name(this, "HttpError");
  }
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
};
var fail = /* @__PURE__ */ __name((status, code, message, extra) => {
  throw new HttpError(status, code, message, extra);
}, "fail");
function maskEmail(email) {
  const [user, domain] = email.split("@");
  return user.slice(0, 1) + "***@" + domain;
}
__name(maskEmail, "maskEmail");
var escapeHtml = /* @__PURE__ */ __name((s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]), "escapeHtml");
function createApp({ store, mailer, config, now = Date.now, log = console.error, limiter = null }) {
  const limits = createRateLimiter(config.rates, now);
  limiter ??= limits;
  const origins = new Set(config.origins);
  function logError(error) {
    let text = String(error?.stack ?? error).replace(EMAIL_IN_TEXT, "[email]");
    if (config.secret) text = text.replaceAll(config.secret, "[secret]");
    log("leaderboard: request failed: " + text);
  }
  __name(logError, "logError");
  function originAllowed(origin) {
    if (!origin) return true;
    if (origins.has(origin)) return true;
    try {
      return LOOPBACK.has(new URL(origin).hostname);
    } catch {
      return false;
    }
  }
  __name(originAllowed, "originAllowed");
  function clientIp(req) {
    const h = config.clientIpHeader && req.headers[config.clientIpHeader];
    if (typeof h === "string" && h) return addressKey(h.split(",").at(-1));
    return addressKey(req.socket.remoteAddress);
  }
  __name(clientIp, "clientIp");
  async function limit(bucket, key) {
    const wait = await limiter.hit(bucket, key);
    if (wait !== null) fail(429, "rate_limited", "Too many requests. Try again soon.", { retryAfter: wait });
  }
  __name(limit, "limit");
  async function readBody(req, kind = "json") {
    const type = String(req.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
    if (Number(req.headers["content-length"]) > MAX_BODY) fail(413, "too_large", "Request body is too large.");
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > MAX_BODY) fail(413, "too_large", "Request body is too large.");
      chunks.push(chunk);
    }
    const text = Buffer.concat(chunks).toString("utf8");
    if (kind === "form") return new URLSearchParams(text);
    if (type !== "application/json") fail(415, "json_only", "Send application/json.");
    try {
      const body = JSON.parse(text);
      if (!body || typeof body !== "object" || Array.isArray(body)) throw Error();
      return body;
    } catch {
      return fail(400, "bad_json", "The body is not a JSON object.");
    }
  }
  __name(readBody, "readBody");
  async function auth(req) {
    const m = /^Bearer ([A-Za-z0-9_-]{10,64})\.([A-Za-z0-9_-]{20,128})$/.exec(String(req.headers.authorization ?? ""));
    if (!m) fail(401, "unauthorized", "Sign-in token missing or malformed.");
    const player = await store.getPlayer(m[1]);
    if (!player || !sameText(player.secretHash, sha256(m[2]))) fail(401, "unauthorized", "Unknown player.");
    await limit("player", player.id);
    return player;
  }
  __name(auth, "auth");
  const course = /* @__PURE__ */ __name((id) => typeof id === "string" && Object.hasOwn(COURSES, id) ? COURSES[id] : fail(404, "unknown_course", "Unknown course."), "course");
  const dayParam = /* @__PURE__ */ __name((day) => isDay(day) ? day : fail(404, "unknown_day", "A day is written YYYY-MM-DD."), "dayParam");
  const dailyView = /* @__PURE__ */ __name((best) => ({ totalCents: best.totalCents, parts: best.parts, at: best.at }), "dailyView");
  async function sendConfirm(email, confirmToken, unsubscribeToken) {
    const confirm = `${config.publicUrl}/email/confirm?token=${confirmToken}`;
    const unsubscribe = `${config.publicUrl}/email/unsubscribe?token=${unsubscribeToken}`;
    await mailer.send({
      to: email,
      subject: "Confirm Fog City update emails",
      text: `Someone (we hope you) asked for Fog City update emails at this address.

Confirm: ${confirm}

If this was not you, ignore this email and nothing more will arrive.
Unsubscribe at any time: ${unsubscribe}
`,
      headers: { "List-Unsubscribe": `<${unsubscribe}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" }
    });
  }
  __name(sendConfirm, "sendConfirm");
  async function newPlayer() {
    const secret = randomId(32);
    for (let i = 0; i < 20; i++) {
      const name = friendlyName();
      const player = { id: randomId(16), name, nameKey: nameKey(name), secretHash: sha256(secret), createdAt: now() };
      try {
        await store.createPlayer(player);
        return { id: player.id, name, token: player.id + "." + secret };
      } catch (e) {
        if (e.code !== "name_taken") throw e;
      }
    }
    return fail(503, "busy", "Could not pick a free name. Try again.");
  }
  __name(newPlayer, "newPlayer");
  async function profile(player) {
    const e = await store.getEmail(player.id);
    return {
      id: player.id,
      name: player.name,
      email: e && { address: maskEmail(e.email), status: e.status, consentVersion: e.consentVersion, consentAt: e.consentAt }
    };
  }
  __name(profile, "profile");
  function page(res, status, title, body) {
    res.writeHead(status, {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "content-security-policy": "default-src 'none'; form-action 'self'; base-uri 'none'",
      "referrer-policy": "no-referrer"
    });
    res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(title)}</title><h1>${escapeHtml(title)}</h1>${body}`);
  }
  __name(page, "page");
  async function route(req, res, url, ip) {
    const parts = url.pathname.split("/").filter(Boolean);
    const at = /* @__PURE__ */ __name((method, ...path) => req.method === method && parts.length === path.length && path.every((p, i) => p === "*" || p === parts[i]), "at");
    if (at("GET", "health")) return { ok: true };
    if (at("POST", "players")) {
      await limit("create", ip);
      return [201, await newPlayer()];
    }
    if (at("GET", "players", "me")) return profile(await auth(req));
    if (at("PATCH", "players", "me")) {
      const player = await auth(req);
      const { name } = await readBody(req);
      const problem = nameProblem(name);
      if (problem) fail(422, "bad_name", problem);
      if (name === player.name) return profile(player);
      try {
        await store.renamePlayer(player.id, name, nameKey(name));
      } catch (e) {
        if (e.code === "name_taken") fail(409, "name_taken", "That name is taken.");
        throw e;
      }
      return profile({ ...player, name });
    }
    if (at("DELETE", "players", "me")) {
      const player = await auth(req);
      await store.deletePlayer(player.id);
      return { deleted: true };
    }
    if (at("GET", "players", "me", "history")) {
      const player = await auth(req);
      const today = dayOf(now()), first = addDays(today, 1 - HISTORY_DAYS);
      const days = [];
      let count = null, before = addDays(today, 1);
      for (; ; ) {
        const page2 = await store.dailyHistory(player.id, before, HISTORY_PAGE);
        for (const best of page2) if (best.day >= first) days.push({ day: best.day, best: dailyView(best), ...await store.dailyRankOf(best) });
        count = countStreak(page2.map((best) => best.day), today, count);
        if (!count.open || page2.length < HISTORY_PAGE) break;
        before = page2.at(-1).day;
      }
      return { today, streak: count.streak, days };
    }
    if (at("PUT", "players", "me", "email")) {
      const player = await auth(req);
      if (!mailer) fail(503, "email_off", "Update emails are not available yet.");
      await limit("email", player.id);
      const { email, consent, consentVersion, consentText } = await readBody(req);
      if (consent !== true) fail(422, "no_consent", "Tick the consent box to get update emails.");
      if (typeof consentVersion !== "string" || !Object.hasOwn(CONSENT_TEXTS, consentVersion))
        fail(422, "bad_consent", "Unknown consent version. Reload the game.");
      if (consentText !== CONSENT_TEXTS[consentVersion]) fail(422, "bad_consent", "The consent text does not match. Reload the game.");
      if (typeof email !== "string" || email.length > 254 || !EMAIL.test(email.trim())) fail(422, "bad_email", "That email address does not look right.");
      const address = email.trim().replace(/@(.*)$/, (_, d) => "@" + d.toLowerCase());
      const confirmToken = randomId(24), unsubscribeToken = randomId(24);
      await store.putEmail({
        playerId: player.id,
        email: address,
        status: "pending",
        consentAt: now(),
        consentVersion,
        confirmHash: sha256(confirmToken),
        unsubscribeHash: sha256(unsubscribeToken),
        confirmedAt: null
      });
      await sendConfirm(address, confirmToken, unsubscribeToken);
      return [202, await profile(player)];
    }
    if (at("DELETE", "players", "me", "email")) {
      const player = await auth(req);
      return { deleted: await store.deleteEmail(player.id) };
    }
    if (at("POST", "runs")) {
      const player = await auth(req);
      const { courseId } = await readBody(req);
      course(courseId);
      const run = { id: randomId(16), playerId: player.id, courseId, issuedAt: now() };
      await store.issueRun(run);
      return [201, { runToken: signRun(config.secret, run), issuedAt: run.issuedAt }];
    }
    if (at("POST", "runs", "finish")) {
      const player = await auth(req);
      const { runToken, courseId, timeMs } = await readBody(req);
      const c = course(courseId);
      if (!Number.isInteger(timeMs) || timeMs <= 0 || timeMs > MAX_TIME_MS) fail(422, "bad_time", "The time is not a whole number of milliseconds in range.");
      const run = readRun(config.secret, runToken);
      if (!run || run.playerId !== player.id || run.courseId !== courseId) fail(400, "bad_token", "The run token is not valid for this race.");
      const t = now();
      if (t - run.issuedAt > config.runMaxAgeMs) fail(400, "token_expired", "The run token has expired.");
      if (!await store.claimRun(run.id, t)) fail(409, "token_used", "This run was already submitted.");
      if (timeMs < c.floorMs) fail(422, "too_fast", "That time is faster than the course allows.");
      if (timeMs > t - run.issuedAt + config.clockSlackMs) fail(422, "too_fast", "That time is shorter than the race took.");
      const { improved, best } = await store.saveBest({ playerId: player.id, courseId, ms: timeMs, at: t });
      return { accepted: true, timeMs, improved, best: { ms: best.ms, at: best.at }, ...await store.rankOf(courseId, best.ms) };
    }
    if (at("GET", "courses", "*", "top")) {
      course(parts[1]);
      return { courseId: parts[1], entries: await store.top(parts[1], TOP) };
    }
    if (at("GET", "courses", "*", "me")) {
      const player = await auth(req);
      course(parts[1]);
      const best = await store.getBest(player.id, parts[1]);
      return { courseId: parts[1], best: best && { ms: best.ms, at: best.at }, ...best ? await store.rankOf(parts[1], best.ms) : { rank: null, of: null } };
    }
    if (at("GET", "daily")) {
      const day = dayOf(now());
      return { day, dataVersion: DAILY_DATA_VERSION, endsAt: dayEnd(day) };
    }
    if (at("POST", "daily", "runs")) {
      const player = await auth(req);
      await limit("dailyRun", player.id);
      const { day } = await readBody(req);
      const t = now();
      if (day !== dayOf(t)) fail(422, "wrong_day", "That is not the day of the shift now. GET /daily names it.");
      const run = { id: randomId(16), playerId: player.id, courseId: dailyRunKey(day), issuedAt: t };
      await store.issueRun(run);
      return [201, { runToken: signRun(config.secret, run), issuedAt: run.issuedAt, day }];
    }
    if (at("POST", "daily", "finish")) {
      const player = await auth(req);
      const { runToken, day, totalCents, parts: sent } = await readBody(req);
      const run = readRun(config.secret, runToken);
      if (!run || run.playerId !== player.id || !run.courseId.startsWith(DAILY_RUN)) fail(400, "bad_token", "The run token is not valid for a daily shift.");
      const t = now(), runDay = run.courseId.slice(DAILY_RUN.length);
      if (t - run.issuedAt > config.runMaxAgeMs) fail(400, "token_expired", "The run token has expired.");
      if (!await store.claimRun(run.id, t)) fail(409, "token_used", "This shift was already submitted.");
      if (day !== runDay) fail(422, "wrong_day", "The run token is for another day.");
      if (runDay !== dayOf(t) && runDay !== dayOf(t - DAILY_GRACE_MS)) fail(422, "wrong_day", "That day is over.");
      const problem = totalProblem(totalCents, sent);
      if (problem) fail(422, problem[0], problem[1]);
      if (t - run.issuedAt < DAILY_MIN_SHIFT_MS) fail(422, "too_fast", "That shift is shorter than a shift can be.");
      const { improved, best } = await store.saveDailyBest({ playerId: player.id, day: runDay, totalCents, parts: cleanParts(sent), at: t });
      return {
        accepted: true,
        day: runDay,
        totalCents,
        improved,
        best: dailyView(best),
        ...await store.dailyRankOf(best),
        top: await store.dailyTop(runDay, DAILY_TOP)
      };
    }
    if (at("GET", "daily", "*", "top")) {
      const day = dayParam(parts[1]);
      return [200, { day, entries: await store.dailyTop(day, DAILY_TOP) }, { "cache-control": "public, max-age=2" }];
    }
    if (at("GET", "daily", "*", "me")) {
      const player = await auth(req);
      const day = dayParam(parts[1]);
      const best = await store.getDailyBest(player.id, day);
      return { day, best: best && dailyView(best), ...best ? await store.dailyRankOf(best) : { rank: null, players: null } };
    }
    if (parts[0] === "email" && parts.length === 2) {
      await limit("emailLink", ip);
      if (parts[1] === "confirm" && req.method === "GET") {
        const token = url.searchParams.get("token") ?? "";
        return page(res, 200, "Confirm update emails", `<p>Press the button to get Fog City update emails.</p><form method="post" action="/email/confirm"><input type="hidden" name="token" value="${escapeHtml(token)}"><button>Confirm</button></form>`);
      }
      if (parts[1] === "confirm" && req.method === "POST") {
        const token = (await readBody(req, "form")).get("token") ?? "";
        const ok = token.length > 0 && token.length < 128 && await store.confirmEmail(sha256(token), now());
        return ok ? page(res, 200, "Email confirmed", "<p>You will get Fog City update emails. Each one has an unsubscribe link.</p>") : page(res, 400, "Link not valid", "<p>This link was already used or is not valid.</p>");
      }
      if (parts[1] === "unsubscribe" && (req.method === "GET" || req.method === "POST")) {
        const token = url.searchParams.get("token") ?? "";
        if (req.method === "POST") await readBody(req, "form");
        if (token.length > 0 && token.length < 128) await store.unsubscribe(sha256(token));
        return page(res, 200, "Unsubscribed", "<p>You will get no more Fog City update emails. Your address is deleted.</p>");
      }
    }
    return fail(404, "not_found", "No such route.");
  }
  __name(route, "route");
  async function answer(req, res) {
    res.setHeader("vary", "Origin");
    res.setHeader("x-content-type-options", "nosniff");
    try {
      let url;
      try {
        url = new URL(req.url ?? "/", "http://board.local");
      } catch {
        fail(400, "bad_url", "The request address is not valid.");
      }
      const origin = req.headers.origin;
      const email = url.pathname.startsWith("/email/");
      const ip = clientIp(req);
      await limit("ip", ip);
      if (origin && !email && originAllowed(origin)) res.setHeader("access-control-allow-origin", origin);
      if (req.method === "OPTIONS") {
        if (!originAllowed(origin) || email) {
          res.writeHead(403).end();
          return;
        }
        res.writeHead(204, {
          "access-control-allow-methods": "GET, POST, PATCH, PUT, DELETE",
          "access-control-allow-headers": "authorization, content-type",
          "access-control-max-age": "600"
        }).end();
        return;
      }
      if (!email && !originAllowed(origin)) fail(403, "origin", "This page may not use the leaderboard.");
      const out = await route(req, res, url, ip);
      if (res.headersSent) return;
      const [status, body, headers = {}] = Array.isArray(out) ? out : [200, out];
      res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers });
      res.end(JSON.stringify(body));
    } catch (error) {
      if (res.headersSent) {
        res.end();
        return;
      }
      const known = error instanceof HttpError;
      if (!known) logError(error);
      const headers = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
      if (known && error.extra.retryAfter) headers["retry-after"] = String(error.extra.retryAfter);
      if (known && error.status === 413) headers.connection = "close";
      res.writeHead(known ? error.status : 500, headers);
      res.end(JSON.stringify(known ? { error: error.code, message: error.message } : { error: "server", message: "Server error." }));
    }
  }
  __name(answer, "answer");
  const handle = /* @__PURE__ */ __name((req, res) => answer(req, res).catch((error) => {
    logError(error);
    res.destroy();
  }), "handle");
  return { handle, limits };
}
__name(createApp, "createApp");

// ../store/interface.mjs
var STORE_METHODS = Object.freeze([
  "createPlayer",
  "getPlayer",
  "renamePlayer",
  "deletePlayer",
  "issueRun",
  "claimRun",
  "pruneRuns",
  "saveBest",
  "getBest",
  "rankOf",
  "top",
  "saveDailyBest",
  "getDailyBest",
  "dailyRankOf",
  "dailyTop",
  "dailyHistory",
  "putEmail",
  "getEmail",
  "confirmEmail",
  "unsubscribe",
  "deleteEmail",
  "close"
]);
function assertStore(store) {
  const missing = STORE_METHODS.filter((m) => typeof store?.[m] !== "function");
  if (missing.length) throw Error("Store is missing: " + missing.join(", "));
  return store;
}
__name(assertStore, "assertStore");

// ../store/d1.mjs
var taken = /* @__PURE__ */ __name((error) => /UNIQUE constraint failed: players\.name_key/.test(String(error?.message ?? "") + String(error?.cause?.message ?? "")), "taken");
var nameTaken = /* @__PURE__ */ __name(() => Object.assign(Error("Name taken"), { code: "name_taken" }), "nameTaken");
var SQL = {
  insertPlayer: "INSERT INTO players(id, name, name_key, secret_hash, created_at) VALUES (?, ?, ?, ?, ?)",
  player: "SELECT id, name, name_key AS nameKey, secret_hash AS secretHash, created_at AS createdAt FROM players WHERE id = ?",
  rename: "UPDATE players SET name = ?, name_key = ? WHERE id = ?",
  deletePlayer: "DELETE FROM players WHERE id = ?",
  insertRun: "INSERT INTO runs(id, player_id, course_id, issued_at, used_at) VALUES (?, ?, ?, ?, NULL)",
  // (one statement marks the run and reads it back, so two finishes cannot both claim it)
  useRun: `UPDATE runs SET used_at = ? WHERE id = ? AND used_at IS NULL
    RETURNING id, player_id AS playerId, course_id AS courseId, issued_at AS issuedAt, used_at AS usedAt`,
  prune: "DELETE FROM runs WHERE issued_at < ?",
  best: "SELECT player_id AS playerId, course_id AS courseId, ms, at FROM bests WHERE player_id = ? AND course_id = ?",
  upsertBest: `INSERT INTO bests(player_id, course_id, ms, at) VALUES (?, ?, ?, ?)
    ON CONFLICT(player_id, course_id) DO UPDATE SET ms = excluded.ms, at = excluded.at WHERE excluded.ms < bests.ms`,
  faster: "SELECT COUNT(*) AS n FROM bests WHERE course_id = ? AND ms < ?",
  count: "SELECT COUNT(*) AS n FROM bests WHERE course_id = ?",
  top: `SELECT p.name AS name, b.ms AS ms, b.at AS at FROM bests b JOIN players p ON p.id = b.player_id
    WHERE b.course_id = ? ORDER BY b.ms ASC, b.at ASC LIMIT ?`,
  dailyBest: "SELECT player_id AS playerId, day, total_cents AS totalCents, parts, at FROM daily_bests WHERE player_id = ? AND day = ?",
  upsertDaily: `INSERT INTO daily_bests(player_id, day, total_cents, parts, at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(player_id, day) DO UPDATE SET total_cents = excluded.total_cents, parts = excluded.parts, at = excluded.at
    WHERE excluded.total_cents > daily_bests.total_cents`,
  dailyAhead: `SELECT COUNT(*) AS n FROM daily_bests WHERE day = ?1 AND (total_cents > ?2
    OR (total_cents = ?2 AND (at < ?3 OR (at = ?3 AND player_id < ?4))))`,
  dailyCount: "SELECT COUNT(*) AS n FROM daily_bests WHERE day = ?",
  dailyTop: `SELECT p.name AS name, b.total_cents AS totalCents FROM daily_bests b JOIN players p ON p.id = b.player_id
    WHERE b.day = ? ORDER BY b.total_cents DESC, b.at ASC, b.player_id ASC LIMIT ?`,
  dailyHistory: `SELECT player_id AS playerId, day, total_cents AS totalCents, parts, at FROM daily_bests
    WHERE player_id = ? AND day < ? ORDER BY day DESC LIMIT ?`,
  putEmail: `INSERT INTO emails(player_id, email, status, consent_at, consent_version, confirm_hash, unsubscribe_hash, confirmed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(player_id) DO UPDATE SET email = excluded.email, status = excluded.status,
    consent_at = excluded.consent_at, consent_version = excluded.consent_version, confirm_hash = excluded.confirm_hash,
    unsubscribe_hash = excluded.unsubscribe_hash, confirmed_at = excluded.confirmed_at`,
  email: `SELECT player_id AS playerId, email, status, consent_at AS consentAt, consent_version AS consentVersion,
    confirm_hash AS confirmHash, unsubscribe_hash AS unsubscribeHash, confirmed_at AS confirmedAt FROM emails WHERE player_id = ?`,
  confirm: `UPDATE emails SET status = 'confirmed', confirmed_at = ? WHERE confirm_hash = ? AND status = 'pending'`,
  unsubscribe: "DELETE FROM emails WHERE unsubscribe_hash = ?",
  deleteEmail: "DELETE FROM emails WHERE player_id = ?",
  metaInsert: "INSERT OR IGNORE INTO meta(key, value) VALUES (?, ?)",
  meta: "SELECT value FROM meta WHERE key = ?",
  // ?1 id, ?2 the end of a new window, ?3 now. A window that is over starts again at 1.
  hit: `INSERT INTO rate_windows(id, until, count) VALUES (?1, ?2, 1)
    ON CONFLICT(id) DO UPDATE SET count = CASE WHEN until <= ?3 THEN 1 ELSE count + 1 END,
      until = CASE WHEN until <= ?3 THEN ?2 ELSE until END
    RETURNING until, count`,
  pruneWindows: "DELETE FROM rate_windows WHERE until <= ?"
};
function openD1Store(db) {
  const q = /* @__PURE__ */ __name((name, ...args) => db.prepare(SQL[name]).bind(...args), "q");
  const changed = /* @__PURE__ */ __name(async (name, ...args) => Number((await q(name, ...args).run()).meta.changes) > 0, "changed");
  const first = /* @__PURE__ */ __name(async (name, ...args) => await q(name, ...args).first() ?? null, "first");
  const all = /* @__PURE__ */ __name(async (name, ...args) => (await q(name, ...args).all()).results, "all");
  const daily = /* @__PURE__ */ __name((row) => row ? { ...row, parts: JSON.parse(row.parts) } : null, "daily");
  return assertStore({
    async createPlayer(p) {
      try {
        await q("insertPlayer", p.id, p.name, p.nameKey, p.secretHash, p.createdAt).run();
      } catch (e) {
        if (taken(e)) throw nameTaken();
        throw e;
      }
    },
    getPlayer: /* @__PURE__ */ __name((id) => first("player", id), "getPlayer"),
    async renamePlayer(id, name, key) {
      try {
        await q("rename", name, key, id).run();
      } catch (e) {
        if (taken(e)) throw nameTaken();
        throw e;
      }
    },
    deletePlayer: /* @__PURE__ */ __name((id) => changed("deletePlayer", id), "deletePlayer"),
    async issueRun(r) {
      await q("insertRun", r.id, r.playerId, r.courseId, r.issuedAt).run();
    },
    claimRun: /* @__PURE__ */ __name((id, usedAt) => first("useRun", usedAt, id), "claimRun"),
    async pruneRuns(before) {
      return Number((await q("prune", before).run()).meta.changes);
    },
    async saveBest(b) {
      const improved = await changed("upsertBest", b.playerId, b.courseId, b.ms, b.at);
      return { improved, best: await first("best", b.playerId, b.courseId) };
    },
    getBest: /* @__PURE__ */ __name((playerId, courseId) => first("best", playerId, courseId), "getBest"),
    async rankOf(courseId, ms) {
      const [faster, count] = await db.batch([q("faster", courseId, ms), q("count", courseId)]);
      return { rank: Number(faster.results[0].n) + 1, of: Number(count.results[0].n) };
    },
    async top(courseId, limit) {
      return (await all("top", courseId, limit)).map((r, i) => ({ rank: i + 1, ...r }));
    },
    async saveDailyBest(b) {
      const improved = await changed("upsertDaily", b.playerId, b.day, b.totalCents, JSON.stringify(b.parts), b.at);
      return { improved, best: daily(await first("dailyBest", b.playerId, b.day)) };
    },
    async getDailyBest(playerId, day) {
      return daily(await first("dailyBest", playerId, day));
    },
    async dailyRankOf(b) {
      const [ahead, count] = await db.batch([q("dailyAhead", b.day, b.totalCents, b.at, b.playerId), q("dailyCount", b.day)]);
      return { rank: Number(ahead.results[0].n) + 1, players: Number(count.results[0].n) };
    },
    async dailyTop(day, limit) {
      return (await all("dailyTop", day, limit)).map((r, i) => ({ rank: i + 1, ...r }));
    },
    async dailyHistory(playerId, beforeDay, limit) {
      return (await all("dailyHistory", playerId, beforeDay, limit)).map(daily);
    },
    async putEmail(e) {
      await q("putEmail", e.playerId, e.email, e.status, e.consentAt, e.consentVersion, e.confirmHash, e.unsubscribeHash, e.confirmedAt ?? null).run();
    },
    getEmail: /* @__PURE__ */ __name((playerId) => first("email", playerId), "getEmail"),
    confirmEmail: /* @__PURE__ */ __name((hash, at) => changed("confirm", at, hash), "confirmEmail"),
    unsubscribe: /* @__PURE__ */ __name((hash) => changed("unsubscribe", hash), "unsubscribe"),
    deleteEmail: /* @__PURE__ */ __name((playerId) => changed("deleteEmail", playerId), "deleteEmail"),
    async close() {
    },
    // Not in the store interface (the hosted board only):
    /** The value under `key`; `make()` gives the value the first time. Every instance reads the same one. */
    async metaOnce(key, make) {
      const have = await first("meta", key);
      if (have) return have.value;
      await q("metaInsert", key, make()).run();
      return (await first("meta", key)).value;
    },
    /** One request in the window of `id`: null when allowed, else the seconds to wait. */
    async hitWindow(id, rule, t) {
      const w = await q("hit", id, t + rule.windowMs, t).first();
      return w.count > rule.limit ? Math.ceil((w.until - t) / 1e3) : null;
    },
    async pruneWindows(t) {
      return Number((await q("pruneWindows", t).run()).meta.changes);
    }
  });
}
__name(openD1Store, "openD1Store");

// worker.mjs
var SHARED = /* @__PURE__ */ new Set(["create", "email", "emailLink"]);
var RUN_MAX_AGE_MS = 30 * 6e4;
function nodeRequest(request, url) {
  const headers = {};
  for (const [k, v] of request.headers) headers[k] = v;
  return {
    method: request.method,
    url: url.pathname + url.search,
    headers,
    socket: { remoteAddress: headers["cf-connecting-ip"] ?? "unknown" },
    async *[Symbol.asyncIterator]() {
      if (!request.body) return;
      for await (const chunk of request.body) yield Buffer.from(chunk);
    }
  };
}
__name(nodeRequest, "nodeRequest");
function nodeResponse() {
  const headers = new Headers();
  let status = 200, settle;
  const done = new Promise((resolve) => {
    settle = resolve;
  });
  const res = {
    headersSent: false,
    setHeader(name, value) {
      headers.set(name, String(value));
    },
    writeHead(code, more = {}) {
      status = code;
      for (const [k, v] of Object.entries(more)) if (k.toLowerCase() !== "connection") headers.set(k, String(v));
      res.headersSent = true;
      return res;
    },
    end(body) {
      res.headersSent = true;
      settle(new Response(status === 204 || status === 304 ? null : body ?? null, { status, headers }));
    },
    destroy() {
      settle(new Response(null, { status: 500 }));
    }
  };
  return { res, done };
}
__name(nodeResponse, "nodeResponse");
var boards = /* @__PURE__ */ new WeakMap();
async function open(env, origin) {
  const store = openD1Store(env.DB);
  const secret = await store.metaOnce("run_secret", () => randomId(48));
  const config = {
    secret,
    origins: String(env.ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean),
    publicUrl: String(env.PUBLIC_URL || origin).replace(/\/$/, ""),
    clientIpHeader: "cf-connecting-ip",
    // set by Cloudflare on every request; a client cannot send its own
    rates: DEFAULT_RATES,
    runMaxAgeMs: RUN_MAX_AGE_MS,
    clockSlackMs: 3e3
  };
  const local = createRateLimiter(DEFAULT_RATES);
  const limiter = { hit: /* @__PURE__ */ __name((bucket, key) => SHARED.has(bucket) ? store.hitWindow(bucket + ":" + key, DEFAULT_RATES[bucket], Date.now()) : local.hit(bucket, key), "hit") };
  return { store, app: createApp({ store, mailer: null, config, limiter }) };
}
__name(open, "open");
var worker_default = {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!boards.has(env.DB)) boards.set(env.DB, open(env, url.origin).catch((error) => {
      boards.delete(env.DB);
      throw error;
    }));
    let app;
    try {
      ({ app } = await boards.get(env.DB));
    } catch (error) {
      console.error("leaderboard: could not start: " + String(error?.message ?? error));
      return Response.json({ error: "server", message: "Server error." }, { status: 500, headers: { "cache-control": "no-store" } });
    }
    const { res, done } = nodeResponse();
    app.handle(nodeRequest(request, url), res);
    return done;
  },
  // Hourly (wrangler.jsonc triggers): drop run tokens that can no longer be used and rate windows that are over.
  async scheduled(_event, env) {
    const store = openD1Store(env.DB);
    await store.pruneRuns(Date.now() - 2 * RUN_MAX_AGE_MS);
    await store.pruneWindows(Date.now());
  }
};

// ../../../../../../tmp/claude-0/-home-claude/d0daf9f5-f7e9-5990-b29a-737eaa8a4022/scratchpad/wtest/node_modules/wrangler/templates/middleware/middleware-ensure-req-body-drained.ts
var drainBody = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } finally {
    try {
      if (request.body !== null && !request.bodyUsed) {
        const reader = request.body.getReader();
        while (!(await reader.read()).done) {
        }
      }
    } catch (e) {
      console.error("Failed to drain the unused request body.", e);
    }
  }
}, "drainBody");
var middleware_ensure_req_body_drained_default = drainBody;

// ../../../../../../tmp/claude-0/-home-claude/d0daf9f5-f7e9-5990-b29a-737eaa8a4022/scratchpad/wtest/node_modules/wrangler/templates/middleware/middleware-miniflare3-json-error.ts
function reduceError(e) {
  return {
    name: e?.name,
    message: e?.message ?? String(e),
    stack: e?.stack,
    cause: e?.cause === void 0 ? void 0 : reduceError(e.cause)
  };
}
__name(reduceError, "reduceError");
var jsonError = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } catch (e) {
    const error = reduceError(e);
    const body = JSON.stringify(error);
    const headers = {
      "Content-Type": "application/json",
      "MF-Experimental-Error-Stack": "true"
    };
    const encoded = encodeURIComponent(body);
    if (encoded.length <= 8192) {
      headers["MF-Experimental-Error-Stack-Payload"] = encoded;
    }
    return new Response(body, { status: 500, headers });
  }
}, "jsonError");
var middleware_miniflare3_json_error_default = jsonError;

// .wrangler/tmp/bundle-UvjSOc/middleware-insertion-facade.js
var __INTERNAL_WRANGLER_MIDDLEWARE__ = [
  middleware_ensure_req_body_drained_default,
  middleware_miniflare3_json_error_default
];
var middleware_insertion_facade_default = worker_default;

// ../../../../../../tmp/claude-0/-home-claude/d0daf9f5-f7e9-5990-b29a-737eaa8a4022/scratchpad/wtest/node_modules/wrangler/templates/middleware/common.ts
var __facade_middleware__ = [];
function __facade_register__(...args) {
  __facade_middleware__.push(...args.flat());
}
__name(__facade_register__, "__facade_register__");
function __facade_invokeChain__(request, env, ctx, dispatch, middlewareChain) {
  const [head, ...tail] = middlewareChain;
  const middlewareCtx = {
    dispatch,
    next(newRequest, newEnv) {
      return __facade_invokeChain__(newRequest, newEnv, ctx, dispatch, tail);
    }
  };
  return head(request, env, ctx, middlewareCtx);
}
__name(__facade_invokeChain__, "__facade_invokeChain__");
function __facade_invoke__(request, env, ctx, dispatch, finalMiddleware) {
  return __facade_invokeChain__(request, env, ctx, dispatch, [
    ...__facade_middleware__,
    finalMiddleware
  ]);
}
__name(__facade_invoke__, "__facade_invoke__");

// .wrangler/tmp/bundle-UvjSOc/middleware-loader.entry.ts
var __Facade_ScheduledController__ = class ___Facade_ScheduledController__ {
  constructor(scheduledTime, cron, noRetry) {
    this.scheduledTime = scheduledTime;
    this.cron = cron;
    this.#noRetry = noRetry;
  }
  scheduledTime;
  cron;
  static {
    __name(this, "__Facade_ScheduledController__");
  }
  #noRetry;
  noRetry() {
    if (!(this instanceof ___Facade_ScheduledController__)) {
      throw new TypeError("Illegal invocation");
    }
    this.#noRetry();
  }
};
function wrapExportedHandler(worker) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return worker;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  const fetchDispatcher = /* @__PURE__ */ __name(function(request, env, ctx) {
    if (worker.fetch === void 0) {
      throw new Error("Handler does not export a fetch() function.");
    }
    return worker.fetch(request, env, ctx);
  }, "fetchDispatcher");
  return {
    ...worker,
    fetch(request, env, ctx) {
      const dispatcher = /* @__PURE__ */ __name(function(type, init) {
        if (type === "scheduled" && worker.scheduled !== void 0) {
          const controller = new __Facade_ScheduledController__(
            Date.now(),
            init.cron ?? "",
            () => {
            }
          );
          return worker.scheduled(controller, env, ctx);
        }
      }, "dispatcher");
      return __facade_invoke__(request, env, ctx, dispatcher, fetchDispatcher);
    }
  };
}
__name(wrapExportedHandler, "wrapExportedHandler");
function wrapWorkerEntrypoint(klass) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return klass;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  return class extends klass {
    #fetchDispatcher = /* @__PURE__ */ __name((request, env, ctx) => {
      this.env = env;
      this.ctx = ctx;
      if (super.fetch === void 0) {
        throw new Error("Entrypoint class does not define a fetch() function.");
      }
      return super.fetch(request);
    }, "#fetchDispatcher");
    #dispatcher = /* @__PURE__ */ __name((type, init) => {
      if (type === "scheduled" && super.scheduled !== void 0) {
        const controller = new __Facade_ScheduledController__(
          Date.now(),
          init.cron ?? "",
          () => {
          }
        );
        return super.scheduled(controller);
      }
    }, "#dispatcher");
    fetch(request) {
      return __facade_invoke__(
        request,
        this.env,
        this.ctx,
        this.#dispatcher,
        this.#fetchDispatcher
      );
    }
  };
}
__name(wrapWorkerEntrypoint, "wrapWorkerEntrypoint");
var WRAPPED_ENTRY;
if (typeof middleware_insertion_facade_default === "object") {
  WRAPPED_ENTRY = wrapExportedHandler(middleware_insertion_facade_default);
} else if (typeof middleware_insertion_facade_default === "function") {
  WRAPPED_ENTRY = wrapWorkerEntrypoint(middleware_insertion_facade_default);
}
var middleware_loader_entry_default = WRAPPED_ENTRY;
export {
  __INTERNAL_WRANGLER_MIDDLEWARE__,
  middleware_loader_entry_default as default
};
//# sourceMappingURL=worker.js.map
