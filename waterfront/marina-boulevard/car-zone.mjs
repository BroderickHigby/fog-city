// Marina Boulevard is a showcase street: while the camera is on it or on the Green, more of the parked
// cars draw from the fleet's real models, and from farther away (street-life/real-cars.js reads this zone).
import { REAL_CAR_ZONES } from '../street-life/real-cars.js';

export const MARINA_CAR_ZONE = Object.freeze({ box: Object.freeze([-4860, -1330, -3480, -1000]), range: 80, max: 18 });
if (!REAL_CAR_ZONES.includes(MARINA_CAR_ZONE)) REAL_CAR_ZONES.push(MARINA_CAR_ZONE);
