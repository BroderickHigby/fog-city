// node run.mjs WHAT URL OUT : held (918) or lost (922) on the live site. Never merge.
import { createRequire } from 'node:module'; import fs from 'node:fs';
const { chromium } = createRequire(process.cwd()+'/x.js')('@playwright/test');
const [what,url,out]=process.argv.slice(2); fs.mkdirSync(out,{recursive:true});
const T0=Date.now(), log=(...a)=>console.log(((Date.now()-T0)/1000|0)+'s',what,...a);
const b=await chromium.launch({executablePath:process.env.CHROME||undefined,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--mute-audio']});
const p=await (await b.newContext({viewport:what==='held'?{width:1000,height:600}:{width:800,height:480}})).newPage(); p.setDefaultTimeout(400000);
let errors=0; p.on('pageerror',e=>{errors++;log('ERR',e.message.slice(0,200));}); await p.route('**/mp/quick*',r=>r.abort());
const shot=n=>p.screenshot({path:`${out}/${what}-${n}.jpg`,type:'jpeg',quality:72,timeout:300000}).catch(e=>log('no picture',n));
const until=(f,a=null,ms=600000)=>p.waitForFunction(f,a,{timeout:ms,polling:300});
const pass=async s=>{const t=await p.evaluate(()=>__waterfront.info().simTick);await until(([t,n])=>__waterfront.info().simTick>=t+n,[t,s*60]);};
const drive=async()=>{await until(()=>window.__waterfront?.info().mode==='intro'&&!document.getElementById('drive').disabled); log('menu'); await p.evaluate(()=>document.getElementById('drive').click()); await until(()=>__waterfront.info().mode==='driver'); log('at the wheel'); if(what==='held') await until(()=>__waterfront.info().cityLoad.settled);};
const guns=()=>p.evaluate(()=>{const g=__waterfront.guns.info();return {gun:g.gun,on:g.on,shots:g.shots,phase:g.phase,foot:!!__waterfront.info().onFoot};});
const words=()=>p.evaluate(()=>[...document.querySelectorAll('[role=dialog],[role=alert],[role=alertdialog],dialog,#failure,#error')].filter(e=>e.checkVisibility()).map(e=>e.innerText.replace(/\s+/g,' ').slice(0,200)));
const level=()=>p.evaluate(()=>({cap:(()=>{try{return __airPerf.info().textureGate.capPx;}catch{return null;}})(),air:JSON.parse(JSON.stringify(window.__airPerf?.info?.().quality??window.__airPerf?.info?.().level??null)),store:Object.fromEntries(Object.entries(localStorage).filter(([k])=>/qual|light|graph/i.test(k)))}));
try{
  await p.goto(url+'?perf=1&view=ferry&weather=clear&analytics=off'+(what==='held'?'&quality=low':'&gpu=Apple+GPU')); await drive(); log('drive');
  if(what==='held'){
    await p.evaluate(()=>__waterfront.guns.key('3')); await until(()=>__waterfront.guns.info().phase==='fight'); await pass(3); log('fight',JSON.stringify(await guns()));
    await p.evaluate(()=>__waterfront.guns.key('3')); await pass(1);
    for(let k=0;k<4&&!(await guns()).foot;k++){ await p.keyboard.down('f'); await p.evaluate(async()=>{for(let i=0;i<3;i++)await new Promise(requestAnimationFrame);}); await p.keyboard.up('f'); await until(()=>__waterfront.info().onFoot,null,60000).catch(()=>{}); }
    await pass(1); await p.evaluate(()=>__waterfront.guns.hurt?.(__waterfront.guns.info().health-100));
    log('on foot, before',JSON.stringify(await guns())); await p.mouse.move(520,290); await p.mouse.down(); await pass(2); log('held for 2 s',JSON.stringify(await guns())); await shot('held'); await p.mouse.up();
  } else {
    log('start',JSON.stringify(await level())); await pass(2); await shot('1-before');
    await p.evaluate(()=>document.querySelector('#world canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext());
    await p.waitForTimeout(9000); log('words',JSON.stringify(await words())); await shot('2-stopped');
    const said=await p.evaluate(()=>{const x=[...document.querySelectorAll('button,a')].find(x=>x.checkVisibility()&&/try again/i.test(x.textContent));return x?.textContent??null;}); log('button',said);
    await Promise.all([p.waitForNavigation({waitUntil:'commit'}),p.evaluate(()=>{[...document.querySelectorAll('button,a')].find(x=>x.checkVisibility()&&/try again/i.test(x.textContent)).click();})]); log('loads again',p.url().slice(0,160));
    await drive(); log('drives again',JSON.stringify(await level())); await p.keyboard.down('w'); await pass(4); await p.keyboard.up('w'); log('mph',await p.evaluate(()=>{const i=__waterfront.info();return Math.round((i.speed??i.car?.speed??0)*2.237);})); await shot('3-again');
  }
}catch(e){log('FAIL',e.message.slice(0,300));await shot('fail');}
log('page errors',errors); await b.close();
