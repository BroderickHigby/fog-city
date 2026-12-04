// A functional cold Drive and delayed-garage regression for hosted Linux Chromium.
// Use a public-release build, a fresh browser profile per case, and the real / entry.
// Logs and screenshots are cloud QA evidence. SwiftShader timings do not measure a Mac.
import assert from 'node:assert/strict';
import { mkdir, writeFile, access } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import path from 'node:path';
import os from 'node:os';
import { chromium } from '@playwright/test';
import { preview } from 'vite';

const {values} = parseArgs({options:{ site:{type:'string'}, out:{type:'string'}, help:{type:'boolean'} }});
if (values.help) {
  console.log('On hosted Linux CI, run node scripts/qa/waterfront/cloud-drive.mjs --site <portable build> --out <proof directory>');
  process.exit(0);
}
if (!values.site || !values.out) throw Error('Both --site and --out are required.');
if (process.platform !== 'linux' || process.env.CI !== 'true') throw Error('Run the game on a hosted Linux CI runner.');
const site=path.resolve(values.site), out=path.resolve(values.out);
await access(path.join(site,'index.html')); await mkdir(out,{recursive:true});
const timeout=180_000;
const server=await preview({configFile:false, root:path.dirname(site), publicDir:false, base:'/',
  build:{outDir:site},preview:{host:'127.0.0.1',port:0,open:false}});
const origin='http://127.0.0.1:'+server.httpServer.address().port;
const run={profile:'Hosted Linux Chromium, ANGLE SwiftShader software WebGL', scope:'Functional results. Elapsed times do not estimate hardware Safari startup or FPS.',
  head:process.env.TESTED_SHA ?? process.env.GITHUB_SHA ?? null, platform:process.platform, arch:os.arch(), cpus:os.availableParallelism(), cases:[]};
const json=(file,value)=>writeFile(path.join(out,file),JSON.stringify(value,null,2)+'\n');
let browser;
async function probe(kind) {
  const delayed=kind==='delayed-garage', context=await browser.newContext({viewport:{width:840,height:520},deviceScaleFactor:1,serviceWorkers:'block'});
  const page=await context.newPage();
  const result={kind, entry:'/', errors:[], failedRequests:[], screenshots:[], passed:false};
  run.cases.push(result);
  let release=()=>{}, requestSeen=false;
  const barrier=new Promise(ok=>release=ok);
  if(delayed) await page.route('**/city-assets/models/pier39-garage.glb',async route=>{
    requestSeen=true;
    await barrier;
    try { await route.continue(); } catch(err) { if(!page.isClosed()) result.errors.push(String(err)); }
  });
  page.on('pageerror',e=>result.errors.push(e.message));
  page.on('response',r=>{if(r.url().startsWith(origin+'/') && r.status()>=400) result.failedRequests.push([r.status(),new URL(r.url()).pathname]);});
  page.on('requestfailed', r=>{if(r.url().startsWith(origin+'/'))result.failedRequests.push([r.failure()?.errorText??'failed',new URL(r.url()).pathname]);});
  async function image(label) {
    const file=kind+'-'+label+'.png';
    await page.screenshot({path:path.join(out,file),timeout:30_000});result.screenshots.push(file);
  }
  await page.addInitScript(() => {
    // A city load can exceed Chromium's default resource timing buffer before Drive.
    performance.setResourceTimingBufferSize(10000);
    const d=window.__cloudDriveObservation={};
    document.addEventListener('click',e=>{
      if(e.target.closest?.('#drive') && d.driveClickMs==null)d.driveClickMs=performance.now();
    },true);
    function observe() {
      if(!document.body)return;
      if(document.body.classList.contains('playing') && d.firstDriveMs==null){
        d.firstDriveMs=performance.now(); d.gate=window.__airPerf?.info()?.ready ?? null;
        d.garageTransferred=performance.getEntriesByType('resource').some(r=>new URL(r.name).pathname.endsWith('/models/pier39-garage.glb') && r.responseEnd>0);
      }
      const mph=Number(document.getElementById('speed')?.textContent);
      if(d.firstDriveMs!=null && d.firstMotionMs==null && mph>0){d.firstMotionMs=performance.now();d.firstMph=mph;}
    }
    document.addEventListener('DOMContentLoaded',()=>{
      new MutationObserver(observe).observe(document.body,{attributes:true,attributeFilter:['class']});
      const speed=document.getElementById('speed');
      if(speed)new MutationObserver(observe).observe(speed,{childList:true,characterData:true,subtree:true});
      observe();
    },{once:true});
  });
  try{
    await page.goto(origin+'/',{waitUntil:'domcontentloaded',timeout});
    assert.equal(new URL(page.url()).search,'');assert.equal(new URL(page.url()).pathname,'/');
    await page.locator('#drive').click({timeout});
    if(delayed){
      await page.waitForFunction(()=>window.__airPerf?.info()?.ready?.driveStart?.reason==='near landmark pier39-garage' ||
        window.__cloudDriveObservation.firstDriveMs!=null,null,{timeout:45_000});
      result.withheld = await page.evaluate(()=>({atMs:performance.now(),eligible:window.__cloudDriveObservation.firstDriveMs!=null,
        ready:window.__airPerf?.info()?.ready??null,visible:!document.querySelector('#intro').hidden}));
      assert.ok(requestSeen,'Expected the actual Pier 39 GLB request in this fresh context');
      assert.ok(result.withheld.visible && !result.withheld.eligible,'Drive opened while the nearby surveyed garage model was held');
      assert.equal(result.withheld.ready.driveStart.reason,'near landmark pier39-garage');
      await image('held');release();
    }
    await page.waitForFunction(()=>window.__cloudDriveObservation.firstDriveMs!=null,null,{timeout});
    if(delayed){
      // Keep the cab stationary for the photograph. The game's own read-only picker
      // returns the material/mesh names at the visible facade; a stand-in cannot match.
      await image('drive');
      result.picks=await page.evaluate(()=>{
        const hits=[];
        for(const [x,y] of [[-.88,.65],[-.78,.42],[-.92,.28],[-.62,.18],[-.52,.12]]){
          const pick=window.__loadGate?.pick?.(x,y)??[];
          hits.push({x,y,pick});
          if (pick.slice(0,1).some(h=>/^pier39_garage_(?:concrete|timber_guard|galvanised|parapet|blue_paint|ribbed_concrete)/.test(h.name))) break;
        }
        return hits;
      });
      assert.ok(result.picks.some(r=>r.pick[0]?.name?.startsWith('pier39_garage_')),'No surveyed garage mesh was the first hit on the visible facade');
    }
    await page.keyboard.down('w');
    try{await page.waitForFunction(()=>window.__cloudDriveObservation.firstMotionMs!=null,null,{timeout:40_000});}
    finally{await page.keyboard.up('w');}
    if(!delayed) await image('motion');
    assert.deepEqual(result.errors,[]);
    assert.deepEqual(result.failedRequests,[]);
    result.observation=await page.evaluate(()=>window.__cloudDriveObservation);
    if(delayed){
      assert.ok(result.observation.gate?.driveStart?.ready && result.observation.garageTransferred,
        'Ordinary Drive opened without a completed local view and the real garage response');
      assert.equal(result.observation.gate.hold.forced,0);
      assert.ok(Math.hypot(result.observation.gate.driveStart.centre.x+1592.83,
        result.observation.gate.driveStart.centre.z+1356.87)<8,'Gate ran on the preliminary spawn instead of the Beach Street opening grid');
    }
    result.passed=true;
  } catch(e){
    result.failure=String(e.stack??e);
    try{await image('failure');}catch{}
  } finally{
    release();
    try{result.observation??=await page.evaluate(()=>window.__cloudDriveObservation);
      result.lastGate=await page.evaluate(()=>window.__airPerf?.info()?.ready??null);}catch{}
    await json(kind+'.json',result); await context.close();
  }
}
try {
  browser=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--mute-audio']});
  run.chromium=browser.version();
  await probe('ordinary'); await probe('delayed-garage');
  for(const r of run.cases)console.log(r.kind, r.passed?'PASS':'FAIL',r.observation?.firstMotionMs??'no motion',r.failure??'');
  if(run.cases.some(r=>!r.passed))process.exitCode=1;
} catch(e){run.error=String(e.stack??e);process.exitCode=1;console.error(run.error);}
finally{await browser?.close();await server.close();await json('summary.json',run);}
