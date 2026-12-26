// Finds a landmark's model by name ('landmark:coit-tower') without walking the whole scene.
//
// Several districts wait for a landmark that streams in when the player comes near. Until then the
// name is not in the scene, and scene.getObjectByName reads every object (over 7,000) to say so.
// LandmarkLayer (src/render/landmark-layer.ts) puts each model straight into a group named
// 'landmarks', and the city adds those groups to its root, so only those need a look.

const LAYER = 'landmarks';

/** The landmark's root object, or null while its model has not loaded. */
export function findLandmark(scene, name) {
  for (const top of scene.children) {
    const found = top.name === LAYER ? inLayer(top, name) : inRoot(top, name);
    if (found) return found;
  }
  return null;
}

function inRoot(root, name) {
  for (const child of root.children) {
    if (child.name !== LAYER) continue;
    const found = inLayer(child, name);
    if (found) return found;
  }
  return null;
}

function inLayer(layer, name) {
  for (const model of layer.children) if (model.name === name) return model;
  return null;
}
