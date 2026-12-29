// The street events, in one list (street-events/index.js plays them, director.mjs picks). One file each.
import { bowling } from './bowling.mjs';
import { van } from './van.mjs';
import { unicorn } from './unicorn.mjs';
import { hillballs } from './hillballs.mjs';
import { highfive } from './highfive.mjs';
import { rival } from './rival.mjs';
import { judges } from './judges.mjs';

/** What the director brings (director.mjs). */
export const KINDS = Object.freeze([bowling, van, unicorn, hillballs, highfive, rival]);
/** What answers something the player did, whatever the director is at (index.js). */
export const REACTIONS = Object.freeze([judges]);
