import { cameraStudies } from './cameras.js';
import { CITY_ASSET_ROOT } from '../../asset-root.mjs';
import { WATERFRONT_VIEWS } from '../../sights/views.mjs';
const districtSights = {
  chinatown: ['grant-california','chinatown-gate'],
  japantown: ['peace-pagoda','osaka-way','osaka-way-gate'],
};
const root = new URL(CITY_ASSET_ROOT+'landmark-studies/city/',location.origin);
const showStudies = cameraStudies(root);
const el = id => document.getElementById(id);
const canvas = el('map');
const ctx = canvas.getContext('2d');
const format = number => number.toLocaleString();
const link = (url, text) => Object.assign(document.createElement('a'), {href:url,textContent:text});
let playablePhotos = new Map();
let data, photos = [], shown = 0, paths = [];
function draw() {
  const width=canvas.clientWidth, height=canvas.clientHeight, dpr=Math.min(devicePixelRatio,2);
  canvas.width=width*dpr; canvas.height=height*dpr;
  ctx.setTransform(dpr,0,0,dpr,0,0);
  const shapes=data.districts.map(d=>d.geometry.type==='MultiPolygon'?d.geometry.coordinates:[d.geometry.coordinates]);
  const coordinates=shapes.flat(3);
  const xs=coordinates.map(p=>p[0]),ys=coordinates.map(p=>p[1]);
  const left=Math.min(...xs),right=Math.max(...xs),bottom=Math.min(...ys),top=Math.max(...ys);
  const scale=Math.min((width-24)/((right-left)*.79),(height-24)/(top-bottom));
  const px=lon=>(lon-(left+right)/2)*scale*.79+width/2, py=lat=>((top+bottom)/2-lat)*scale+height/2;
  const current=el('district').value;
  paths=shapes.map((polygons,i)=>{
    const path=new Path2D();
    for(const polygon of polygons)for(const ring of polygon){
      ring.forEach(([lon,lat],j)=>j?path.lineTo(px(lon),py(lat)):path.moveTo(px(lon),py(lat)));path.closePath();
    }
    const district=data.districts[i];
    ctx.fillStyle=district.id===current?'#cee2b8':district.photos.length?'#f4f2df':'#d6d8d0';
    ctx.strokeStyle='#919e91';ctx.lineWidth=.8;ctx.fill(path,'evenodd');ctx.stroke(path);
    return {path,id:district.id};
  });
  for(const group of data.districts){
    ctx.fillStyle=current&&group.id!==current?'#739b9655':'#126259bc';
    for(const photo of group.photos){
      ctx.beginPath();ctx.arc(px(photo.lon),py(photo.lat),group.id===current?2.2:1.65,0,Math.PI*2);ctx.fill();
    }
  }
}
function more() {
  const end=Math.min(shown+36,photos.length);
  for(const p of photos.slice(shown,end)){
    const image=document.createElement('img');image.alt=p.title;image.loading='lazy';
    image.src=new URL('photos/'+p.id+'.webp',root);
    const opener=link(p.source,'');opener.append(image);
    const caption=document.createElement('figcaption'),credit=document.createElement('span');
    credit.append(p.author+' · ', p.licenseUrl?link(p.licenseUrl,p.license):p.license);
    caption.append(link(p.source,p.title),credit);
    if(Number.isFinite(p.roadDistance)){
      caption.append(link('../../?photo='+p.id+'&weather=clear','Drive nearby · '+p.roadDistance+' m'));
    }
    const figure=document.createElement('figure');figure.append(opener,caption);el('grid').append(figure);
  }
  shown=end;el('more').hidden=shown>=photos.length;
}
function select(id,study) {
  const group=data.districts.find(d=>d.id===id);
  el('district').value=group?.id||'';
  const url=new URL(location.href);
  if(group)url.searchParams.set('district',group.id);else url.searchParams.delete('district');
  history.replaceState(null,'',url);draw();
  // Interleave neighborhoods when viewing the whole city.
  photos=group?group.photos:data.districts.flatMap(d=>d.photos.map((p,i)=>({p,i}))).sort((a,b)=>a.i-b.i).map(r=>r.p);
  shown=0;el('grid').replaceChildren();el('title').textContent=group?group.name+' photographs':'City photographs';
  const indexed=group?group.indexed:data.districts.reduce((n,d)=>n+d.indexed,0);
  el('selected-count').textContent=format(photos.length)+' downloaded · '+format(indexed)+' geotagged JPEGs indexed';
  if(group && group.testedClusters){
    el('selected-count').textContent += ' · '+group.connectedClusters+' of '+group.testedClusters+' local camera sets registered three or more views';
  }
  el('scenes').replaceChildren();
  for (const id of districtSights[group?.id] ?? []) {
    el('scenes').append(link('../../?sight='+id+'&weather=clear','Visit '+WATERFRONT_VIEWS[id].name));
  }
  for(const s of data.scenes.filter(s=>group && s.districts.includes(group.id))){
    el('scenes').append(link('../?site='+encodeURIComponent(s.id),s.name+' mesh'));
  }
  showStudies(data.cameraSets ?? [],group,study,playablePhotos);
  more();
}
try {
  const response=await fetch(new URL('coverage.json',root));
  if(!response.ok)throw Error('Photo index unavailable');
  data=await response.json();
  playablePhotos=new Map(data.districts.flatMap(d=>d.photos.filter(p=>Number.isFinite(p.roadDistance)).map(p=>[p.id,p.roadDistance])));
  for(const d of data.districts)el('district').add(new Option(d.name,d.id));
  el('summary').textContent=data.districts.filter(d=>d.photos.length).length+' of '+data.districts.length+' neighborhoods have downloaded photographs.';
  el('scope').textContent=format(data.sampledSquares)+' of '+format(data.searchedSquares)+' mapped 500 m squares with indexed images have a local photograph.';
  el('district').onchange=event=>select(event.target.value);el('more').onclick=more;
  canvas.addEventListener('click',event=>{
    const rect=canvas.getBoundingClientRect(),x=(event.clientX-rect.left)*canvas.width/rect.width,y=(event.clientY-rect.top)*canvas.height/rect.height;
    const hit=paths.find(({path})=>ctx.isPointInPath(path,x,y,'evenodd'));
    if(hit)select(hit.id);
  });
  new ResizeObserver(draw).observe(canvas);
  const initial = new URLSearchParams(location.search);
  select(initial.get('district'),initial.get('study'));
} catch(error) { el('summary').textContent='The city photo survey could not be loaded. Reload to try again.';console.error(error); }
