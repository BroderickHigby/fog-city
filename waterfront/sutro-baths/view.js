import { addApproach } from './approach.js';
import { buildCliffHouse } from './cliff-house.js';
import { addHeights } from './heights.js';
import * as T from 'three';
import { X,Y,Z,POOLS } from './site.mjs';
import { workshop } from './craft.js';
import { buildHall } from './hall.js';
import { buildDeck } from './deck.js';
import { buildShore } from './shore.js';
import { decorate } from './ornament.js';
import { bathers, WATER_RANGE } from './life.js';
import { addWater } from './water.js';
import { furnish } from './fittings.js';
import { daylight } from './daylight.js';
import { addSplash, heard } from './splash.js';

export function createBaths(scene, low, ground, startEye) {
  const root=new T.Group();
  root.name='Sutro Baths · 1896';
  root.position.set(X,Y,Z);
  scene.add(root);
  const kit=workshop(root,true);
  buildHall(root,kit,daylight(root,low),low);
  const boards=buildDeck(root,kit);
  decorate(root,kit);
  furnish(root,kit,low);
  const shore=buildShore(root,kit);
  kit.finish();
  const pennant=buildCliffHouse(root,boards,low);
  const heights=addHeights(root, ground, low, scene);
  addApproach(root, ground, low);
  const updatePeople=bathers(root,low,ground, startEye);
  const water=addWater(root,POOLS,low);
  const spray=addSplash(root,low);
  let dived=null;
  // Returns the sound of a dive in the frame when it meets the water.
  return (seconds,camera)=>{
    let sound=null;
    const distance=Math.hypot(camera.position.x-X,camera.position.z-Z);
    root.visible=distance<1100;
    if (root.visible) { heights(camera); pennant(seconds); }
    const now=updatePeople(seconds,camera,distance);
    if (distance<WATER_RANGE && now) {
      water(seconds,camera,now.swimmers);
      spray(now.splash);
      const {x,z,n,age}=now.splash;
      if (dived!==n && age<.3) sound=heard({...now.splash,x:X+x,z:Z+z},camera);
      dived=n;
      shore(seconds);
    }
    return sound;
  };
}
