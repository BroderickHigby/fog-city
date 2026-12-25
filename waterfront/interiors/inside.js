// The inside of a house: fetched when the player comes near, drawn near the house, lit without a lamp in the
// scene (a new light would build every shader in the city again). Daylight from the panes and lamplight after
// dark are a term in the inside's own materials (houseLight), with one color a house.
import * as THREE from 'three';
import { createGltfLoader } from '../../src/render/gltf-loader.ts';
import { fcUniforms } from '../../src/render/materials.ts';
import { CITY_ASSET_ROOT } from '../asset-root.mjs';
import { findLandmark } from '../city/find-landmark.mjs';

const FETCH_M = 125, SHOW_M = 75; // from the edge of the house

/** The light in one house: `light(day, night)` sets it; `lit(material)` gives it to a standard material. */
export function houseLight(day, night) {
  const uniforms = { fcHouseLight: { value: new THREE.Color() } }, byDay = new THREE.Color(...day), byNight = new THREE.Color(...night);
  /** More of it on what faces up. `near`: leaves right at the camera thin out instead of filling the picture. */
  function lit(material, { near = false } = {}) {
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.fragmentShader = 'uniform vec3 fcHouseLight;\n' + shader.fragmentShader
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        ${near ? `if ( smoothstep( .5, 1.5, length( vViewPosition ) ) < fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( .06711056, .00583715 ) ) ) ) ) discard;` : ''}`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += diffuseColor.rgb * fcHouseLight * ( .725 + .275 * dot( normal, normalize( ( viewMatrix * vec4( 0., 1., 0., 0. ) ).xyz ) ) );`);
    };
    material.customProgramCacheKey = () => `house-light-${near}`;
    return material;
  }
  return { lit, light: (dark) => uniforms.fcHouseLight.value.copy(byDay).lerp(byNight, dark) };
}

/**
 * `look` has the building's own part: `load()` when the inside is made in code (a promise of its root; else
 * house.model is fetched), `open(model)` once, when the landmark is in the scene
 * (returns the door leaves: [{ door, node, turn }]), `build(root, { low, model })` once the inside is there
 * (returns { group, hidden, update({ eye, night, within }) }; `hidden`: parts of the outside to take away; `within`: the camera itself is in a room). `find(scene)` and
 * `stand(group)` are for an outside that is not one of the city's landmarks. `house.hide` names meshes or materials of the outside model that
 * stand in the way once the inside is there.
 */
export function createInside(scene, house, look, { low = false, load = null, base } = {}) {
  const read = load ?? look.load ?? (() => createGltfLoader().loadAsync(CITY_ASSET_ROOT + house.model).then((g) => g.scene));
  let leaves = [], model = null, asked = false, inside = null;
  const hidden = []; // (of the outside, while the inside is drawn)
  const doors = house.createDoors((door, angle) => { for (const leaf of leaves) if (leaf.door === door) leaf.node.rotation.y = leaf.turn * angle; });
  return {
    house, doors,
    update(eye) {
      const far = Math.max(Math.abs(eye.x - house.at.x), Math.abs(eye.z - house.at.z)) - house.reach;
      if (inside && inside.group.visible !== far < SHOW_M) { inside.group.visible = far < SHOW_M; for (const o of hidden) o.visible = !inside.group.visible; }
      if (far > FETCH_M) return;
      if (!model) { model = look.find ? look.find(scene) : findLandmark(scene, house.landmark); if (!model) return; leaves = look.open(model) ?? []; }
      if (!asked) {
        asked = true;
        read().then((root) => {
          root.updateMatrixWorld?.(true);
          const made = look.build(root, { low, model });
          if (look.stand) look.stand(made.group); else for (const part of ['position', 'rotation', 'scale']) made.group[part].copy(model[part]);
          made.group.updateMatrixWorld(true);
          const hide = new Set(house.hide);
          model.traverse((o) => { if (o.isMesh && (hide.has(o.name) || hide.has(o.material.name))) { o.visible = false; hidden.push(o); } });
          for (const o of made.hidden ?? []) { o.visible = false; hidden.push(o); }
          scene.add(made.group);
          inside = made;
        }).catch((error) => console.warn(`[waterfront] the inside of ${house.id}`, error));
      }
      if (inside?.group.visible) {
        const [u, v] = house.toPlan(eye.x, eye.z);
        inside.update({ eye: [u, v], night: fcUniforms.fcNight.value, within: base !== undefined && house.insideAt(u, v, eye.y - base - 1) });
      }
    },
    get ready() { return inside !== null; },
  };
}
