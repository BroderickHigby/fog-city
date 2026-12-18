import * as T from 'three';
import { lanes, flightPose } from './routes.js';
import { buildFleet } from './model.js';

export function createAirTaxis(scene, low) {
  const fleet=buildFleet(low);
  scene.add(fleet.root);
  const pose=new T.Object3D();
  return (seconds, camera)=>{
    fleet.begin(seconds);
    for (const lane of lanes) {
      for (let i=0; i<lane.count; i++) {
        flightPose(pose,lane,seconds,i);
        const d=pose.position.distanceToSquared(camera.position);
        if (d<(low ? 1500**2 : 2300**2)) fleet.draw(pose,d,i);
      }
    }
    fleet.end();
  };
}
