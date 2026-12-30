// node run.mjs URL OUT [engine] : PR 878 on the live site: paint in the garage, bodies of people, Y on a mission's result. Never merge.
import { createRequire } from 'node:module';
import fs from 'node:fs';
const pw = createRequire(process.cwd()+'/x.js')('@playwright/test');
const [url,out,engine='chromium']=process.argv.slice(2); fs.mkdirSync(out,{recursive:true});
const T0=Date.now(), log=(...a)=>console.log(((Date.now()-T0)/1000|0)+'s',engine,...a);
const b=await pw[engine].launch(engine==='chromium'?{executablePath:process.env.CHROME||undefined,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--mute-audio']}:{headless:false});
const p=await (await b.newContext({viewport:{width:960,height:600}})).newPage(); p.setDefaultTimeout(400000);
let errors=0; const warned=[]; p.on('pageerror',e=>{errors++;log('ERR',e.message.slice(0,200));}); p.on('crash',()=>{log('crash');process.exit(3);});
p.on('console',m=>{ if(/crowd model|driver unavailable|body|unavailable/i.test(m.text())){warned.push(m.text().slice(0,200));log('WARN',m.text().slice(0,200));} });
await p.route('**/mp/quick*',r=>r.abort());
await p.addInitScript(()=>{const B=Array.from({length:17},()=>({pressed:false,value:0}));window.__pad=B;const pad={connected:true,id:'Xbox Wireless Controller (STANDARD GAMEPAD)',index:0,mapping:'standard',axes:[0,0,0,0],buttons:B,get timestamp(){return performance.now();}};Navigator.prototype.getGamepads=()=>[pad,null,null,null];});
const shot=n=>p.screenshot({path:`${out}/${engine}-${n}.jpg`,type:'jpeg',quality:72,timeout:300000});
const until=(f,ms=200000)=>p.waitForFunction(f,null,{timeout:ms,polling:300});
const hold=(i,on)=>p.evaluate(([i,on])=>{__pad[i]={pressed:on,value:+on};},[i,on]);
const frames=n=>p.evaluate(async n=>{for(let i=0;i<n;i++)await new Promise(requestAnimationFrame);},n); // (a frame takes 1 to 7 s on GitHub's machines: a press shorter than that is no press)
const press=async(i,ms=900)=>{await hold(i,true);await p.waitForTimeout(ms);await frames(3);await hold(i,false);await frames(3);};
const mission=()=>p.evaluate(()=>{const s=globalThis.__fogMissions?.state?.()??{};const f=globalThis.__fogMissions;return {id:s.id??f?.live?.()??null,phase:s.phase??f?.phase?.()??null,mode:window.__waterfront.info().mode,buttons:[...document.querySelectorAll('#mission-result .row button')].map(x=>x.textContent)};});
try {
  await p.goto(url+'?perf=1&view=ferry&weather=clear&quality=low&analytics=off');
  await until(()=>window.__waterfront?.info().mode==='intro'&&!document.getElementById('drive').disabled,400000);
  await p.evaluate(()=>document.getElementById('drive').click());
  await until(()=>window.__waterfront.info().mode==='driver'&&globalThis.fogCityProgress&&globalThis.__fogMissions,400000); log('driver');
  await p.evaluate(()=>{fogCityProgress.open('paint');});
  await until(()=>fogCityProgress.info().garage.loaded&&(fogCityProgress.info().garage.turntable?.draws??0)>1); log('garage',JSON.stringify(await p.evaluate(()=>{const g=fogCityProgress.info().garage;return {shown:g.shown,table:g.turntable};}))); await shot('1-garage-at-once');
  await p.waitForTimeout(15000); await shot('2-garage-later'); await p.evaluate(()=>fogCityProgress.close());
  await p.waitForTimeout(30000); log('people',JSON.stringify(await p.evaluate(()=>window.__waterfront.info().crowd??null)).slice(0,300)); await shot('3-street');
  log('mission keys',JSON.stringify(await p.evaluate(()=>Object.keys(globalThis.__fogMissions))));
  log('began',await p.evaluate(()=>{const f=globalThis.__fogMissions;return f.play('bomb')??null;}),JSON.stringify(await mission()));
  await until(()=>{const n=document.getElementById('mission-result');return n&&n.checkVisibility()&&n.querySelectorAll('.row button').length>1;},600000);
  await press(5,2500); log('card',JSON.stringify(await mission())); await shot('4-result');
  await press(3); await p.waitForTimeout(3000); log('after Y',JSON.stringify(await mission())); await shot('5-after-y');
} catch(e){ log('FAIL',e.message.slice(0,400)); await shot('fail').catch(()=>{}); }
log('page errors',errors,'body warnings',warned.length); await b.close();
