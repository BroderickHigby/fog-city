import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const run = promisify(execFile);

// Reuse the textured mid bodies and UVs. Reduce the embedded atlases only here,
// leaving more resolution for the normals that pick up the panel seams.
export async function compactMaps(document) {
  for (const map of document.getRoot().listTextures()) {
    const size = map.getName().endsWith('_normal') ? 768 : 512;
    const job = run(
      'magick',
      [
        '-limit',
        'thread',
        '1',
        'webp:-',
        '-filter',
        'Triangle',
        '-resize',
        size + 'x' + size + '>',
        '-strip',
        '-quality',
        '86',
        '-define',
        'webp:method=5',
        'webp:-',
      ],
      { encoding: 'buffer', timeout: 12000 },
    );
    job.child.stdin.end(map.getImage());
    map.setImage((await job).stdout);
  }
}
