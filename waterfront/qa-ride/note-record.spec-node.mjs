// The QA note record and the ride's NOTES.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TAGS, makeNote, notesMarkdown, isRideId, isNoteId, isNoteFile, newRideId, noteId, compass, clock } from './note-record.ts';

const input = (over = {}) => ({
  ride: '2026-11-29-k3v9q2', index: 1, createdAt: new Date(2026, 10, 29, 18, 35, 12), rideSeconds: 751.4,
  tag: 'wrong-height', written: ' Should be four storeys. ',
  transcript: { text: 'the corner building is too short', source: 'browser-speech', service: 'Google (Chrome online speech service)' },
  place: { street: 'Lombard St', crossFrom: 'Fillmore St', crossTo: 'Steiner St', district: 'marina', districtName: 'Marina', lat: 37.80012345, lon: -122.4363219, x: -2510.333, z: -1234.567, heading: -Math.PI / 2, rideMetre: 401234.56, repeat: false },
  building: { id: '201006.0012345', kind: 'generic', module: 'tile t-5_-3', name: null, address: 'Lombard St, between Fillmore St and Steiner St', triangles: 1204, objectName: 'buildings', distance: 23.4, categories: ['restaurant'], heightM: 9.5 },
  camera: { eye: [-2510.333, 2.1, -1234.567], target: [-2520.1, 4.2, -1234.9], fov: 70, view: 'right' },
  weather: { id: 'dusk', label: 'Wet dusk' },
  files: { screenshot: 'screenshot.png', clip: 'clip.webm', voice: 'voice.webm' },
  media: { clipSeconds: 14.2, clipPreRollSeconds: 9.1, voiceSeconds: 5.1, bytes: { screenshot: 1657068, clip: 310000, voice: 13000 } },
  ...over,
});

test('a note carries the time, the place, the building, the camera, the weather and its files', () => {
  const n = makeNote(input());
  assert.equal(n.id, 'n001-183512');
  assert.equal(n.ride, '2026-11-29-k3v9q2');
  assert.equal(n.localTime, '2026-11-29 18:35:12');
  assert.equal(n.rideClock, '00:12:31');
  assert.equal(n.tag, 'wrong-height');
  assert.equal(n.tagLabel, 'Wrong height');
  assert.equal(n.text, 'Should be four storeys. / the corner building is too short');
  assert.equal(n.place.lat, 37.800123);
  assert.equal(n.place.x, -2510.33);
  assert.equal(n.place.headingDeg, 270);
  assert.equal(n.place.compass, 'west');
  assert.equal(n.building.id, '201006.0012345');
  assert.equal(n.building.triangles, 1204);
  assert.deepEqual(n.camera.pose, [-2510.33, 2.1, -1234.57, -2520.1, 4.2, -1234.9, 70]);
  assert.equal(n.world.weather, 'dusk');
  assert.equal(n.files.voice, 'voice.webm');
  assert.match(n.reproduce.url, /^\/waterfront\/\?qa=ride&qaAt=401235&qaView=right&weather=dusk$/);
  assert.ok(isNoteId(n.id) && isRideId(n.ride));
  assert.doesNotThrow(() => JSON.parse(JSON.stringify(n)));
});

test('a quick tag note without voice or text still names its place and files', () => {
  const n = makeNote(input({ written: null, transcript: null, tag: 'gap', files: { screenshot: 'screenshot.png', clip: null, voice: null } }));
  assert.equal(n.text, '');
  assert.equal(n.tagLabel, 'Gap');
  const md = notesMarkdown(n.ride, [n]);
  assert.match(md, /- text: \(none\)\n/);
  assert.doesNotMatch(md.split('\n').find((l) => l.startsWith('- files:')), /voice\.webm/);
});

test('NOTES.md lists every note in order, one section each, with links into its folder', () => {
  const a = makeNote(input({ index: 2, createdAt: new Date(2026, 10, 29, 18, 40, 0) }));
  const b = makeNote(input({ index: 1 }));
  // The start is written in the machine's local time, so build it from local parts: the same instant
  // given as a UTC string reads as the 29th in San Francisco and the 30th on a UTC CI runner.
  const md = notesMarkdown('2026-11-29-k3v9q2', [a, b], new Date(2026, 10, 29, 18, 30, 0).toISOString());
  assert.match(md, /^# QA ride 2026-11-29-k3v9q2\n\nStarted 2026-11-29 18:30:00\. 2 notes\. One note is one task\./);
  assert.ok(md.indexOf('## 1. Wrong height · Lombard St at Fillmore St (Marina)') < md.indexOf('## 2. Wrong height'));
  for (const f of ['n001-183512/note.json', 'n001-183512/screenshot.png', 'n001-183512/clip.webm', 'n001-183512/voice.webm', 'n002-184000/note.json']) assert.ok(md.includes(`(${f})`), f);
  assert.match(md, /- place: Lombard St, between Fillmore St and Steiner St · Marina · 37\.800123, -122\.436322 · game x -2510\.33, z -1234\.57 · heading 270° \(west\)/);
  assert.match(md, /- building: 201006\.0012345 · generic footprint · drawn by tile t-5_-3 · 1,204 triangles · 23\.4 m away/);
  assert.match(md, /- weather: Wet dusk \(`dusk`\)/);
  assert.match(md, /clip 14\.2 s \(9\.1 s before the note\) · voice 5\.1 s/);
});

test('names: ride and note ids, file names, tags', () => {
  assert.ok(isRideId(newRideId(new Date(2026, 10, 29), () => 0.5)));
  assert.equal(newRideId(new Date(2026, 0, 2), () => 0).slice(0, 11), '2026-01-02-');
  assert.equal(noteId(7, new Date(2026, 10, 29, 9, 5, 3)), 'n007-090503');
  for (const bad of ['../x', '2026-11-29', '2026-11-29-../', '2026-11-29-ABC', 'x/2026-11-29-abcd', '', null]) assert.equal(isRideId(bad), false, String(bad));
  for (const bad of ['n1-1', 'n001-12345', '../n001-123456', 'n001-123456/']) assert.equal(isNoteId(bad), false, bad);
  for (const ok of ['note.json', 'screenshot.png', 'clip.webm', 'voice.webm', 'voice.mp4']) assert.ok(isNoteFile(ok));
  for (const bad of ['NOTES.md', '../note.json', 'note.json.bak', 'shot.jpg', 'x.html']) assert.equal(isNoteFile(bad), false, bad);
  assert.equal(TAGS.length, 9);
  assert.deepEqual(TAGS.map((t) => t.key), ['1', '2', '3', '4', '5', '6', '7', '8', '9']);
  assert.equal(compass(0), 'north');
  assert.equal(compass(Math.PI / 2), 'east');
  assert.equal(clock(3661), '01:01:01');
});
