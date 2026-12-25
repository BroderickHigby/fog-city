import { sutroFloor, X, Z } from './site.mjs';

export function touringBaths(player) {
  return !!player && sutroFloor(player.x, player.z) != null;
}

// Keep the detail code, materials and batches out of the opening race. A
// direct visit waits for the hall before putting the walker on the deck.
export function bathhouse(scene, low, ground, onFailure, loadView = () => import('./view.js')) {
  let draw, pending;
  function load(startEye) {
    return pending ??= loadView().then(({createBaths}) => {
      draw=createBaths(scene, low, ground, startEye);
    });
  }
  function update(seconds,camera) {
    if(draw) return draw(seconds,camera);
    else if (!pending && Math.hypot(camera.position.x-X,camera.position.z-Z)<1100)
      load().catch(onFailure);
  }
  return {load,update};
}
