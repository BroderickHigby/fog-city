// The street events, in one list (street-events/index.js plays them, director.mjs picks). One file each.
import { bowling } from './bowling.mjs';
import { rival } from './rival.mjs';

/** What the director brings (director.mjs). */
export const KINDS = Object.freeze([bowling, rival]);
/** What answers something the player did, whatever the director is at (index.js). */
export const REACTIONS = Object.freeze([]);
