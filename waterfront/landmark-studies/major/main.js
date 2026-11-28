import { CITY_ASSET_ROOT } from '../../asset-root.mjs';
import { cameraStudies } from '../city/cameras.js';
const root=new URL(CITY_ASSET_ROOT+'landmark-studies/major-sights/',location.origin);
const el=id=>document.getElementById(id);
const link=(href,textContent)=>Object.assign(document.createElement('a'),{href,textContent});
const displayCameras=cameraStudies(root);
const params=new URLSearchParams(location.search);
let selected=null, report;
function select(site){
  selected=site.id;
  const url=new URL(location.href);url.searchParams.set('site',site.id);history.replaceState(null,'',url);
  el('detail').hidden=false;el('title').textContent=site.name;
  const reg=site.registration ?? {};
  const error=Number.isFinite(reg.meanErrorPixels)?' · '+reg.meanErrorPixels.toFixed(2)+' px mean training reprojection error':'';
  el('audit').textContent=site.status==='processing error'?site.error:
    site.collected+' credited photos · '+site.attempts+' distinct input sets evaluated'+error+'. '+
    (site.holdout?.status==='localized'?'The withheld photograph was localized after reconstructing the other views.':
     reg.registered>=3?'More overlapping views from different positions would strengthen the independent camera test.':
     'This location needs overlapping views of the same exterior from different positions.');
  const [name,href]=report.guides[site.guide];const links=el('links');
  links.replaceChildren(link(href==='../'?'../':href,name));
  if(site.atlas)links.append(link('../?site='+site.atlas,site.mesh?'View textured mesh':'View landmark photographs'));
  if(site.sight)links.append(link('../../?sight='+site.sight+'&weather=clear','Visit in Fog City'));
  else if(site.nearbyPhoto)links.append(link('../../?photo='+site.nearbyPhoto+'&weather=clear','Drive near a source photograph'));
  const attempts=site.history ?? [];
  el('runs').hidden=!attempts.length;
  el('history').replaceChildren(...attempts.map(a=>{
    const li=document.createElement('li');
    li.textContent=a.query+' · '+a.registered+' of '+a.inputs+' cameras registered'+
      (a.test?' · '+a.test+' ('+a.inliers+' held-out inliers)':'');
    return li;
  }));
  const photos=site.photos ?? [];el('photo-count').textContent=photos.length+' source photographs';
  el('sources').replaceChildren(...photos.map(p=>{
    const li=document.createElement('li');li.append(link(p.source,p.title.replace(/^File:/,'')),' · ');
    if(p.author)li.append(p.author+' · ');li.append(p.licenseUrl?link(p.licenseUrl,p.license):p.license);return li;
  }));
  displayCameras(site.observations?[{...reg,id:site.id,name:site.name,holdout:site.holdout,url:site.observations}]:[],null,site.id,new Map());
  for(const tr of el('rows').children)tr.classList.toggle('active',tr.dataset.id===selected);
}
function list(){
  const term=el('search').value.trim().toLowerCase(),status=el('status').value;
  const items=report.sites.filter(s=>(!status||s.status===status)&&s.name.toLowerCase().includes(term));
  el('rows').replaceChildren(...items.map(s=>{
    const tr=document.createElement('tr');tr.dataset.id=s.id;
    const button=document.createElement('button');button.className='sight';button.textContent=s.name;button.onclick=()=>select(s);
    const first=tr.insertCell();first.append(button);tr.insertCell().textContent=s.status;
    for(const value of [s.registration?s.registration.registered+' / '+s.registration.inputs:'—',s.registration?.points?.toLocaleString()??'—',s.holdout?.inliers??'—']){
      const td=tr.insertCell();td.className='n';td.textContent=value;
    }
    tr.classList.toggle('active',s.id===selected);return tr;
  }));
  if(!items.length){el('detail').hidden=true;return;}
  if(!items.some(s=>s.id===selected))select(items.find(s=>s.id===params.get('site'))??items[0]);
  el('detail').hidden=false;
}
try {
  const response=await fetch(new URL('results.json',root));if(!response.ok)throw Error('Evaluation index unavailable');
  report=await response.json();
  const registered=report.sites.filter(s=>s.registration?.registered>=3).length;
  const held=report.sites.filter(s=>s.holdout?.status==='localized').length;
  el('scope').textContent=report.sites.length+' of '+report.total+' sights processed · '+registered+' connected camera sets · '+held+' localized held-out views.';
  el('csv').href=new URL('sights.csv',root);for(const s of new Set(report.sites.map(s=>s.status)))el('status').add(new Option(s,s));
  el('search').oninput=list;el('status').onchange=list;list();
}catch(error){el('scope').textContent=error.message;}
