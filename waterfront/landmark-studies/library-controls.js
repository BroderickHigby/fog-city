export const el=id=>document.getElementById(id);
export const link=(href,textContent)=>Object.assign(document.createElement('a'),{href,textContent});
export const districtName=id=>id? id.replaceAll('-',' ').replace(/\b\w/g,c=>c.toUpperCase()):'';
const abbreviations={street:'st',boulevard:'blvd',avenue:'ave',road:'rd',drive:'dr',lane:'ln',way:'way',court:'ct',place:'pl'};
export function normalize(value){
  return (value||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/['’]/g,'').replace(/[^a-z0-9]+/g,' ').trim().split(' ').map(w=>abbreviations[w]||w).join(' ');
}
export function filters(districts, render){
  const params=new URLSearchParams(location.search);
  for(const [id,name] of districts)el('district').add(new Option(name,id));
  const fields=['q','district','mode'];
  if(el('subject'))fields.push('subject');
  for(const id of fields)if(params.has(id))el(id).value=params.get(id);
  function apply(){
    const url=new URL(location.href);
    for(const id of fields){
      const value=el(id).value;
      if(value)url.searchParams.set(id,value);else url.searchParams.delete(id);
    }
    history.replaceState(null,'',url);render();
  }
  el('q').oninput=apply;el('district').onchange=apply;el('mode').onchange=apply;if(el('subject'))el('subject').onchange=apply;render();
}
