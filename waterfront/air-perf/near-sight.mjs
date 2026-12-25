// The large file of one thing in the city, fetched when somebody who is near sees it (issue 492).
//
// A few models and pictures wait for the first draw of the plain version that stands there until then: the apartment house at
// Third and Folsom (11.6 MB), the photographed walls of the office at 560 20th Street. But a camera on a hilltop, or in the
// air, draws half of the city. A jump on the map to Twin Peaks fetched that house, three miles away and ten pixels high,
// in the middle of the jump, and the streets that the jump waits for shared the line with it.
//
// So what stands there first has to look right from farther away than this.

/** Metres from the camera to the thing. (55 m of house are 57 pixels of a screen 1080 high from here.) */
export const NEAR_SIGHT_M = 900;

/** Calls `load` once: at the first draw of one of the `meshes` for a camera within `metres` of `at` ({ x, y, z }). */
export function onNearSight(meshes, at, metres, load) {
  const before = new Map(meshes.map((mesh) => [mesh, Object.hasOwn(mesh, 'onBeforeRender') ? mesh.onBeforeRender : null]));
  const drawn = function (renderer, scene, camera, ...rest) {
    before.get(this)?.call(this, renderer, scene, camera, ...rest);
    const eye = camera.matrixWorld.elements;
    if (Math.hypot(eye[12] - at.x, eye[13] - at.y, eye[14] - at.z) > metres) return;
    for (const [mesh, hook] of before) if (hook) mesh.onBeforeRender = hook; else delete mesh.onBeforeRender;
    load();
  };
  for (const mesh of meshes) mesh.onBeforeRender = drawn;
}
