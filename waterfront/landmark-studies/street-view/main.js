import '../catalog.css';
import {el,link,normalize,filters} from '../library-controls.js';
import {panoLink} from './links.mjs';
import {CITY_ASSET_ROOT} from '../../asset-root.mjs';
const compass=h=>['N','NE','E','SE','S','SW','W','NW'][Math.round(h/45)%8];
let matching=[],shown=0;
function more(){
 for(const p of matching.slice(shown,shown+75)){
   const row=document.createElement('tr'),cross=document.createElement('small');
   const street=row.insertCell();street.append(p.street);cross.textContent=[p.from,p.to].filter(Boolean).join(' – ');street.append(cross);
   const pos=row.insertCell();pos.textContent=p.lat.toFixed(5)+', '+p.lon.toFixed(5);
   const note=document.createElement('small');note.textContent=p.status==='verified'?'Verified panorama ID':p.status==='no-panorama'?'No outdoor panorama returned':'Coordinate link';pos.append(note);
   const action=row.insertCell();for(const h of [p.heading,(p.heading+180)%360]){
      if(action.childNodes.length)action.append(' · ');
      const a=link(panoLink(p.lat,p.lon,h,p.pano),'Look '+compass(h));a.target='_blank';a.rel='noopener';action.append(a);
   }
   el('list').append(row);
 }
 shown=Math.min(matching.length,shown+75);el('more').hidden=shown===matching.length;
}
try{
 const url=new URL(CITY_ASSET_ROOT+'landmark-studies/street-view/index.json',location.origin),res=await fetch(url);
 if(!res.ok)throw Error('Street index unavailable');const index=await res.json();
 const positions=index.positions.sort((a,b)=>a.street.localeCompare(b.street)||a.edge.localeCompare(b.edge)||a.station-b.station);
 for(const p of positions)p.search=normalize([p.street,p.from,p.to].join(' '));
 const names=[...new Set(positions.map(p=>p.street))].length, verified=positions.filter(p=>p.status==='verified').length;
 el('scope').textContent=positions.length.toLocaleString()+' mapped viewpoints · '+names.toLocaleString()+' street names · '+verified.toLocaleString()+' verified panorama IDs.';
 el('more').onclick=more;
 filters(index.districts.map(d=>[d.id,d.name]).sort((a,b)=>a[1].localeCompare(b[1])),()=>{
   const terms=normalize(el('q').value).split(' ').filter(Boolean),district=el('district').value,mode=el('mode').value;
   matching=positions.filter(p=>(!district||p.district===district)&&(!mode||(p.status||'unverified')===mode)&&terms.every(t=>p.search.includes(t)));
   el('count').textContent=matching.length.toLocaleString()+' matching viewpoints';shown=0;el('list').replaceChildren();more();
 });
}catch(e){el('scope').textContent=e.message;}
