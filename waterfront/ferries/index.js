import * as T from 'three';
import {ferryModel} from './model.js';

// Positions of the floating berths from the National Map orthophoto; +X east and +Z south.
// One vessel lies along the north side of the downtown float. A second leaves the
// Giants Promenade float astern of the breakwater and heads east into open water.
export function createFerries(scene){
  const downtown=ferryModel(), cove=downtown.clone();
  downtown.position.set(182,.09,29); downtown.rotation.y=-.92;
  scene.add(downtown,cove);
  const channel=new T.CatmullRomCurve3([[580,1926],[635,1920],[710,1918],[885,1916],[1170,1950],[1470,2070],[2000,2260]].map(([x,z])=>new T.Vector3(x,0,z)));
  const tangent=new T.Vector3(), point=new T.Vector3();
  const duration=235, dwell=38, leg=duration-dwell;
  return {update(car,seconds){
    downtown.visible=Math.hypot(car.x-182,car.z-29)<1750;
    downtown.position.y=.10+.055*Math.sin(seconds*1.03);
    downtown.rotation.z=.005*Math.sin(seconds*.86);
    // The westbound return approaches slowly and backs into the same berth with bow out.
    const cycle=((seconds%(2*duration))+2*duration)%(2*duration);
    const outbound=cycle<duration, t=outbound?cycle:2*duration-cycle;
    const elapsed=Math.max(0,t-dwell), u=elapsed/leg;
    const progress=u*u*(3-2*u);
    channel.getPointAt(progress,point);channel.getTangentAt(progress,tangent);
    const base=-Math.atan2(tangent.x,-tangent.z);
    const turnOffshore=T.MathUtils.smoothstep(cycle,duration-9,duration+9);
    const turnInshore=T.MathUtils.smoothstep(cycle,2*duration-dwell-50,2*duration-dwell-25);
    cove.position.set(point.x,.09+.065*Math.sin(seconds*1.09+.8),point.z);
    cove.rotation.set(.004*Math.sin(seconds*.74),base+Math.PI*(turnOffshore-turnInshore),.006*Math.sin(seconds*.91));
    cove.visible=Math.hypot(car.x-point.x,car.z-point.z)<1750;
  }};
}
