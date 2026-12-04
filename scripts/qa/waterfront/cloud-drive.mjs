// A functional cold Drive and delayed-garage regression for hosted Linux Chromium.
// Use a public-release build, a fresh browser profile per case, and the real / entry.
// Logs and screenshots are cloud QA evidence. SwiftShader timings do not measure a Mac.
import { mkdir, writeFile, access } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import path from 'node:path';
import os from 'node:os';
import { chromium } from '@playwright/test';
import { preview } from 'vite';
import { entryResult, qualityResult } from './cloud-drive-verdict.mjs';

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
    const d=window.__cloudDriveObservation={documentStart:location.href};
    window.__cloudReadQuality=()=>{const q=window.__airPerf?.info?.();
      return q?{level:q.level,source:q.source,step:q.step,steps:q.steps?.map(s=>({...s})),pixelRatio:q.pixelRatio,shadowEvery:q.shadowEvery}:null;};
    document.addEventListener('click',e=>{
      if(e.target.closest?.('#drive') && d.driveClickMs==null){
        d.driveClickMs=performance.now(); d.qualityAtClick=window.__cloudReadQuality();
      }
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
  const failedChecks=[];
  const check=(pass,reason)=>{if(!pass)failedChecks.push(reason);};
  if(delayed)result.garage={status:'inconclusive',notes:[]};
  try{
    // quality.js can write ?quality=low with history.replaceState before DOMContentLoaded.
    // Keep the actual plain entry and the later displayed URL as separate observations.
    const requested=origin+'/';
    const response=await page.goto(requested,{waitUntil:'domcontentloaded',timeout});
    result.navigationResponse=response?.url()??null;
    await page.locator('#drive').click({timeout});
    const click=await page.evaluate(()=>window.__cloudDriveObservation);
    result.entryCheck=entryResult(origin,requested,click.documentStart,page.url(),click.qualityAtClick);
    check(result.entryCheck.passed,'Unexpected document or URL flags in ordinary entry');
    if(delayed){
      try{
        await page.waitForFunction(()=>window.__airPerf?.info()?.ready?.driveStart?.reason==='near landmark pier39-garage' ||
          window.__cloudDriveObservation.firstDriveMs!=null,null,{timeout:45_000});
      }catch(e){result.garage.notes.push('No decisive gate state during withholding: '+e.message);}
      result.withheld=await page.evaluate(()=>({atMs:performance.now(),eligible:window.__cloudDriveObservation.firstDriveMs!=null,
        ready:window.__airPerf?.info()?.ready??null,visible:!document.querySelector('#intro').hidden}));
      result.withheld.requestSeen=requestSeen;
      const wasHeld=result.withheld.visible && !result.withheld.eligible &&
        result.withheld.ready?.driveStart?.reason==='near landmark pier39-garage';
      if(requestSeen && result.withheld.eligible)result.garage.notes.push('Drive opened while the garage response remained withheld.');
      if(!requestSeen || !wasHeld)result.garage.notes.push('No positive confirmation that the ordinary gate waited for the garage.');
      if(requestSeen && result.withheld.eligible)result.garage.status='failed';
      if(wasHeld){try{await image('held');}catch(e){result.garage.notes.push('Held-view screenshot failed: '+e.message);}}
      release();
    }
    await page.waitForFunction(()=>window.__cloudDriveObservation.firstDriveMs!=null,null,{timeout});
    if(delayed){
      // Observe the stationary garage without making a missed ray abort the motion test.
      try{
        await image('drive');
        result.picks=await page.evaluate(()=>{
          const hits=[];
          for(const [x,y] of [[-.88,.65],[-.78,.42],[-.92,.28],[-.62,.18],[-.52,.12]]){
            const pick=window.__loadGate?.pick?.(x,y)??[];
            hits.push({x,y,pick});
            if(pick[0]?.name?.startsWith('pier39_garage_'))break;
          }
          return hits;
        });
      }catch(e){result.garage.notes.push('Visual evidence unavailable: '+e.message);}
    }
    await page.keyboard.down('w');
    try{await page.waitForFunction(()=>window.__cloudDriveObservation.firstMotionMs!=null,null,{timeout:40_000});}
    finally{await page.keyboard.up('w');}
    if(!delayed) await image('motion');
    result.observation=await page.evaluate(()=>window.__cloudDriveObservation);
    if(delayed){
      const hold=result.withheld, drive=result.observation;
      const onGrid=drive.gate?.driveStart?.centre && Math.hypot(drive.gate.driveStart.centre.x+1592.83,drive.gate.driveStart.centre.z+1356.87)<8;
      const pixels=result.picks?.some(r=>r.pick[0]?.name?.startsWith('pier39_garage_'))??false;
      const proof=hold.requestSeen && hold.visible && !hold.eligible && hold.ready?.driveStart?.reason==='near landmark pier39-garage' &&
        drive.gate?.driveStart?.ready && drive.garageTransferred && drive.gate.hold.forced===0 && onGrid && pixels;
      if(proof)result.garage.status='passed';
      Object.assign(result.garage,{gateReadyAtDrive:drive.gate?.driveStart?.ready??null,assetReceivedAtDrive:drive.garageTransferred,
        actualOpeningGrid:!!onGrid,authoredMeshInView:pixels});
      check(proof,'Garage protection '+result.garage.status+'; see the separate gate/mesh evidence.');
    }
    check(!result.errors.length && !result.failedRequests.length,'Unexpected page or network errors');
    result.passed=failedChecks.length===0;
    if(failedChecks.length)result.failure=failedChecks.join(' ');
  } catch(e){
    result.failure=String(e.stack??e);
    try{await image('failure');}catch{}
  } finally{
    release();
    try{result.observation??=await page.evaluate(()=>window.__cloudDriveObservation);
      result.lastGate=await page.evaluate(()=>window.__airPerf?.info()?.ready??null);}catch{}
    let finalQuality=null;
    try{finalQuality=await page.evaluate(()=>window.__cloudReadQuality?.()??null);}catch{}
    result.quality=qualityResult(result.observation?.qualityAtClick??null,finalQuality);
    result.motionVerdict=result.observation?.firstMotionMs!=null?'observed':'not observed';
    if(result.quality.runtimeReduction==='observed'){
      result.passed=false;result.failure=[result.failure,'Rendering quality decreased during the observed session.'].filter(Boolean).join(' ');
    }
    await json(kind+'.json',result); await context.close();
  }
}
try {
  browser=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--mute-audio']});
  run.chromium=browser.version();
  await probe('ordinary'); await probe('delayed-garage');
  run.verdicts={
    ordinaryFirstMotion:run.cases[0]?.motionVerdict ?? 'not observed',
    garage:run.cases[1]?.garage?.status ?? 'inconclusive',
    quality:run.cases.map(r=>({case:r.kind,coverage:r.quality.highQualityCoverage,reduction:r.quality.runtimeReduction})),
  };
  for(const r of run.cases)console.log(r.kind,r.passed?'functional PASS':'functional FAIL',r.motionVerdict,
    r.observation?.firstMotionMs??'-',r.quality.highQualityCoverage,r.failure??'');
  if(run.cases.some(r=>!r.passed))process.exitCode=1;
} catch(e){run.error=String(e.stack??e);process.exitCode=1;console.error(run.error);}
finally{await browser?.close();await server.close();await json('summary.json',run);}
