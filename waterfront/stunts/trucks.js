// The Crissy Field ramp trucks in the game (owner, 2026-12-14: "Add the ramp trucks to the game"). Their shape,
// deck and chassis are stunts/course.mjs; their mesh is stunts/view.js. main.js makes one of these and asks it,
// each car step, for the deck the cab rides (rideSurface) and the chassis it meets (obstacles), and each frame
// shows the trucks near the camera.
import { rampContact } from './course.mjs';
import { createRampTrucks } from './view.js';

export function attachRampTrucks(scene, course) {
  const contact = rampContact(course);
  let show = null;
  createRampTrucks(scene, course.trucks).then((fn) => { show = fn; }).catch((error) => console.warn('ramp trucks', error));
  return {
    rideSurface: (car) => contact.rideSurface(car),
    obstacles: (car) => contact.obstacles(car),
    frame: (viewer) => show?.(viewer),
  };
}
