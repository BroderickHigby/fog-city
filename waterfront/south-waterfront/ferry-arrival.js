// The full PBR landmark streams in two parts. At a waterfront start, draw
// its colour-only twin in the meantime. Both use the same clock and survey datum.
import { ModelRegistry } from '../../src/render/model-registry.ts';
import { LandmarkLayer } from '../../src/render/landmark-layer.ts';
import { fcUniforms } from '../../src/render/materials.ts';
import { disposeObject } from '../../src/render/tile-streamer.ts';
import { southGable } from './ferry-gable.js';
import { southDisplays } from './ferry-displays.js';
import { crownTower } from './ferry-crown.js';
import { marketHall, openShell } from './ferry-hall.js';
import { addNave, naveSteps } from './ferry-hall-nave.js';
import { door, backDoor, inMarket, lobby } from './ferry-hall-plan.mjs';
import { ferryTransform } from './plan.mjs';

const site = ferryTransform();
const cos = Math.cos(site.rotationY), sin = Math.sin(site.rotationY);
const approach = 42, sliceMs = 2;

// The two entrances line up beneath the clock. A restored player or a
// camera inside either wing can also arrive without crossing a doorway.
function nearMarket(point, reach) {
  if (!point || point.y > 18) return false;
  const dx = point.x - site.x, dz = point.z - site.z;
  const x = Math.abs(dx * cos - dz * sin), z = dx * sin + dz * cos;
  return inMarket(x, z) || (x < lobby + reach / 2 && z > door - reach && z < backDoor + reach);
}

// The west clock surround and arcade are photographic panels set into the
// stone. Give them the same sky fill so their seams don't show in shade.
// Below the wings' roof line the same stone stands in the same shade. It gets a smaller share, because the
// street and the canopies hold back part of the sky; without any, the base read as a second, darker building.
const STONE_FILL = new Map([
  ...['tower_sandstone', 'tower_sandstone_trim', 'clock-surround', 'tower-arcade-band'].map(name => [name, 1]),
  ...['sandstone', 'sandstone_trim', 'south_market_gray_ashlar'].map(name => [name, .72]),
  ...['west_portico_ashlar', 'west_portico_dressed_limestone', 'light_tower_flood.003', 'south_return_buff_ashlar'].map(name => [name, .5]),
]);

// The tower wears the same pale gray paint as the wings (photos of 2011, 2015 and 2019), on smooth walls. The file has a
// warmer, darker stone with courses for it, which looked purple under a blue sky. [mean of the picture, share of its relief that stays]
const TOWER_PAINT = new Map([
  ['tower_sandstone', [.298, .3]], ['tower_sandstone_trim', [.298, .3]], ['clock-surround', [.165, .75]], ['tower-arcade-band', [.115, .85]],
]);

function towerDaylight(model) {
  model.traverse(mesh => {
    const source = mesh.material;
    const fill = STONE_FILL.get(source?.name);
    if (!fill) return;
    const material = source.clone();
    const [mean, relief] = TOWER_PAINT.get(source.name) ?? [0, 0];
    if (mean) material.normalScale?.multiplyScalar(.3);
    material.onBeforeCompile = function (shader, renderer) {
      source.onBeforeCompile.call(this, shader, renderer);
      shader.uniforms.fcNight = fcUniforms.fcNight;
      shader.uniforms.fcStoneFill = { value: fill };
      shader.uniforms.fcTowerPaint = { value: [mean, relief] };
      shader.fragmentShader = 'uniform float fcNight, fcStoneFill, fcTowerPaint[ 2 ];\n' + shader.fragmentShader.replace(
        '#include <map_fragment>', `#include <map_fragment>
        if ( fcTowerPaint[ 0 ] > 0. ) diffuseColor.rgb = vec3( .396, .390, .374 )
          * mix( 1., min( 1.25, dot( diffuseColor.rgb, vec3( .2126, .7152, .0722 ) ) / fcTowerPaint[ 0 ] ), fcTowerPaint[ 1 ] );`).replace(
        '#include <lights_fragment_end>', `#include <lights_fragment_end>
        float vertical = 1.0 - smoothstep(.25, .85, abs(dot(nonPerturbedNormal, viewMatrix[1].xyz)));
        // Keep the authored contrast in direct sun and under the cornices.
        // The sky sets the strength, so the stone dims with the evening like the street in front of it.
        #if NUM_HEMI_LIGHTS > 0
        vec3 fcStoneSky = hemisphereLights[0].skyColor * vec3(.56, .51, .46);
        #else
        vec3 fcStoneSky = vec3(.38, .44, .54);
        #endif
        vec3 bounce = max(vec3(0.), fcStoneFill * diffuseColor.rgb * fcStoneSky - .8 * reflectedLight.directDiffuse);
        reflectedLight.indirectDiffuse += bounce * vertical * (1.0 - smoothstep(.08, .60, fcNight));
        // High up it takes light from the whole sky, which turned the gray mint or purple: most of that tint goes, by day.
        if ( fcTowerPaint[ 0 ] > 0. ) reflectedLight.indirectDiffuse = mix( reflectedLight.indirectDiffuse,
          dot( reflectedLight.indirectDiffuse, vec3( .2126, .7152, .0722 ) ) * vec3( .985, 1., 1.05 ), .8 * ( 1. - smoothstep( .08, .60, fcNight ) ) );`);
    };
    material.customProgramCacheKey = () => 'ferry-tower-daylight-v4';
    mesh.material = material;
  });
}

export function loadFerryPreview(loader) {
  return loader.loadAsync(new URL('./ferry-preview.glb', import.meta.url).href)
    .then(gltf => gltf.scene, error => { console.warn('[city] Ferry preview', error); return null; });
}

export function ferryArrival(root, loader, near, setShadows, preloaded) {
  let preview = near && (preloaded ?? loadFerryPreview(loader));
  let layer, hall, nave, pendingNave, showNave = false, closed = false, stage = 'pending';
  const dressed = new WeakSet();
  /** Its stone and its openings, once: they belong to its programs. */
  function dress(model) {
    if (dressed.has(model)) return;
    dressed.add(model);
    towerDaylight(model);
    openShell(model);
    crownTower(model);
  }
  function furnish(model) {
    dress(model);
    if (!hall) {
      hall = marketHall({ deferNave: true });
      hall.add(southDisplays(), southGable());
      if (showNave) nave = addNave(hall);
    }
    model.add(hall);
  }
  function retire() {
    if (!layer) return;
    layer.group.removeFromParent();
    disposeObject(layer.group);
    layer = null;
  }
  return {
    dress,
    get stage() { return stage; },
    place(entry, ground, fallbacks) {
      if (!preview) return;
      const registry = new ModelRegistry({
        load: async () => {
          const scene = await preview;
          preview = null;
          if (!scene) throw Error('Ferry preview unavailable');
          return scene;
        },
        clone: scene => scene,
        fallback: () => null,
      }, {});
      const pending = new LandmarkLayer({landmarks:[entry]}, registry, ground, () => {}, model => {
        if (closed || stage === 'detail') { disposeObject(model); return; }
        furnish(model);
        setShadows(model);
        layer = pending;
        root.add(layer.group);
        fallbacks.retire(entry.id);
        stage = 'preview';
      });
    },
    detail(model) {
      if (closed) return;
      // Reparent the hall before retiring the temporary shell. A person already
      // walking in the market sees the same interior throughout the handoff.
      furnish(model);
      stage = 'detail';
      retire();
    },
    // Only a pedestrian approaching either door starts speculative work.
    // A restored player or camera already at the entrance needs it this frame.
    updateMarket(walker, eye) {
      if (closed) return;
      showNave = nearMarket(walker, showNave ? 20 : 12) || nearMarket(eye, showNave ? 8 : 2);
      if (hall && !nave && (showNave || nearMarket(walker, approach))) {
        pendingNave ??= naveSteps(hall);
        const end = showNave ? Infinity : performance.now() + sliceMs;
        let step;
        do { step = pendingNave.next(); } while (!step.done && performance.now() < end);
        if (!step.done) return;
        nave = step.value;
        pendingNave = null;
        setShadows(nave);
      }
      if (nave) nave.visible = showNave;
    },
    update(minute) { layer?.update(minute); },
    dispose() {
      closed = true;
      pendingNave?.return();
      pendingNave = null;
      retire();
      hall = nave = null;
    },
  };
}
