#!/usr/bin/env node
// node scripts/audio/generate-game-voices.mjs [--generate] [--voice <id,id>] [--limit N]
//   [--max-requests N] [--concurrency N] [--inventory]
//
// The game's spoken lines outside the Bay FM city guide (that one is generate-bayfm-guide.mjs):
// Dax's race lines, the race's Bay FM traffic line and the street reactions. Lines come from
// waterfront/voices/lines.mjs, voices and settings from waterfront/voices/cast.json. One MP3 per
// line and voice: waterfront/assets/voices/<voice>/<line id>.mp3, plus the manifest
// waterfront/voices/voices-audio.json (file, text, seconds, bytes and sha256 per recording).
// The game picks the files up by itself (voices/clips.js globs that folder); a line with no file is
// a caption only.
//
// Without --generate nothing touches the network: it prints the plan (files, characters).
// --inventory (no network) rewrites waterfront/voices/VOICES.md: every spoken line in the game,
// with its speaker and whether it is recorded.
// With --generate it calls ElevenLabs text-to-speech, at build time only. Only the line text, the
// model id and the voice settings are sent. A file that exists is never generated again.
// --max-requests is a hard cap on every request (account and voice checks included); there are no
// retries: the first refusal stops the run. At most 400 files exist after a run (MAX_FILES).
//
// Key: FOGCITY_ELEVENLABS_API_KEY first, else ELEVENLABS_API_KEY. The key is never printed, logged
// or written. A free-tier account is refused (no commercial licence, assets/audio/README.md).
// Needs ffmpeg and ffprobe on the PATH (each take measured and set to -16 LUFS, mono, 96 kbps).
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { gameLines } from '../../waterfront/voices/lines.mjs';

const ROOT = join(import.meta.dirname, '..', '..');
const OUT = join(ROOT, 'waterfront', 'assets', 'voices');
const MANIFEST = join(ROOT, 'waterfront', 'voices', 'voices-audio.json');
const INVENTORY = join(ROOT, 'waterfront', 'voices', 'VOICES.md');
const GUIDE = join(ROOT, 'waterfront', 'bay-fm', 'guide-lines.json');
const GUIDE_OUT = join(ROOT, 'waterfront', 'assets', 'radio', 'guide');
const API = 'https://api.elevenlabs.io';
const MAX_FILES = 400;
const KEY_VARIABLES = ['FOGCITY_ELEVENLABS_API_KEY', 'ELEVENLABS_API_KEY'];

const args = process.argv.slice(2);
const flag = name => args.includes('--' + name);
const value = name => { const i = args.indexOf('--' + name); return i < 0 ? null : args[i + 1]; };
const cast = JSON.parse(readFileSync(join(ROOT, 'waterfront', 'voices', 'cast.json'), 'utf8'));
const lines = gameLines();
const onlyVoices = value('voice')?.split(',');
const limit = Number(value('limit')) || Infinity;
const maxRequests = Number(value('max-requests')) || Infinity;
const concurrency = Math.min(4, Math.max(1, Number(value('concurrency')) || 1));
let requests = 0;
const fileFor = (voice, id) => join(OUT, voice, id + '.mp3');
const redact = text => KEY_VARIABLES.reduce((out, name) => process.env[name] ? out.split(process.env[name]).join('[redacted]') : out, String(text).replace(/sk_[A-Za-z0-9]{8,}/g, '[redacted]'));
const existing = () => existsSync(OUT) ? readdirSync(OUT).flatMap(v => statSync(join(OUT, v)).isDirectory() ? readdirSync(join(OUT, v)).filter(f => f.endsWith('.mp3')) : []).length : 0;

function writeInventory() {
  const guide = JSON.parse(readFileSync(GUIDE, 'utf8'));
  const cell = t => String(t).replace(/\|/g, '\\|');
  const out = ['# Spoken lines in Fog City (waterfront/)', '',
    'Written by `node scripts/audio/generate-game-voices.mjs --inventory`. "Recorded" means an MP3 exists for that voice.',
    'A line with no recording shows as a caption only. The browser\'s built-in voice speaks only with `?robotVoice=1` (testing).', ''];
  const guideLines = [...guide.places.map(l => ({ ...l, kind: 'place' })), ...guide.general.map(l => ({ ...l, kind: 'general' }))];
  const hostIds = Object.keys(guide.hosts);
  const guideRec = h => guideLines.filter(l => existsSync(join(GUIDE_OUT, h, l.id + '.mp3'))).length;
  const gameRec = lines.reduce((n, l) => n + l.voices.filter(v => existsSync(fileFor(v, l.id))).length, 0);
  const gameAll = lines.reduce((n, l) => n + l.voices.length, 0);
  out.push('## Summary', '', '| Group | Lines | Voices | Recordings | Recorded |', '| --- | --- | --- | --- | --- |');
  out.push(`| Bay FM city guide (bay-fm/guide-lines.json) | ${guideLines.length} | ${hostIds.map(h => h + ' ' + guide.hosts[h].label).join(', ')} | ${guideLines.length * hostIds.length} | ${hostIds.reduce((n, h) => n + guideRec(h), 0)} |`);
  for (const speaker of ['Dax', 'Bay FM', 'Walker']) {
    const mine = lines.filter(l => l.speaker === speaker);
    const voices = [...new Set(mine.flatMap(l => l.voices))];
    out.push(`| ${speaker === 'Bay FM' ? 'Race: Bay FM traffic line' : speaker === 'Walker' ? 'Street reactions' : 'Dax (race)'} | ${mine.length} | ${voices.join(', ')} | ${mine.reduce((n, l) => n + l.voices.length, 0)} | ${mine.reduce((n, l) => n + l.voices.filter(v => existsSync(fileFor(v, l.id))).length, 0)} |`);
  }
  out.push(`| Passengers | 0 | (no spoken passenger lines in the game) | 0 | 0 |`, '',
    `Game voices outside the guide: ${gameRec} of ${gameAll} recordings exist.`, '');
  out.push('## Dax, race Bay FM line and street reactions', '', '| Id | Speaker | Text | Voices | Recorded | Source |', '| --- | --- | --- | --- | --- | --- |');
  for (const l of lines) {
    const rec = l.voices.map(v => `${v} ${existsSync(fileFor(v, l.id)) ? 'yes' : 'no'}`).join(', ');
    out.push(`| ${l.id} | ${l.speaker} | ${cell(l.text)} | ${l.voices.join(', ')} | ${rec} | ${cell(l.sources.join('; '))} |`);
  }
  out.push('', '## Bay FM city guide', '', `| Id | Kind | Text | ${hostIds.map(h => 'Host ' + h).join(' | ')} |`, `| --- | --- | --- | ${hostIds.map(() => '---').join(' | ')} |`);
  for (const l of guideLines) out.push(`| ${l.id} | ${l.kind} | ${cell(l.text)} | ${hostIds.map(h => existsSync(join(GUIDE_OUT, h, l.id + '.mp3')) ? 'yes' : 'no').join(' | ')} |`);
  writeFileSync(INVENTORY, out.join('\n') + '\n');
  console.log(`Inventory: waterfront/voices/VOICES.md (${guideLines.length} guide lines, ${lines.length} game lines; ${gameRec} of ${gameAll} game recordings exist).`);
}
if (flag('inventory')) { writeInventory(); process.exit(0); }

const todo = [];
for (const line of lines) for (const voice of line.voices) {
  if (onlyVoices && !onlyVoices.includes(voice)) continue;
  if (!cast.voices[voice]) throw new Error(`Voice ${voice} is not in waterfront/voices/cast.json.`);
  if (!existsSync(fileFor(voice, line.id))) todo.push({ voice, line });
}
const room = Math.max(0, MAX_FILES - existing());
const plan = todo.slice(0, Math.min(limit, room));
const usedVoices = [...new Set(plan.map(p => p.voice))];
console.log(`Game voices: ${lines.length} lines; ${existing()} recordings on disk, ${todo.length} missing, ${plan.length} planned (cap ${MAX_FILES} files), ${plan.reduce((n, p) => n + p.line.text.length, 0)} characters.`);
for (const voice of usedVoices) console.log(`  ${voice} (${cast.voices[voice].voiceName}): ${plan.filter(p => p.voice === voice).length} planned`);
console.log(`Requests this run would send: ${1 + usedVoices.length + plan.length} (1 account check, ${usedVoices.length} voice checks, ${plan.length} lines)${Number.isFinite(maxRequests) ? `; cap ${maxRequests}` : ''}.`);

async function api(path, key, init = {}) {
  if (requests >= maxRequests) throw new Error(`Request cap of ${maxRequests} reached. Nothing more was sent.`);
  requests++;
  const response = await fetch(API + path, { ...init, headers: { 'xi-api-key': key, ...(init.headers ?? {}) } });
  if (!response.ok) throw new Error(`ElevenLabs ${path.split('?')[0]} answered ${response.status}: ${redact((await response.text()).slice(0, 300))}`);
  return response;
}
async function resolveVoice(voiceKey, key) {
  const cv = cast.voices[voiceKey];
  const override = process.env['VOICE_' + voiceKey.toUpperCase().replace(/-/g, '_')];
  const id = override || cv.voiceId;
  if (id) {
    let voice;
    try { voice = await (await api('/v1/voices/' + encodeURIComponent(id), key)).json(); }
    catch (error) { throw new Error(`Voice ${voiceKey}: ${id} is not available to this account (${error.message}). Nothing more was generated.`); }
    if (!override && !String(voice.name ?? '').toLowerCase().startsWith(cv.voiceName.toLowerCase())) throw new Error(`Voice ${voiceKey}: ${id} is "${voice.name}" in this account, not "${cv.voiceName}". Nothing was generated.`);
    console.log(`Voice ${voiceKey}: "${voice.name}" (${id}).`);
    return id;
  }
  const { voices } = await (await api('/v1/voices', key)).json();
  const match = voices.filter(v => v.name.toLowerCase().startsWith(cv.voiceName.toLowerCase()));
  if (match.length !== 1) throw new Error(`Voice ${voiceKey}: ${match.length} voices in the account start with "${cv.voiceName}". Nothing was generated.`);
  console.log(`Voice ${voiceKey}: "${match[0].name}" (${match[0].voice_id}), found by name.`);
  return match[0].voice_id;
}
/** The filter that brings a take to -16 LUFS: one fixed gain and a peak limiter, silence cut at both ends. (One-pass loudnorm is several dB off on lines of a second or two.) */
function level(file) {
  const trim = 'silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.02,areverse,silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.12,areverse';
  const log = spawnSync('ffmpeg', ['-nostdin', '-hide_banner', '-i', file, '-af', trim + ',apad=pad_dur=0.5,ebur128', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  const loud = Number(log.slice(log.lastIndexOf('Summary:')).match(/I:\s+(-?[\d.]+) LUFS/)?.[1]);
  if (!Number.isFinite(loud) || loud < -50) throw new Error(`No speech measured in ${file}.`);
  return `${trim},volume=${(-16 - loud).toFixed(2)}dB,alimiter=limit=0.84:level=false`;
}
function writeManifest() {
  const recordings = {};
  for (const line of lines) for (const voice of line.voices) {
    const file = fileFor(voice, line.id);
    if (!existsSync(file)) continue;
    const seconds = Math.round(Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' }).trim()) * 100) / 100;
    (recordings[voice] ??= {})[line.id] = { file: `waterfront/assets/voices/${voice}/${line.id}.mp3`, speaker: line.speaker, text: line.text, seconds, bytes: statSync(file).size, sha256: createHash('sha256').update(readFileSync(file)).digest('hex') };
  }
  writeFileSync(MANIFEST, JSON.stringify({ version: 1, note: 'Written by scripts/audio/generate-game-voices.mjs. Machine-generated speech (ElevenLabs).', model: cast.modelId, voices: Object.fromEntries(Object.entries(cast.voices).map(([id, v]) => [id, { label: v.label, voiceName: v.voiceName }])), recordings }, null, 1) + '\n');
  writeInventory();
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
  const need = plan.reduce((n, p) => n + p.line.text.length, 0);
  if (sub.character_limit - sub.character_count < need) throw new Error(`The account has ${sub.character_limit - sub.character_count} characters left; this run needs ${need}. Nothing was generated.`);
  const voiceIds = {};
  for (const voice of usedVoices) voiceIds[voice] = await resolveVoice(voice, key);
  let made = 0, next = 0, failure = null;
  async function record({ voice, line }) {
    const s = cast.voices[voice].settings;
    const response = await api(`/v1/text-to-speech/${voiceIds[voice]}?output_format=${cast.outputFormat}`, key, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: line.text, model_id: cast.modelId, voice_settings: { stability: s.stability, similarity_boost: s.similarityBoost, style: s.style, use_speaker_boost: s.useSpeakerBoost } }),
    });
    mkdirSync(join(OUT, voice), { recursive: true });
    const file = fileFor(voice, line.id), raw = file + '.raw.mp3';
    writeFileSync(raw, Buffer.from(await response.arrayBuffer()));
    execFileSync('ffmpeg', ['-nostdin', '-hide_banner', '-loglevel', 'error', '-y', '-i', raw, '-af', level(raw), '-ac', '1', '-ar', '44100', '-codec:a', 'libmp3lame', '-b:a', '96k', file + '.tmp.mp3']);
    renameSync(file + '.tmp.mp3', file); rmSync(raw);
    console.log(`${++made}/${plan.length} ${voice}/${line.id}`);
  }
  async function worker() {
    while (!failure && next < plan.length) {
      const item = plan[next++];
      try { await record(item); } catch (error) { failure ??= error; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, plan.length) }, worker));
  if (failure) throw failure;
  writeManifest();
  console.log(`Done: ${made} recorded, ${existing()} on disk. Requests sent: ${requests}. Manifest: waterfront/voices/voices-audio.json`);
} catch (error) {
  console.error(redact(error.message));
  console.error(`Requests sent: ${requests}.`);
  if (existsSync(OUT)) writeManifest();
  process.exit(1);
}
