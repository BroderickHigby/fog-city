import { artStreetStart } from '../public-art/loop-views.mjs';

export function photoSight(location, roads, ground) {
  if (!location) return null;
  const start=artStreetStart(roads,location);
  if (!start) return null;
  const pos=start.route.at(start.s);
  const eye=[pos.x,ground(pos.x,pos.z)+2.35,pos.z];
  const [gx,gz]=location.target;
  const distance=Math.hypot(gx-pos.x,gz-pos.z);
  const focus=distance>=8 && distance<=60 ? [gx,gz]
      : [pos.x+24*Math.sin(pos.heading),pos.z-24*Math.cos(pos.heading)];
  return {...location,start:'photo-location',name:start.name,eye,
    target:[focus[0],ground(...focus)+2.65,focus[1]],fov:64,streamFromEye:true};
}
