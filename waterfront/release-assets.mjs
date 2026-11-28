import path from 'node:path';
import fs from 'node:fs/promises';

async function rejectLinks(file) {
  if (await fs.realpath(file) !== file) throw Error('Linked release input: ' + file);
  if (!(await fs.lstat(file)).isDirectory()) return;
  for (const entry of await fs.readdir(file, {recursive: true, withFileTypes: true})) {
    if (entry.isSymbolicLink()) throw Error('Linked release input: ' + path.join(entry.parentPath, entry.name));
  }
}

export async function copyReleaseAssets(root, source, target) {
  // Check build inputs as well as copied files before a loader can resolve an external link.
  const repo = path.resolve(root, '..');
  for (const dir of ['waterfront', 'src', 'assets', 'content', 'pipeline']) await rejectLinks(path.join(repo, dir));
  for (const dir of ['models', 'textures', 'tiles/sf', 'audio', 'landmark-studies/building-fronts'])
    await rejectLinks(path.join(source, dir));

  // Reviewed project-relative paths also work in a source archive without Git.
  // New untracked files alongside a shipped prop never enter the public build.
  const inventory = await fs.readFile(path.join(root, 'public-assets.txt'), 'utf8');
  for (const file of inventory.trim().split(/\r?\n/)) {
    if (!file || path.posix.normalize(file) !== file || path.isAbsolute(file) || file.startsWith('..') || file.includes('\\'))
      throw Error('Invalid public asset path: ' + file);
    const input = path.join(source, file);
    if (await fs.realpath(input) !== input || !(await fs.lstat(input)).isFile())
      throw Error('Linked or invalid release input: ' + file);
    const dest = path.join(target, file);
    await fs.mkdir(path.dirname(dest), {recursive: true});
    await fs.copyFile(input, dest, fs.constants.COPYFILE_EXCL);
  }
}
