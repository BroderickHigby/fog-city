// Write turf.json for the Fort Mason sites in surfaces.json: the road segments that keep grass
// off each carriageway and its sidewalk, in the format of ../turf.json (ground.js reads
// `sites[id]`). Run after make-great-meadow.py:
//   node waterfront/landscape/fort-mason/make-turf.mjs
import fs from 'node:fs';
import { turfDocument } from '../make-turf.mjs';

const here = (name) => new URL(name, import.meta.url);
const sites = JSON.parse(fs.readFileSync(here('./surfaces.json')));
const roads = JSON.parse(fs.readFileSync(here('../../../public/tiles/sf/roads.json')));
const doc = turfDocument(sites, roads);
fs.writeFileSync(here('./turf.json'), JSON.stringify(doc) + '\n');
for (const [id, list] of Object.entries(doc.sites)) console.log(id, list.length, 'segments');
