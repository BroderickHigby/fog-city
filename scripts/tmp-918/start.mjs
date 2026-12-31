import { createRequire } from 'node:module';
const { chromium } = createRequire(process.cwd()+'/x.js')('@playwright/test');
const [what]=process.argv.slice(2), url=process.env.SITE, OUT=process.env.OUT; const T0=Date.now(), log=(...a)=>console.log(((Date.now()-T0)/1000|0)+'s',what,...a);
const b=await chromium.launch({executablePath:process.env.CHROME||undefined,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--mute-audio']});
const p=await (await b.newContext({viewport:{width:800,height:480}})).newPage(); p.setDefaultTimeout(600000);
let errors=0; p.on('pageerror',e=>{errors++;log('ERR',e.message.slice(0,200));}); await p.route('**/mp/quick*',r=>r.abort());
if(what==='dead') await p.addInitScript(()=>{const o=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(k,...a){const c=o.call(this,k,...a);if(k==='webgl2'&&c)c.getExtension('WEBGL_lose_context')?.loseContext();return c;};});
try{ await p.goto(url+'?weather=clear&analytics=off'+(what==='usual'?'&perf=1&view=ferry':''));
 if(what==='dead'){ await p.waitForTimeout(2000); await p.click('#early-race',{timeout:5000}).then(()=>log('pressed')).catch(e=>log('no press',e.message.slice(0,80))); const t=await p.waitForFunction(()=>{const e=[...document.querySelectorAll('button,a')].filter(x=>x.checkVisibility()&&/try again/i.test(x.textContent));return e.length?document.body.innerText.replace(/\s+/g,' ').slice(0,600):null;},null,{timeout:120000}); log('words',await t.jsonValue()); await p.screenshot({path:OUT+'/dead.png'}); }
 else { await p.waitForFunction(()=>window.__waterfront?.info().mode==='intro'&&!document.getElementById('drive').disabled); log('menu'); await p.screenshot({path:OUT+'/usual1.png',timeout:120000});
  await p.evaluate(()=>document.getElementById('drive').click()); await p.waitForFunction(()=>__waterfront.info().mode==='driver'); log('driving'); await p.keyboard.down('w'); await p.waitForTimeout(25000); const i=await p.evaluate(()=>{const i=__waterfront.info();return {tick:i.simTick,mode:i.mode,speed:i.speed??i.car?.speed};}); await p.keyboard.up('w'); log(JSON.stringify(i)); await p.screenshot({path:OUT+'/usual2.png',timeout:120000}); }
}catch(e){log('FAIL',e.message.slice(0,300));await p.screenshot({path:OUT+'/f.png',timeout:60000}).catch(()=>{});}
log('text',(await p.evaluate(()=>document.body.innerText).catch(()=>'')).replace(/\s+/g,' ').slice(0,400)); await p.screenshot({path:OUT+'/dead2.png',timeout:30000}).catch(()=>{});log('page errors',errors); await b.close();
