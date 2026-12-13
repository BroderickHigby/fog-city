// Node export of the browser cast for the native game. Use the same corrected
// street trees, poles, junctions and graded ground the opening race sees.
import { readFile } from 'node:fs/promises';
import { loadWorld } from '../world.mjs';
import { makeCurbs } from '../curbs.mjs';
import { trimJunctionCurbs } from '../embarcadero/curbs.mjs';
import { OPENING_COURSE } from '../sticky/opening-course.mjs';
import { buildCourse } from './courses.mjs';
import { fanObstacles, planFans } from './fans.mjs';

export async function fanCity() {
  const tiles = new URL('../../public/tiles/sf/', import.meta.url);
  const { world, route, roads, streetJson } = await loadWorld(async url =>
    new Response(await readFile(new URL(String(url).split('/').at(-1), tiles))));
  const { segments } = trimJunctionCurbs(makeCurbs(route, roads, world), { roads, world });
  const course = buildCourse(roads, OPENING_COURSE);
  const blocked = fanObstacles(course, world, (await streetJson('street-markings.json')).junctions);
  return { course, segments, blocked };
}

export async function openingFans() {
  const { course, segments, blocked } = await fanCity();
  return planFans(course, segments, blocked);
}
