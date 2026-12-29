import { mkdir } from 'node:fs/promises';
import path from 'node:path';

// One take per directory. Refuse an existing directory or symlink, including an earlier, longer take.
export async function frameDirectory(dir) {
  await mkdir(path.dirname(dir), { recursive: true });
  await mkdir(dir);
}

export function frameSize(size, fps) {
  const [w, h] = size.split('x').map(Number);
  if (!/^\d+x\d+$/.test(size) || ![w, h].every(n => Number.isSafeInteger(n) && n > 0)) throw Error('Expected a positive width x height');
  if (!Number.isFinite(fps) || fps < 1) throw Error('Expected at least 1 fps');
  return [w, h];
}
