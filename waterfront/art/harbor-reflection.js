// Reflect the Fort Mason buildings and the photographed Marina docks, piles and boats.
// Their existing batched meshes share one camera layer. The road mirror has its own camera.
import * as T from 'three';
import { aimMirror } from '../wet-pavement/mirror.js';


const harborBounds = new T.Box3(new T.Vector3(-4880,-1,-1555),new T.Vector3(-3145,1,-1090));
const up = new T.Vector3(0,1,0);

export function createHarborReflection(scene, renderer, uniforms, lights, {bounds: waterBounds = harborBounds, layer: reflectionLayer = 23, everyFrame = () => false} = {}) {
  // everyFrame(): true for film frames (?quality=cinema: trailers, reels). The mirror then renders on every new
  // frame, not about 7 times a second, so a slowly moving camera does not see the reflection step (the "shaky"
  // Palace of Fine Arts lagoon in the Dec 2026 reel).
  const mirror = new T.PerspectiveCamera(); mirror.userData.mirror = true; // (air-perf/mirror-first-draws.mjs)
  const frustum = new T.Frustum(), viewProjection = new T.Matrix4(), savedColor = new T.Color();
  const tagged = new Set();
  const lastPosition = new T.Vector3(), lastRotation = new T.Quaternion();
  let target=null, lastCapture=-Infinity, captures=0;
  // Every light the main view sees also lights the mirror pass. three.js bumps its light-state
  // version whenever the set of lights (counts per type and shadow) changes between two renders
  // of one scene, and a bump makes every lit material rebuild its program parameters on its next
  // draw. A mirror pass with only the sun and sky made both passes do that for ~600 draws.
  const sceneLights=[], lit=[];
  let lightScan=-Infinity;
  function scanLights(seconds) {
    if(seconds>=lightScan && seconds-lightScan<2) return;
    lightScan=seconds; sceneLights.length=0;
    scene.traverse(obj => { if(obj.isLight) sceneLights.push(obj); });
  }
  function tag(root) {
    root?.traverse(obj => {
      if((obj.isMesh || obj.isLight) && !obj.layers.isEnabled(reflectionLayer)){
        obj.layers.enable(reflectionLayer);
        tagged.add(obj);
      }
    });
  }
  function setReflectors(objects) {
    for(const obj of tagged) obj.layers.disable(reflectionLayer);
    tagged.clear();
    objects.forEach(tag);
    if(tagged.size) lights.forEach(tag);
    lastCapture=-Infinity;
  }
  function update(camera,seconds,level) {
    uniforms.uReflectHarbor.value=0;
    if(!tagged.size || waterBounds.distanceToPoint(camera.position)>240 || camera.position.y <= level+.09) return;
    // The reflection reuses the main view's depth-shadow textures. On the
    // first frame the sun has no depth map for the reflected shader to sample.
    if(renderer.shadowMap.enabled && lights.some(light=>light.visible && light.castShadow && !light.shadow?.map)) return;
    camera.updateMatrixWorld();
    viewProjection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(viewProjection);
    if(!frustum.intersectsBox(waterBounds)) return;
    const moved=lastPosition.distanceToSquared(camera.position)>6.25 || lastRotation.angleTo(camera.quaternion)>.07;
    if(seconds<lastCapture || seconds-lastCapture>=.14 || (moved && seconds-lastCapture>=.045) || (seconds>lastCapture && everyFrame())) {
      if(!aimMirror(mirror,camera,up,-level,uniforms.uHarborProjection.value,.01)) return;
      mirror.layers.set(reflectionLayer);
      target ??= new T.WebGLRenderTarget(448,256,{type:T.HalfFloatType,minFilter:T.LinearFilter,magFilter:T.LinearFilter,generateMipmaps:false,stencilBuffer:false});
      uniforms.tHarborMirror.value=target.texture;
      const oldTarget=renderer.getRenderTarget(), oldBackground=scene.background;
      const autoShadow=renderer.shadowMap.autoUpdate, alpha=renderer.getClearAlpha(), xr=renderer.xr.enabled;
      renderer.getClearColor(savedColor);
      scanLights(seconds); lit.length=0;
      for(const light of sceneLights) if(light.layers.test(camera.layers) && !light.layers.isEnabled(reflectionLayer)) lit.push(light);
      try {
        for(const light of lit) light.layers.enable(reflectionLayer);
        renderer.xr.enabled=false;
        renderer.shadowMap.autoUpdate=false;
        scene.background=null;
        renderer.setClearColor(0x000000,0);
        renderer.setRenderTarget(target);
        renderer.clear();
        renderer.render(scene,mirror);
      } finally {
        for(const light of lit) light.layers.disable(reflectionLayer);
        scene.background=oldBackground;
        renderer.setRenderTarget(oldTarget);
        renderer.setClearColor(savedColor,alpha);
        renderer.shadowMap.autoUpdate=autoShadow;
        renderer.xr.enabled=xr;
      }
      lastPosition.copy(camera.position);lastRotation.copy(camera.quaternion);
      lastCapture=seconds;captures++;
    }
    uniforms.uReflectHarbor.value=1;
  }
  function dispose() {
    setReflectors([]);target?.dispose();uniforms.tHarborMirror.value=null;
  }
  return {setReflectors,update,dispose,info:()=>({captures,active:uniforms.uReflectHarbor.value===1})};
}
