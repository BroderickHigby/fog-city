// Completeness is checked on both sides independently of the existing pixel comparison.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

export function selectIds(defs, only, index, count) {
  if (!Number.isInteger(index) || !Number.isInteger(count) || count < 1 || index < 0 || index >= count) throw Error('Invalid shard');
  const ids = defs.map(view => view.id);
  if (new Set(ids).size !== ids.length) throw Error('Duplicate camera IDs in recipe');
  const requested = only.trim() ? only.split(',').map(x => x.trim()) : ids;
  if (requested.some(x => !ids.includes(x)) || new Set(requested).size !== requested.length) {
    throw Error('Unknown, empty or duplicate camera ID in selection: ' + only);
  }
  // Keep camera order identical across branches, and keep consecutive views together.
  const list = ids.filter(id => requested.includes(id));
  const size = Math.ceil(list.length / count);
  return list.slice(index * size, (index + 1) * size);
}
const json = path => JSON.parse(readFileSync(path, 'utf8'));

export function inspect(dir, expected) {
  const faults = [];
  let m;
  try { m = json(join(dir,'capture.json')); }
  catch (e) { return {views:0, faults:['Missing or unreadable capture.json: ' + e.message]}; }
  const unexpected = Object.keys(m.views ?? {}).filter(id => !expected.includes(id));
  if (unexpected.length) faults.push('Unexpected records: ' + unexpected.join(', '));
  for (const id of expected) {
    const row = m.views?.[id];
    if (!row) { faults.push(id + ': no capture record'); continue; }
    if (row.error || row.errors?.length) faults.push(id + ': ' + [row.error, ...(row.errors ?? [])].filter(Boolean).join(' | ').slice(0,1000));
    if (row.unsettled || row.settled !== true) faults.push(id + ': scene or steady frame check did not settle');
    if (!(row.draws > 0 && row.triangles > 0)) faults.push(id + ': empty renderer counts');
    const file = join(dir,id+'.png');
    if (!existsSync(file) || !row.pngSha256) faults.push(id + ': missing screenshot or checksum');
    else if (createHash('sha256').update(readFileSync(file)).digest('hex') !== row.pngSha256) faults.push(id + ': screenshot checksum mismatch');
  }
  return {views:Object.keys(m.views ?? {}).length, browser:m.browser, viewport:m.viewport, hold:m.hold, faults};
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [mode, dir, only, i, count] = process.argv.slice(2);
  if (mode === 'select') {
    const defs = json(resolve('scripts/qa/waterfront/postcards.json'));
    console.log(selectIds(defs,only,Number(i),Number(count)).join(','));
  } else if (mode === 'result') {
    const expected = readFileSync(join(dir,'ids.txt'),'utf8').trim().split(',');
    const arms = Object.fromEntries(['parent','guarded'].map(name=>[name,inspect(join(dir,name),expected)]));
    let comparison;
    try { comparison=json(join(dir,'compare','results.json')); } catch {}
    const codes=json(join(dir,'exit-codes.json'));
    const issues=Object.values(arms).flatMap(a=>a.faults);
    if (JSON.stringify(arms.parent.viewport)!==JSON.stringify(arms.guarded.viewport) || arms.parent.browser!==arms.guarded.browser || !arms.parent.hold || !arms.guarded.hold) issues.push('Browser, viewport or hold mismatch');
    if (!comparison || comparison.results?.length!==expected.length) issues.push('Comparison report missing or incomplete');
    const incomplete=issues.length>0 || codes.parent!==0 || codes.guarded!==0 || codes.compare===2;
    const result={expected, arms, codes, issues, counts:comparison?.counts, verdict:incomplete?'inconclusive':codes.compare?'regression':'passed'};
    const rows=comparison?.results??[];
    const counts=Object.fromEntries([...new Set(rows.map(r=>r.verdict))].map(v=>[v,rows.filter(r=>r.verdict===v).length]));
    result.counts=counts;
    writeFileSync(join(dir,'evidence.json'),JSON.stringify(result,null,2)+'\n');
    const summary=['### Postcard shard', '', '**'+result.verdict+'** — '+expected.length+' requested camera(s).', '', 'Classification counts: '+JSON.stringify(counts), '',
      ...issues.slice(0,12).map(x=>'- '+x.replaceAll('\n',' ')), '', 'Full PNGs, camera/settle records, counts and comparison under the artifact for this shard.', ''];
    writeFileSync(join(dir,'summary.md'),summary.join('\n')); console.log(summary.join('\n'));
    process.exitCode=incomplete?2:codes.compare?1:0;
  } else throw Error('Use select or result');
}
