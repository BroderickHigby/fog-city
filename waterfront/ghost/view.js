// Ghost races: the ghost car in the street. One see-through car in a single pale material (no
// shadow, nothing to hit) and a name tag with the driver's name and time. index.js drives it.
import * as T from 'three';
import { fleetDrawLift, vehicleFamilyTiers } from '../family-models.js';

export const GHOST_VIEW = Object.freeze({ model: 'sedan', near: 13, hide: 420, tagFrom: 14, tagTo: 160, colour: 0x9fe8ff, glow: 0x1f6f8c, opacity: .42 });

function tagTexture(canvas, text) {
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = 'rgba(12,22,28,.8)'; g.fillRect(0, 8, canvas.width, 48);
  g.fillStyle = '#9fe8ff'; g.fillRect(0, 8, 8, 48);
  g.fillStyle = '#ffffff'; g.font = '600 26px system-ui, sans-serif'; g.textBaseline = 'middle';
  g.fillText(text, 18, 33, canvas.width - 26);
}

export function createGhostView({ scene }) {
  const group = new T.Group();
  group.name = 'ghost-car';
  group.visible = false;
  scene.add(group);
  const material = new T.MeshStandardMaterial({ color: GHOST_VIEW.colour, emissive: GHOST_VIEW.glow, roughness: .5, metalness: 0,
    transparent: true, opacity: GHOST_VIEW.opacity, depthWrite: false });
  const canvas = document.createElement('canvas');
  canvas.width = 384; canvas.height = 64;
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  const tag = new T.Sprite(new T.SpriteMaterial({ map: texture, depthWrite: false, transparent: true }));
  tag.scale.set(3, .5, 1); tag.renderOrder = 4; tag.visible = false;
  scene.add(tag);
  let loaded = false, loading = null, label = '';

  /** The car model loads the first time a ghost is wanted (the fleet's sedan, usually in memory already). */
  function load() {
    loading ??= vehicleFamilyTiers(GHOST_VIEW.model).then((tiers) => {
      const car = (tiers.mid ?? tiers.near ?? tiers.far).clone(true);
      car.position.set(0, 0, 0); car.rotation.set(0, 0, 0); car.visible = true;
      car.traverse((o) => { if (o.isMesh) { o.material = material; o.castShadow = false; o.receiveShadow = false; o.renderOrder = 3; } });
      group.add(car);
      loaded = true;
    }).catch((error) => { console.warn('Ghost car unavailable', error); loading = null; });
    return loading;
  }

  return {
    load,
    setLabel(text) {
      if (text === label) return;
      label = text;
      tagTexture(canvas, text);
      texture.needsUpdate = true;
    },
    /** pose: { x, y, z, heading, pitch }; viewer: { x, z } (the camera's ground point). */
    update(pose, viewer) {
      const d = viewer ? Math.hypot(viewer.x - pose.x, viewer.z - pose.z) : 0;
      group.visible = loaded && d > GHOST_VIEW.near && d < GHOST_VIEW.hide; // (near is from the camera, about 8 m behind the player: never a ghost inside the player's own car, on the grid or level with it)
      if (group.visible) {
        group.position.set(pose.x, pose.y + fleetDrawLift(pose.x, pose.z), pose.z);
        group.rotation.set(pose.pitch ?? 0, -pose.heading, 0, 'YXZ');
      }
      tag.visible = loaded && d > GHOST_VIEW.tagFrom && d < GHOST_VIEW.tagTo;
      tag.position.set(pose.x, pose.y + 2.05, pose.z);
    },
    hide() { group.visible = false; tag.visible = false; },
    info: () => ({ loaded, visible: group.visible, tag: tag.visible, label, x: group.position.x, z: group.position.z }),
  };
}
