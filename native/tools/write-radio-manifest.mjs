// Pin the original CC0 WAV downloads used by the in-car stations.
//   node native/tools/write-radio-manifest.mjs [copy-root] [out.json]
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO, externalFolder } from './target-folder.mjs';

const [root = process.env.EO_RADIO_ROOT || externalFolder('radio'),
  out = join(REPO, 'native', 'assets', 'radio-manifest.json')] = process.argv.slice(2);
const source = 'https://kaino.dev';
const tracks = [
  ['Bay Jazz', 'Tidal Satellite', 'bay-jazz/tidal-satellite.wav', 'jazz-04', 18],
  ['Bay Jazz', 'Quiet Voltage', 'bay-jazz/quiet-voltage.wav', 'jazz-07', 19],
  ['Sunset Circuit', 'Quiet Spark', 'sunset-circuit/quiet-spark.wav', 'tech-explainer-01', 22],
  ['Sunset Circuit', 'Drifting Anthem', 'sunset-circuit/drifting-anthem.wav', 'tech-explainer-06', 22],
];

const files = tracks.map(([station, title, path, id, page]) => {
  const wav = readFileSync(join(root, path));
  if (wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error(`${path}: expected a RIFF WAV file`);
  }
  return {
    station,
    title,
    artist: 'Kainotomic',
    path,
    bytes: wav.length,
    sha256: createHash('sha256').update(wav).digest('hex'),
    url: `${source}/api/library/music/${id}/download?format=wav`,
    source_page: `${source}/library/music?page=${page}#asset-${id}`,
    license: 'CC0-1.0',
  };
});

writeFileSync(out, `${JSON.stringify({ version: 1, files }, null, 2)}\n`);
console.log(`wrote ${out}: ${files.length} tracks`);
