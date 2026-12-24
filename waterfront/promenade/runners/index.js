// The promenade's runners, drawn: Microsoft Rocketbox (MIT) avatars in running clothes
// (models/*.glb, built by build/convert.py from build/runners.json; README.md). Render-only:
// positions, pace and heading come from crowd.mjs (and runners/gait.mjs).
//
//   import {createRunnerBodies,addRunnerOutfits,runnerVatLook} from './runners/index.js';
//   addRunnerOutfits(meta);                         // before createHumanoidVat(meta, ...)
//   const runners=createRunnerBodies(bytes,shadows,state.people);  // a CrowdHumans of the eight runners
//   runners.add(w.id,x,y,z,heading,runners.drawSpeed(w,speed),dt,w.dodge) // as CrowdHumans.add
//   Object.assign(look,runnerVatLook(vat,w));        // the far (VAT) tier in the same colours
//
// A jogger keeps one runner for life (characterFor(id), like the walkers), and the far tier
// wears that runner's top, bottom, shoes, skin and hair, so a runner does not change clothes
// when the camera nears it.
import {CrowdHumans,characterFor} from '../../../src/render/crowd-humans.ts';
import {pageQuality} from '../../load-time/quality.js';

/** Running outfits. vat: the far tier's palette (humanoid-vat.json slots); skin: its skin tone index, hair: its hair name. */
export const RUNNERS=[
  {id:'singlet-blue',url:new URL('./models/singlet-blue.glb',import.meta.url).href,gender:'m',
    vat:{top:'#1d2f6b',bottom:'#e3b796',shoes:'#e6e6e2',outer:'#1d2f6b',accent:'#e6e6e2',sole:'#f4f4f2'},skin:1,hair:'dark_brown',height:1.02},
  {id:'tee-orange',url:new URL('./models/tee-orange.glb',import.meta.url).href,gender:'m',
    vat:{top:'#e0703a',bottom:'#a26b48',shoes:'#3a3f48',outer:'#e0703a',accent:'#22252b',sole:'#f1f1ee'},skin:3,hair:'black',height:1.03},
  {id:'tee-red',url:new URL('./models/tee-red.glb',import.meta.url).href,gender:'m',
    vat:{top:'#b3353c',bottom:'#e3b796',shoes:'#c9ced4',outer:'#b3353c',accent:'#1f2a3c',sole:'#f4f4f2'},skin:1,hair:'brown',height:1.02},
  {id:'tank-tights',url:new URL('./models/tank-tights.glb',import.meta.url).href,gender:'f',
    vat:{top:'#8b8c8f',bottom:'#1b1c21',shoes:'#ecebe8',outer:'#8b8c8f',accent:'#1b1c21',sole:'#f6f6f4'},skin:1,hair:'black',height:.97},
  {id:'tee-tights',url:new URL('./models/tee-tights.glb',import.meta.url).href,gender:'m',
    vat:{top:'#3f5f86',bottom:'#1c1d22',shoes:'#8a939e',outer:'#3f5f86',accent:'#1c1d22',sole:'#f2f2ef'},skin:1,hair:'black',height:1.0},
  {id:'tank-berry',url:new URL('./models/tank-berry.glb',import.meta.url).href,gender:'f',
    vat:{top:'#a23b6c',bottom:'#1b1c21',shoes:'#eeeeec',outer:'#a23b6c',accent:'#a23b6c',sole:'#f7f7f5'},skin:2,hair:'black',height:.96},
  {id:'jacket-tights',url:new URL('./models/jacket-tights.glb',import.meta.url).href,gender:'m',
    vat:{top:'#22336e',bottom:'#1c1d22',shoes:'#ebebea',outer:'#22336e',accent:'#d9dadc',sole:'#f5f5f3'},skin:4,hair:'black',height:1.02},
  {id:'tee-teal',url:new URL('./models/tee-teal.glb',import.meta.url).href,gender:'f',
    vat:{top:'#2c8c83',bottom:'#26272d',shoes:'#d6dade',outer:'#2c8c83',accent:'#e0705f',sole:'#f7f7f5'},skin:0,hair:'blonde',height:.98},
  {id:'shirtless-shorts',url:new URL('./models/shirtless-shorts.glb',import.meta.url).href,gender:'m',
    vat:{top:'#e3b796',bottom:'#e3b796',shoes:'#4d5866',outer:'#e3b796',accent:'#26272c',sole:'#f3f3f1'},skin:1,hair:'brown',height:1.02},
  {id:'tank-shorts',url:new URL('./models/tank-shorts.glb',import.meta.url).href,gender:'f',
    vat:{top:'#218079',bottom:'#e3b796',shoes:'#e0705f',outer:'#218079',accent:'#29363d',sole:'#f6f6f4'},skin:1,hair:'brown',height:.98},
];
const URLS=RUNNERS.map(r=>r.url);
const KNOWN=new Set(URLS);

// The two local kits are assigned at spawn. Other routes keep their original eight outfits; a phone or tablet
// at Low deals four of them, two men and two women (occupants/roster.mjs says why).
const firstLocal=RUNNERS.findIndex(r=>r.id==='shirtless-shorts');
export const dealtOutfits=handheld=>handheld?[0,1,3,5]:RUNNERS.slice(0,firstLocal).map((_,i)=>i);
const dealt=dealtOutfits(pageQuality.handheld);
const outfitFor=id=>dealt[characterFor(id,dealt.length)];
/** The outfits this page's other athletes choose from (marina-trail/green-visitors.js). */
export const JOGGERS=pageQuality.handheld?dealt.map(i=>RUNNERS[i]):RUNNERS;
const outfitIndex=new Map(RUNNERS.map((r,i)=>[r.id,i]));
export function runnerOf(w){return RUNNERS[outfitIndex.get(w.runnerOutfit)??outfitFor(w.id)];}

/** Add each runner's far-tier outfit (runner_<id>) to the humanoid VAT palette. Call before createHumanoidVat(meta). */
export function addRunnerOutfits(meta){
  for(const r of RUNNERS)meta.palette.outfits['runner_'+r.id]=r.vat;
  return meta;
}

/** The far (VAT) tier's look for a jogger, matching its near runner: {palette, height} (merge into the tier's own look). */
export function runnerVatLook(vat,w){
  const r=runnerOf(w);
  const hair=vat.palette.hair.includes(r.hair)?r.hair:vat.palette.hair[0];
  try{return {palette:vat.palette.rowOf('runner_'+r.id,hair,Math.min(r.skin,vat.palette.skins-1)),height:r.height};}
  catch{return {};}
}

/**
 * The near runners: a CrowdHumans over the runner models. `bytes` loads the game's own
 * assets (the shared dodge clips); the runner models are fetched from their bundled URLs.
 * drawSpeed(w, speed): the speed to draw a jogger at. A runner easing behind someone keeps its
 * running stride down to 1.85 m/s and only walks below that (and runs again from 2.4 m/s), so
 * it does not flick between the run and walk clips around the clips' 2.4 m/s boundary.
 */
export function createRunnerBodies(bytes,shadows,people=[]){
  const load=(p)=>KNOWN.has(p)?fetch(p).then(r=>{if(!r.ok)throw Error(p+' '+r.status);return r.arrayBuffer();}).then(b=>new Uint8Array(b)):bytes(p);
  const local=new Map(people.filter(w=>outfitIndex.has(w.runnerOutfit)).map(w=>[w.id,outfitIndex.get(w.runnerOutfit)]));
  const humans=new CrowdHumans(load,shadows,URLS,{stream:true,characterIndex:id=>local.get(id)??outfitFor(id)});
  humans.group.name='promenade:runners';
  const running=new Map();
  humans.drawSpeed=(w,speed)=>{
    if(w.dodge)return speed;
    let run=running.get(w.id)??speed>=2.4;
    if(run&&speed<1.85)run=false;else if(!run&&speed>=2.4)run=true;
    running.set(w.id,run);
    if(running.size>256)running.clear();
    return run?Math.max(speed,2.42):speed;
  };
  return humans;
}
