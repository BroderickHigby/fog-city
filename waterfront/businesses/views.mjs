import sites from './sites.json' with {type:'json'};
import indoorTenants from './indoor-tenants.json' with {type:'json'};
export const BUSINESS_VIEWS = Object.fromEntries(sites.map(site=>[site.id,{
  name:site.name,place:site.address+' · '+site.area,start:site.id,streetEdge:site.streetEdge,station:site.station,
  eye:site.eye,target:site.target ?? site.center,fov:site.fov ?? 57,streamFromEye:true,
}]));
// Both a hand-authored public shop and an indoor tenant supersede the
// registry's automatically placed street-level shop sign.
export const BUSINESS_SHOPS = [...sites,...indoorTenants].map(site=>site.shop).filter(Boolean);
