// The fastest stored time for each course beside its floor (courses.mjs), for tuning the floors
// from real runs before the board is public.
//
//   node server/leaderboard/tools/floors.mjs <sqlite file>
//
// Reads the file on a read-only connection (a copy from backup.mjs, or the live file) and
// prints one line per course. "over floor" is how far the fastest stored time is above the
// floor: a small number means honest runs are close to being refused, a large one means the
// floor could be raised. A course id found in the file but not in courses.mjs is listed too.
import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { COURSES } from '../courses.mjs';

/** [{ courseId, name, floorMs, fastestMs, players, overFloorMs }], courses.mjs order first. */
export function readFloors(file, courses = COURSES) {
  if (typeof file !== 'string' || file === ':memory:' || !existsSync(file)) throw Error('No database file at ' + file);
  const db = new DatabaseSync(file, { readOnly: true });
  let stored;
  try {
    stored = new Map(db.prepare('SELECT course_id AS courseId, MIN(ms) AS fastestMs, COUNT(*) AS players FROM bests GROUP BY course_id ORDER BY course_id')
      .all().map((row) => [row.courseId, { fastestMs: Number(row.fastestMs), players: Number(row.players) }]));
  } finally { db.close(); }
  const rows = Object.entries(courses).map(([courseId, course]) => {
    const found = stored.get(courseId);
    stored.delete(courseId);
    return { courseId, name: course.name, floorMs: course.floorMs, fastestMs: found?.fastestMs ?? null, players: found?.players ?? 0,
      overFloorMs: found ? found.fastestMs - course.floorMs : null };
  });
  for (const [courseId, found] of stored)
    rows.push({ courseId, name: '(not in courses.mjs)', floorMs: null, fastestMs: found.fastestMs, players: found.players, overFloorMs: null });
  return rows;
}

/** 62345 -> "1:02.345" */
export function clock(ms) {
  if (ms === null) return '-';
  const minutes = Math.floor(ms / 60_000);
  return `${minutes}:${(ms % 60_000 / 1000).toFixed(3).padStart(6, '0')}`;
}

export function formatFloors(rows) {
  const over = (ms) => (ms === null ? '-' : (ms < 0 ? '-' : '+') + (Math.abs(ms) / 1000).toFixed(3) + ' s');
  const table = [['course', 'name', 'floor', 'fastest', 'over floor', 'players'],
    ...rows.map((r) => [r.courseId, r.name, clock(r.floorMs), clock(r.fastestMs), over(r.overFloorMs), String(r.players)])];
  const widths = table[0].map((_, i) => Math.max(...table.map((line) => line[i].length)));
  return table.map((line) => line.map((cell, i) => (i >= 2 ? cell.padStart(widths[i]) : cell.padEnd(widths[i]))).join('  ').trimEnd()).join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [file, ...rest] = process.argv.slice(2);
  if (!file || rest.length) {
    console.error('Usage: node server/leaderboard/tools/floors.mjs <sqlite file>');
    process.exit(2);
  }
  try {
    console.log(formatFloors(readFloors(file)));
  } catch (error) {
    console.error('Could not read the times: ' + error.message);
    process.exit(1);
  }
}
