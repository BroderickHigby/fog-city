// Run against a built waterfront preview. Each run has its own immutable directory.
import { chromium } from '@playwright/test';
import { readFile, writeFile, mkdir, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';

const [origin, output, recipe, option] = process.argv.slice(2);
const resume = option === '--resume';
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
if (!origin || !output) throw Error('Usage: node scripts/qa/waterfront/capture.mjs PREVIEW_URL NEW_DIRECTORY [CAMERAS_JSON]');
const data = await readFile(recipe ?? new URL('./views.json', import.meta.url), 'utf8');
const views = JSON.parse(data);
await mkdir(path.dirname(output), {recursive:true});
const progressPath=path.join(output,'capture-progress.json');
const manifestPath=path.join(output,'capture.json');
async function optionalRead(file) {
  try { return await readFile(file); } catch (e) { if (e.code!=='ENOENT') throw e; }
}
async function checkpoint(file, value) {
  const tmp=file+'.tmp';
  await writeFile(tmp,JSON.stringify(value,null,2));
  await rename(tmp,file);
}
const frozen=resume && await optionalRead(manifestPath);
if (frozen) {
  const complete=JSON.parse(frozen);
  if (complete.recipe!==digest(data)) throw Error('Completed capture has a different camera recipe');
  for (const v of views) {
    const file=await optionalRead(path.join(output,v.id+'.png'));
    if (!file || !complete.views[v.id] || complete.views[v.id].pngSha256 && complete.views[v.id].pngSha256!==digest(file))
      throw Error('Completed immutable capture is missing or corrupt: '+v.id);
  }
  console.log('Reused completed camera recipe ('+views.length+' views)');
  process.exit(0);
}
await mkdir(output,{recursive:resume});
const browser = await chromium.launch({channel:'chrome'});
try {
  const viewport = {width:1120, height:660};
  const page = await browser.newPage({viewport, deviceScaleFactor:1});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => {if(response.status() >= 400 && response.url().startsWith(new URL(origin).origin)) errors.push(response.status()+' '+response.url());});
  page.on('console', msg => {if (msg.type()==='error' && /shader|webgl|context lost/i.test(msg.text())) errors.push(msg.text());});
  await page.addInitScript(() => {
    let state=614239;
    Math.random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
  });
  const manifest={viewport,browser:browser.version(),recipe:digest(data),views:{},capturedAt:new Date().toISOString()};
  const progress=resume && await optionalRead(progressPath);
  if (progress) {
    const prior=JSON.parse(progress);
    const probe=await page.request.get(origin);
    const pageHTML=await probe.text();
    const script=pageHTML.match(/<script\b[^>]*type=["']module["'][^>]*src=["']([^"']+)/i)?.[1];
    if (prior.recipe===manifest.recipe && prior.entry===script && prior.browser===manifest.browser) {
      manifest.entry=prior.entry;
      for (const view of views) {
        const saved=prior.views[view.id];
        if (!saved?.pngSha256) continue;
        const bytes=await optionalRead(path.join(output,view.id+'.png'));
        if (bytes && saved.pngSha256===digest(bytes)) manifest.views[view.id]=saved;
      }
      console.log('Resumed '+Object.keys(manifest.views).length+' verified views');
    } else {
      await rename(output,output+'-superseded-'+Date.now());
      await mkdir(output);
    }
  }
  for (const view of views) {
    if (manifest.views[view.id]) continue;
    const url = new URL(origin);
    url.search = new URLSearchParams({weather:view.weather,perf:'1',buildingId:'survey',reviewCamera:view.pose.join(',')});
    if (view.sight) url.searchParams.set('sight',view.sight);
    if (view.start) url.searchParams.set('view',view.start);
    if (view.cab) url.searchParams.set('cab',view.cab);
    await page.goto(url.href);
    await page.waitForFunction(() => window.__waterfront?.info().mode==='intro',null,{timeout:100000});
    await page.addStyleTag({content:'body > :not(#world) { visibility:hidden!important }'});
    await page.waitForLoadState('networkidle',{timeout:45000});
    await page.waitForTimeout(1200);
    const info = await page.evaluate(async ()=>{
      // Measure at the same warmed camera, independently of navigation and asset download time.
      const times=[];
      await new Promise(resolve=>{
        let previous;
        function sample(t){if(previous!==undefined)times.push(t-previous);previous=t;
          if(times.length<72)requestAnimationFrame(sample);else resolve();}
        requestAnimationFrame(sample);
      });
      times.sort((a,b)=>a-b);
      const frameMs={median:times[35],p95:times[68],samples:times.length};
      const {camera,weather,draws,triangles}=window.__waterfront.info();
      const canvas=document.querySelector('#world canvas')??document.querySelector('canvas#world');
      const gl=canvas.getContext('webgl2');
      const ext=gl.getExtension('WEBGL_debug_renderer_info');
      return {camera,weather,draws,triangles,frameMs,gpu:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)};
    });
    if(info.weather!==view.weather || Math.hypot(...info.camera.map((n,i)=>n-view.pose[i]))>.15 || !info.triangles || errors.length)
      throw Error(view.id+' failed to render at its reference camera: '+JSON.stringify({info, errors}));
    const entry=await page.locator('script[type=module][src]').first().getAttribute('src');
    if (manifest.entry && manifest.entry!==entry) throw Error('Game bundle changed during capture');
    manifest.entry=entry;
    const framePath=path.join(output,view.id+'.png');
    const png=await page.screenshot();
    await writeFile(framePath+'.tmp',png);
    await rename(framePath+'.tmp',framePath);
    manifest.views[view.id]={...info,requestedPose:view.pose,regions:view.regions,pngSha256:digest(png)};
    if (resume) await checkpoint(progressPath,manifest);
    console.log(view.id);
  }
  await checkpoint(manifestPath,manifest);
  if (resume) await unlink(progressPath).catch(e=>{if(e.code!=='ENOENT') throw e;});
} finally { await browser.close(); }
