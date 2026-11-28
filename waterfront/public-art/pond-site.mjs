// Rainbow Falls Pond, OSM way 367762681. The organizer's Naga marker sits
// at the approach. The sculpture's axis and surrounding crown heights are
// estimates from the organizer's on-site photographs.
export const NAGA_SITE = Object.freeze({ x: -7417.9, z: 2670.0, yaw: .65 });
export const RAINBOW_TREES = [
  [-7444,2640,1,13],[-7434,2640,0,9],[-7422,2639,1,13],[-7410,2640,0,12],
  [-7400,2648,0,11],[-7453,2668,1,12],[-7451,2676,0,10],[-7435,2648,0,8],
  [-7423,2644,0,8],[-7402,2644,1,12],[-7401,2671,0,5.6],[-7438,2682,0,7],
].map(([x,z,species,height],i)=>[810015000+i,x,z,species,height]);
