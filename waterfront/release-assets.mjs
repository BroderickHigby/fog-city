import path from 'node:path';
import fs from 'node:fs/promises';

const frontage = [
  'chinese-six-companies', 'haight-ashbury-doolan', 'klockars-blacksmith',
  'mangrum-otter', 'mission-bowling-club', 'strand-theater', 'tosca-cafe',
];
const sounds = ['door-close', 'horn', 'step-1', 'step-2', 'step-3', 'step-4'];
const publicAssets = [
  'models', 'textures', 'tiles',
  ...sounds.map(id => 'audio/' + id + '.mp3'),
  ...frontage.map(id => 'landmark-studies/building-fronts/' + id + '.webp'),
  'landmark-studies/city/street-sites.json',
];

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
  for (const item of publicAssets) await rejectLinks(path.join(source, item));
  const retiredFounder = path.join(source, 'models', 'player.glb');
  for (const item of publicAssets) {
    const destination = path.join(target, item);
    await fs.mkdir(path.dirname(destination), {recursive: true});
    await fs.cp(path.join(source, item), destination, {recursive: true, force: false, errorOnExist: true, filter: file => file !== retiredFounder});
  }
}
