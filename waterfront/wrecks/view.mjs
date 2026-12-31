// What the camera shows in a real wreck: the car, from the hit until it is whole again on the road, also when the driver
// is thrown out of it. It went along with the driver, close behind him, and the car slid out of the picture: an empty street,
// and then a whole car. Pure; main.js view() asks it.
/** Does the view stay with the car? `empty`: the car without its driver (main.js), or null; `empty.bike`: the bike without its rider, who is put back on it (bail.mjs putBack). `wrecked`: the car is a wreck now. */
export const staysWithCar = (empty, wrecked) => Boolean(empty?.thrown && (wrecked || empty.bike));
