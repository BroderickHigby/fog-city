// Run from the repository root against two served builds on the same machine.
import {spawnSync} from 'node:child_process';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const [reference,candidate,folder,recipe]=process.argv.slice(2);
if(!reference||!candidate||!folder)throw Error('Usage: node scripts/qa/waterfront/check.mjs REFERENCE_URL CANDIDATE_URL NEW_RESULTS_DIRECTORY [CAMERAS_JSON]');
const here=path.dirname(fileURLToPath(import.meta.url)),out=path.resolve(folder);
const python=process.env.PYTHON || 'python3';
const imageDependencies=spawnSync(python,['-c','import numpy; from PIL import Image, ImageFilter'],{encoding:'utf8'});
if(imageDependencies.status!==0) {
  console.error('Set PYTHON to an interpreter with NumPy and Pillow for the waterfront camera comparison.');
  console.error(imageDependencies.error?.message ?? imageDependencies.stderr.trim());
  process.exit(1);
}
await mkdir(out,{recursive:false});
const results={reference,candidate,checks:[],frameReview:[]};
function run(name,file,args,tool=process.execPath) {
  const {status,error}=spawnSync(tool,[file,...args],{stdio:'inherit'});
  results.checks.push({name,exit:status,error:error?.message});
  return status===0;
}
run('TypeScript',path.resolve('node_modules/typescript/bin/tsc'),['--noEmit']);
// Several suites time a city build. Running a build on every host core
// simultaneously measures memory contention instead of scene construction.
run('Waterfront tests','--test',['--test-concurrency=4','waterfront/**/*.spec-node.mjs']);
run('Map coverage',path.join(here,'city-coverage.mjs'),[path.join(out,'coverage.json')]);
function capture(url,side) { return run(side,path.join(here,'capture.mjs'),[url,path.join(out,side),...(recipe?[recipe]:[])]); }
const baseline=capture(reference,'reference'),current=capture(candidate,'candidate');
if(baseline && current) {
  run('Protected image regions',path.join(here,'compare.py'),['reference','candidate','comparison'].map(d=>path.join(out,d)),python);
  const [a,b]=await Promise.all(['reference','candidate'].map(async d=>JSON.parse(await readFile(path.join(out,d,'capture.json'),'utf8'))));
  if(a.browser===b.browser && a.recipe===b.recipe)for(const [id,v] of Object.entries(a.views)){
    const now=b.views[id];
    if(!now || v.gpu!==now.gpu)continue;
    // A sustained slowdown and a worse tail together trigger review on variable desktop GPUs.
    if(now.frameMs.median>v.frameMs.median*1.18+2 && now.frameMs.p95>v.frameMs.p95*1.22+3)
      results.frameReview.push({id,before:v.frameMs,after:now.frameMs});
  }
}
run('Four seeded drives',path.join(here,'drive.mjs'),[candidate,path.join(out,'drives'),'20261127']);
run('Manual reverse and grip recovery',path.join(here,'handling.mjs'),[candidate,path.join(out,'handling.json')]);
run('Water recovery and Bay FM',path.join(here,'water-radio.mjs'),[candidate,path.join(out,'water-radio')]);
await writeFile(path.join(out,'summary.json'),JSON.stringify(results,null,2));
const failed=results.checks.filter(c=>c.exit!==0);
console.log(failed.length+' failed checks, '+results.frameReview.length+' cameras needing frame-time review. '+out);
if(failed.length || results.frameReview.length)process.exitCode=1;
