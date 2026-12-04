// Address and parcel joins are documented in SOURCES.md. Coordinates come from
// the edges of the shipped city meshes, so curbs and collision stay aligned.
export const RESTAURANT_SITES = Object.freeze([
  { id:'little-original-joes', name:'Little Classic Sal’s', address:'2301 Chestnut Street',
    building:'201006.0003067', front:[0,1], side:[0,5], eye:[-4188,8.22,-520.6], target:[-4198.7,10.14,-507.1], fov:60 },
  { id:'bar-darling', name:'Bar Sweetpea', address:'2263 Chestnut Street',
    building:'201006.0031128', front:[1,2], eye:[-4124.8,8.08,-534.6], target:[-4126.25,8.93,-519.63], fov:45 },
  { id:'ristobar', name:'Osterino (former)', address:'2300 Chestnut Street',
    building:'201006.0005394', front:[16,9], side:[9,10], eye:[-4201.2,8.05,-511.0], target:[-4207.5,9.94,-528.0], fov:61 },
]);
export const RESTAURANT_VIEWS = Object.freeze(Object.fromEntries(RESTAURANT_SITES.map(s => [s.id,{
  name:s.name, place:s.address, start:'chestnut-shops', streamFromEye:true, eye:s.eye, target:s.target, fov:s.fov,
}])));
