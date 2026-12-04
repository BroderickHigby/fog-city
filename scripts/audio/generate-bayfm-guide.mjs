#!/usr/bin/env node
// node scripts/audio/generate-bayfm-guide.mjs [--generate] [--host a|b] [--only <id,id>] [--limit N]
//   [--max-requests N] [--concurrency N]
//
// --max-requests is a hard cap on every request sent to ElevenLabs in this run (account and voice
// checks included). There are no retries: the first refusal stops the run. --concurrency (default
// 1, at most 4) sends that many lines at a time.
//
// Bay FM city guide voices. Reads waterfront/bay-fm/guide-lines.json (every line, the two hosts and
// the voice settings) and writes one MP3 per line and host to
// waterfront/assets/radio/guide/<host>/<line id>.mp3, plus waterfront/bay-fm/guide-audio.json
// (file, seconds, bytes and sha256 per recording). The game picks the files up by itself
// (radio.js globs that folder); a line with no file is read by the browser's built-in voice.
//
// Without --generate nothing touches the network: it prints the plan (files, characters).
// With --generate it calls ElevenLabs text-to-speech, at build time only. Only the line text,
// the model id and the voice settings are sent. A file that exists is never generated again.
// At most 170 files exist after a run (MAX_FILES).
//
// Key: FOGCITY_ELEVENLABS_API_KEY first, else ELEVENLABS_API_KEY (the same variables as
// scripts/audio/generate-voices.ts). The key is never printed, logged or written.
// Voices: hosts.<id>.voiceId in guide-lines.json, or BAYFM_VOICE_A / BAYFM_VOICE_B, or, when
// neither is set, the voice in the account whose name starts with hosts.<id>.voiceName.
// Needs ffmpeg and ffprobe on the PATH (loudness to -16 LUFS, mono, 96 kbps).
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const SCRIPT = join(ROOT, 'waterfront', 'bay-fm', 'guide-lines.json');
const OUT = join(ROOT, 'waterfront', 'assets', 'radio', 'guide');
const MANIFEST = join(ROOT, 'waterfront', 'bay-fm', 'guide-audio.json');
const API = 'https://api.elevenlabs.io';
const MAX_FILES = 170;
const KEY_VARIABLES = ['FOGCITY_ELEVENLABS_API_KEY', 'ELEVENLABS_API_KEY'];

const args = process.argv.slice(2);
const flag = name => args.includes('--' + name);
const value = name => { const i = args.indexOf('--' + name); return i < 0 ? null : args[i + 1]; };
const doc = JSON.parse(readFileSync(SCRIPT, 'utf8'));
const lines = [...doc.places.map(l => ({ ...l, kind: 'place' })), ...doc.general.map(l => ({ ...l, kind: 'general' }))];
const hosts = (value('host') ? [value('host')] : Object.keys(doc.hosts)).filter(id => doc.hosts[id]);
const only = value('only')?.split(',');
const limit = Number(value('limit')) || Infinity;
const maxRequests = Number(value('max-requests')) || Infinity;
const concurrency = Math.min(4, Math.max(1, Number(value('concurrency')) || 1));
let requests = 0;
const fileFor = (host, id) => join(OUT, host, id + '.mp3');
const redact = text => KEY_VARIABLES.reduce((out, name) => process.env[name] ? out.split(process.env[name]).join('[redacted]') : out, String(text).replace(/sk_[A-Za-z0-9]{8,}/g, '[redacted]'));
const existing = () => existsSync(OUT) ? readdirSync(OUT).flatMap(h => statSync(join(OUT, h)).isDirectory() ? readdirSync(join(OUT, h)).filter(f => f.endsWith('.mp3')) : []).length : 0;

const todo = [];
for (const host of hosts) for (const line of lines) {
  if (only && !only.includes(line.id)) continue;
  if (!existsSync(fileFor(host, line.id))) todo.push({ host, line });
}
const room = Math.max(0, MAX_FILES - existing());
const plan = todo.slice(0, Math.min(limit, room));
console.log(`Bay FM guide: ${lines.length} lines, hosts ${hosts.join(', ')}; ${existing()} recordings on disk, ${todo.length} missing, ${plan.length} planned (cap ${MAX_FILES} files), ${plan.reduce((n, p) => n + p.line.text.length, 0)} characters.`);
for (const host of hosts) console.log(`  host ${host} (${doc.hosts[host].voiceName}): ${plan.filter(p => p.host === host).length} planned`);
console.log(`Requests this run would send: ${1 + hosts.length + plan.length} (1 account check, ${hosts.length} voice checks, ${plan.length} lines)${Number.isFinite(maxRequests) ? `; cap ${maxRequests}` : ''}.`);

async function api(path, key, init = {}) {
  if (requests >= maxRequests) throw new Error(`Request cap of ${maxRequests} reached. Nothing more was sent.`);
  requests++;
  const response = await fetch(API + path, { ...init, headers: { 'xi-api-key': key, ...(init.headers ?? {}) } });
  if (!response.ok) throw new Error(`ElevenLabs ${path.split('?')[0]} answered ${response.status}: ${redact((await response.text()).slice(0, 300))}`);
  return response;
}
async function resolveVoice(host, key) {
  const cast = doc.hosts[host];
  const override = process.env['BAYFM_VOICE_' + host.toUpperCase()];
  const id = override || cast.voiceId;
  if (id) {
    // Confirm the id against the account before any line is sent.
    let voice;
    try { voice = await (await api('/v1/voices/' + encodeURIComponent(id), key)).json(); }
    catch (error) { throw new Error(`Host ${host}: voice ${id} is not available to this account (${error.message}). Add "${cast.voiceName}" to the account's voices or set BAYFM_VOICE_${host.toUpperCase()}. Nothing was generated.`); }
    if (!override && !String(voice.name ?? '').toLowerCase().startsWith(cast.voiceName.toLowerCase())) throw new Error(`Host ${host}: voice ${id} is "${voice.name}" in this account, not "${cast.voiceName}". Nothing was generated.`);
    console.log(`Host ${host}: voice "${voice.name}" (${id}).`);
    return id;
  }
  const { voices } = await (await api('/v1/voices', key)).json();
  const match = voices.filter(v => v.name.toLowerCase().startsWith(cast.voiceName.toLowerCase()));
  if (match.length !== 1) throw new Error(`Host ${host}: ${match.length} voices in the account start with "${cast.voiceName}". Add the voice to the account or set BAYFM_VOICE_${host.toUpperCase()} to its id. Nothing was generated.`);
  console.log(`Host ${host}: voice "${match[0].name}" (${match[0].voice_id}), found by name.`);
  return match[0].voice_id;
}
function writeManifest() {
  const recordings = {};
  for (const host of Object.keys(doc.hosts)) for (const line of lines) {
    const file = fileFor(host, line.id);
    if (!existsSync(file)) continue;
    const seconds = Math.round(Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' }).trim()) * 100) / 100;
    (recordings[host] ??= {})[line.id] = { file: `waterfront/assets/radio/guide/${host}/${line.id}.mp3`, seconds, bytes: statSync(file).size, sha256: createHash('sha256').update(readFileSync(file)).digest('hex') };
  }
  writeFileSync(MANIFEST, JSON.stringify({ version: 1, note: 'Written by scripts/audio/generate-bayfm-guide.mjs. Machine-generated speech (ElevenLabs).', hosts: Object.fromEntries(Object.entries(doc.hosts).map(([id, h]) => [id, { label: h.label, voiceName: h.voiceName }])), recordings }, null, 1) + '\n');
}

if (!flag('generate')) {
  console.log('Dry run: nothing was sent. Add --generate to record the planned lines.');
  process.exit(0);
}
const variable = KEY_VARIABLES.find(name => process.env[name]);
if (!variable) { console.error(`No key: set ${KEY_VARIABLES.join(' or ')}. Nothing was generated.`); process.exit(2); }
const key = process.env[variable];
console.log(`Key from ${variable}.`);
try {
  const sub = await (await api('/v1/user/subscription', key)).json();
  console.log(`Account tier ${sub.tier}: ${sub.character_count} of ${sub.character_limit} characters used.`);
  if (String(sub.tier).toLowerCase() === 'free') throw new Error('The free tier grants no commercial licence (assets/audio/README.md). Nothing was generated.');
  const voiceIds = {};
  for (const host of hosts) voiceIds[host] = await resolveVoice(host, key);
  const { modelId, stability, similarityBoost, style, useSpeakerBoost, speed, outputFormat } = doc.settings;
  let made = 0, next = 0, failure = null;
  async function record({ host, line }) {
    const response = await api(`/v1/text-to-speech/${voiceIds[host]}?output_format=${outputFormat}`, key, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: line.text, model_id: modelId, voice_settings: { stability, similarity_boost: similarityBoost, style, use_speaker_boost: useSpeakerBoost, ...(speed ? { speed } : {}) } }),
    });
    mkdirSync(join(OUT, host), { recursive: true });
    const raw = fileFor(host, line.id) + '.raw.mp3', file = fileFor(host, line.id);
    writeFileSync(raw, Buffer.from(await response.arrayBuffer()));
    execFileSync('ffmpeg', ['-nostdin', '-hide_banner', '-loglevel', 'error', '-y', '-i', raw, '-af', 'loudnorm=I=-16:TP=-1.5:LRA=9', '-ac', '1', '-ar', '44100', '-codec:a', 'libmp3lame', '-b:a', '96k', file + '.tmp.mp3']);
    renameSync(file + '.tmp.mp3', file); rmSync(raw);
    console.log(`${++made}/${plan.length} ${host}/${line.id}`);
  }
  // The first error stops every worker from starting another line; lines already sent finish.
  async function worker() {
    while (!failure && next < plan.length) {
      const item = plan[next++];
      try { await record(item); } catch (error) { failure ??= error; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, plan.length) }, worker));
  if (failure) throw failure;
  writeManifest();
  console.log(`Done: ${made} recorded, ${existing()} on disk. Requests sent: ${requests}. Manifest: waterfront/bay-fm/guide-audio.json`);
} catch (error) {
  console.error(redact(error.message));
  console.error(`Requests sent: ${requests}.`);
  if (existsSync(OUT)) writeManifest();
  process.exit(1);
}
