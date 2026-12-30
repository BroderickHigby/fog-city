// From which side something comes, as he sees it (issue 462, test 11): its sound is heard there, and at a hit that edge of the screen turns red. Pure.

const wrap = (a) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
/** How far he would turn to see it: 0 ahead, a quarter turn on the right, half a turn behind. dx, dz: from him to it (m); view: the compass way he looks (radians). */
export const turnTo = (dx, dz, view) => wrap(Math.atan2(dx, -dz) - view);
/** For the ears, from -.8 (left) to .8: what stands at the edge of the picture is as far to the side as a sound goes, and what is behind him on the right is heard on the right. */
export const panOf = (a) => Math.max(-.8, Math.min(.8, 1.4 * Math.sin(a)));
/** The point on the edge of the screen on that side, in percent from its left and from its top: ahead is the top, behind the bottom. */
export const edgeOf = (a) => { const x = Math.sin(a), y = -Math.cos(a), k = 50 / Math.max(Math.abs(x), Math.abs(y)); return [50 + x * k, 50 + y * k]; };
