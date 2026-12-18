import '../catalog.css';
import {el,link,normalize,filters,districtName} from '../library-controls.js';
import {CITY_ASSET_ROOT} from '../../asset-root.mjs';
const base=new URL(CITY_ASSET_ROOT+'landmark-studies/photo-library/',location.origin);
const params=new URLSearchParams(location.search);let selected=Number(params.get('id')),visible=[],shown=0,library;
function show(photo){
  selected=photo.id;const url=new URL(location.href);url.searchParams.set('id',selected);
  if(el('subject').value)url.searchParams.set('subject',el('subject').value);
  history.replaceState(null,'',url);
  el('detail').hidden=false;el('title').textContent=photo.title.replace(/\.(?:jpe?g)$/i,'').replaceAll('_',' ');
  const img=el('preview'),offline=Boolean(photo.pixels);
  const direct='https://commons.wikimedia.org/wiki/Special:Redirect/file/'+encodeURIComponent(photo.title);
  img.alt=el('title').textContent;el('image-status').textContent='';
  img.hidden=false;img.onerror=()=>{img.hidden=true;el('image-status').textContent='Open the Wikimedia file page to view this photograph.';};
  img.src=offline?new URL('images/'+photo.id+'.jpg',base):direct+'?width=800';
  el('info').textContent=[offline?'Offline copy · '+photo.pixels.join(' × ')+' px':'Online record',districtName(photo.district),
    photo.lat!==undefined?photo.lat.toFixed(5)+', '+photo.lon.toFixed(5):''].filter(Boolean).join(' · ');
  el('links').replaceChildren(link(photo.source,'Wikimedia file page'),link(photo.original||direct,'Open original'));
  if(offline)el('links').append(link(new URL('images/'+photo.id+'.jpg',base),'Open offline copy'));
  el('credit').replaceChildren();
  if(photo.author)el('credit').append(photo.author+' · ');
  if(photo.license)el('credit').append(photo.licenseUrl?link(photo.licenseUrl,photo.license):photo.license);
  else el('credit').append('License and photographer are listed on the source page.');
  el('site-links').replaceChildren(...(photo.sites||[]).map(id=>link('../major/?site='+id,library.sites[id]||id)));
  for(const b of el('list').children)b.setAttribute('aria-pressed',String(Number(b.dataset.id)===selected));
}
function more(){
  for(const p of visible.slice(shown,shown+48)){
    const button=document.createElement('button');button.className='pick';button.dataset.id=p.id;button.setAttribute('aria-pressed',String(p.id===selected));button.onclick=()=>show(p);
    if(p.pixels){const im=document.createElement('img');im.alt='';im.loading='lazy';im.src=new URL('thumbs/'+p.id+'.webp',base);button.append(im);}
    const title=document.createElement('span'),info=document.createElement('small');
    title.textContent=p.title.replace(/\.(?:jpe?g)$/i,'').replaceAll('_',' ');info.textContent=(p.pixels?'Offline':'Online')+(p.registered?' · COLMAP camera':'');title.append(info);button.append(title);
    el('list').append(button);
  }
  shown=Math.min(shown+48,visible.length);el('more').hidden=shown===visible.length;
}
try{
 const response=await fetch(new URL('index.json',base));if(!response.ok)throw Error('Photo index unavailable');
 library=await response.json();const s=library.summary;
 el('scope').textContent=s.total.toLocaleString()+' unique records · '+s.offline.toLocaleString()+' offline photographs · '+s.registered.toLocaleString()+' registered camera views.';
 const data=library.photos.sort((a,b)=>Boolean(b.pixels)-Boolean(a.pixels)||b.id-a.id);
 for(const p of data)p.search=normalize([p.title,p.author,p.district,...(p.sites||[]).map(id=>library.sites[id])].filter(Boolean).join(' '));
 const districts=[...new Set(data.map(p=>p.district).filter(Boolean))].sort().map(id=>[id,districtName(id)]);
 el('more').onclick=more;
 const defaultExterior=!params.size&&data.some(p=>p.subjects?.includes('exterior'));
 el('subject').value=params.get('subject')??(defaultExterior?'exterior':'');
 filters(districts,()=>{
   const terms=normalize(el('q').value).split(' ').filter(Boolean),district=el('district').value,mode=el('mode').value;
   const subject=el('subject').value;
   visible=data.filter(p=>(!subject||p.subjects?.includes(subject))&&(!district||p.district===district)&&(!mode||(mode==='local'?p.pixels:mode==='online'?!p.pixels:p.registered))&&terms.every(t=>p.search.includes(t)));
   if(subject)visible.sort((a,b)=>(b.exteriorScore??0)-(a.exteriorScore??0)||b.id-a.id);
   el('count').textContent=visible.length.toLocaleString()+(subject?' matching image-screened photographs':' matching photographs');shown=0;el('list').replaceChildren();
   el('detail').hidden=!visible.length;more();if(visible.length)show(visible.find(p=>p.id===selected)||visible[0]);
 });
}catch(e){el('scope').textContent=e.message;}
