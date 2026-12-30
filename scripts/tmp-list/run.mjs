// node run.mjs URL OUT : a controller beside the list "What next?" after a race that was left. Never merge.
import { createRequire } from 'node:module';
import fs from 'node:fs';
const { chromium } = createRequire(process.cwd()+'/x.js')('@playwright/test');
const [url,out]=process.argv.slice(2); fs.mkdirSync(out,{recursive:true});
const T0=Date.now(), log=(...a)=>console.log(((Date.now()-T0)/1000|0)+'s',...a);
const b=await chromium.launch({executablePath:process.env.CHROME||undefined,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--mute-audio']});
const p=await (await b.newContext({viewport:{width:1280,height:720}})).newPage(); p.setDefaultTimeout(400000);
let errors=0; p.on('pageerror',e=>{errors++;log('ERR',e.message.slice(0,200));}); p.on('crash',()=>{log('crash');process.exit(3);});
await p.route('**/mp/quick*',r=>r.abort());
await p.addInitScript(()=>{const B=Array.from({length:17},()=>({pressed:false,value:0}));window.__pad=B;const pad={connected:true,id:'Xbox Wireless Controller (STANDARD GAMEPAD)',index:0,mapping:'standard',axes:[0,0,0,0],buttons:B,get timestamp(){return performance.now();}};Navigator.prototype.getGamepads=()=>[pad,null,null,null];});
const st=()=>p.evaluate(()=>{const R=globalThis.__fogRaceEnd,i=window.__waterfront.info(),v=R?.view?.();return {list:R?.up?.()??null,lit:v?.label??null,race:i.race?.phase,hail:document.getElementById('hail')?.hidden?null:document.getElementById('hail')?.textContent,mph:Math.round((i.speed??i.car?.speed??0)*2.237),foot:Boolean(i.walking??i.onFoot??i.walker)};});
const hold=(i,on)=>p.evaluate(([i,on])=>{__pad[i]={pressed:on,value:+on};},[i,on]);
const frames=n=>p.evaluate(async n=>{for(let i=0;i<n;i++)await new Promise(requestAnimationFrame);},n); // (a frame takes 1 to 7 s on GitHub's machines: a press shorter than that is no press)
const press=async(i,ms=900)=>{await hold(i,true);await p.waitForTimeout(ms);await frames(3);await hold(i,false);await frames(3);};
const shot=n=>p.screenshot({path:`${out}/${n}.jpg`,type:'jpeg',quality:72,timeout:300000});
const until=(f,ms=200000)=>p.waitForFunction(f,null,{timeout:ms,polling:300});
await p.goto(url+'?perf=1&view=ferry&weather=clear&quality=low&analytics=off');
await until(()=>window.__waterfront?.info().mode==='intro'&&!document.getElementById('drive').disabled,400000);
await p.evaluate(()=>document.getElementById('drive').click());
await until(()=>window.__waterfront.info().mode==='driver'&&globalThis.__fogRaceEnd,400000); await p.waitForTimeout(6000);
log('driver',JSON.stringify(await st()));
const race=async()=>{ for(let k=0;k<4;k++){ if(['racing','grid','countdown'].includes((await st()).race))return; await press(8); await p.waitForTimeout(1500); await press(0); await p.waitForTimeout(4000);} };
const leave=async()=>{ await until(()=>window.__waterfront.info().race?.phase==='racing',900000); await press(9);
  const said=await p.evaluate(()=>{const b=[...document.querySelectorAll('button')].filter(b=>/leave race/i.test(b.textContent));b[0]?.click();return b.map(x=>x.id+':'+x.textContent);}); await p.waitForTimeout(1500);
  if(await p.evaluate(()=>!document.getElementById('options').hidden)) await press(9);
  await until(()=>globalThis.__fogRaceEnd.up(),200000); await p.waitForTimeout(1500); log('left',JSON.stringify(said),JSON.stringify(await st())); };
try {
  if(process.env.ONLY!=='rest'){
  await race(); await leave(); await shot('1-list');
  const quiet=await p.evaluate(()=>window.__waterfront.info().horn); await hold(11,true); await p.waitForTimeout(1500);
  log('horn (R3): before',quiet,'while held',await p.evaluate(()=>window.__waterfront.info().horn),JSON.stringify(await st())); await shot('2-horn'); await hold(11,false); await p.waitForTimeout(1000); log('horn let go',await p.evaluate(()=>window.__waterfront.info().horn));
  if(process.env.ONLY==='horn'){await b.close();process.exit(0);}
  await press(13); log('D-pad down',JSON.stringify(await st())); await shot('3-dpad');
  await press(12); log('D-pad up',JSON.stringify(await st()));
  await press(0); await p.waitForTimeout(3000); log('A starts the lit row',JSON.stringify(await st()));
  await leave(); await press(1); log('B',JSON.stringify(await st()));
  }
  await race(); await leave(); await press(2); await p.waitForTimeout(1500); log('X',JSON.stringify(await st())); await shot('4-after-x');
  if(/cancel/i.test((await st()).hail??'')){await press(2);await p.waitForTimeout(1000);log('X again',JSON.stringify(await st()));}
  await race(); await leave(); const from=await p.evaluate(()=>{const c=window.__waterfront.info().car??window.__waterfront.info();return [c.x,c.z];}); await hold(7,true); await until(()=>!globalThis.__fogRaceEnd.up(),200000).catch(()=>log('LIST STAYS')); log('drives on',JSON.stringify(await st()),'metres',await p.evaluate(f=>{const c=window.__waterfront.info().car??window.__waterfront.info();return Math.round(Math.hypot(c.x-f[0],c.z-f[1]));},from)); await shot('5-drove-on'); await hold(7,false); await hold(6,true); await p.waitForTimeout(9000); await hold(6,false);
  await race(); await leave(); await press(3); await p.waitForTimeout(4000); log('Y',JSON.stringify(await st())); await shot('6-after-y');
} catch(e){ log('FAIL',e.message.slice(0,400),JSON.stringify(await st().catch(()=>null))); await shot('fail').catch(()=>{}); }
log('page errors',errors); await b.close();
