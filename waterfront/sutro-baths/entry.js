import { X, Z } from './site.mjs';

// Keep the detail code, materials and batches out of the opening race. A
// direct visit waits for the hall before putting the walker on the deck.
export function bathhouse(scene,low) {
  let draw, pending;
  function load() {
    return pending ??= import('./view.js').then(({createBaths}) => {
      draw=createBaths(scene,low);
    });
  }
  function update(seconds,camera) {
    if(draw) draw(seconds,camera);
    else if (!pending && Math.hypot(camera.position.x-X,camera.position.z-Z)<1100)
      load().catch(e=>console.warn('Sutro Baths',e));
  }
  return {load,update};
}
