// The street events, in one list (street-events/index.js plays them, director.mjs picks). One file each.
import { bowling } from './bowling.mjs';
import { highfive } from './highfive.mjs';
import { judges } from './judges.mjs';

/** What the director brings (director.mjs). */
export const KINDS = Object.freeze([bowling, highfive]);
/** What answers something the player did, whatever the director is at (index.js). */
export const REACTIONS = Object.freeze([judges]);
