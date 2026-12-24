// The Presidio run's clean screen (owner, 2026-12-24: "Way too much text and stuff going on on this screen.
// Remove whatever we don't need. Esp for a mobile game"). While the loop runs, the screen keeps only what
// the player needs at that moment:
//  - the race: the place, the speed (and the boost bottles), the small map with the next turn;
//  - the fare: the time to the drop-off, the speed, the small map with the next turn;
//  - always: the Menu button, the touch controls (not the horn), one tutorial line, the reset hint when stuck.
// Everything else waits for the menu or for the end of the loop: the place name, cash and rides, Playground,
// Photo, the race button, "Next:", Bay FM, the street-name lines, the second direction arrow, the fare's
// price, the notice line that repeats the clock, "Now passing" text, the get-out prompt. On a phone the
// rider's spoken lines go too (the voice still plays), and the race's gap line.
// Pure apart from the CSS text: `loopHud(view)` says whether the clean screen is on.

/** On while the guided opening race is on its grid, counting down or racing, the loop's fare is booked, or its results card is up. */
export function loopHud({ openingRun = false, racePhase = 'idle', runPhase = 'off', parkRide = false, resultCard = false } = {}) {
  if (openingRun && ['grid', 'countdown', 'racing', 'banner'].includes(racePhase)) return true;
  return resultCard || parkRide || runPhase === 'race' || runPhase === 'fare';
}

/**
 * On for any other fare or shift while the player is in the cab (owner, 2026-12-24, his pictures of a shift on
 * his Mac): the same extras go, with its own class. `loop-hud` also keeps online play quiet, and an ordinary
 * fare must not do that. Free roam with no fare keeps its full screen.
 */
export function driveHud({ loop = false, fare = null, shiftOn = false, walking = false } = {}) {
  return !loop && !walking && (shiftOn || fare === 'pickup' || fare === 'drop');
}

const D = 'body.drive-hud';
const H = 'body.loop-hud';
export const LOOP_HUD_CSS = [
  // (gone for the whole loop)
  `${H} #hud header small, ${H} #place, ${H} .shift-meter, ${H} #race-start, ${H} #pg-open, ${H} #pg-way, ${H} #album-photo-btn,`
  + ` ${H} #sticky-next, ${H} #sticky-arrow, ${H} #caption-toggle, ${H} #bayfm-line, ${H} #notice, ${H} #act-prompt, ${H} #act-hint,`
  + ` ${H} #race-start-hint, ${H} #sticky-toast small, ${H} #sticky-toast b + *, ${H} #pg-toast, ${H} #sticky-finish-note small { display: none !important; }`,
  // (an ordinary fare or shift: one direction cue, the map card with its street, and the fare's own card)
  `${D} #hud header small, ${D} #place, ${D} .shift-meter, ${D} #race-start, ${D} #pg-open, ${D} #album-photo-btn, ${D} #sticky-next,`
  + ` ${D} #sticky-arrow, ${D} #bayfm-line, ${D} #caption-toggle, ${D} #act-hint, ${D} #act-prompt, ${D} #notice:empty { display: none !important; }`,
  // (the fare: the clock only, not the price)
  `${H} #trip-meter > div:first-child { display: none !important; }`,
  // (the small map card: the turn arrow and its distance, not the street name or the Find a fare button)
  `${H} #navcard #street, ${H} #navcard #hail { display: none !important; }`,
  // (the horn is a toy for free roam, not a loop control)
  `${H} #touch [data-key="horn"], ${H} #touch [data-key="rocket"], ${H} #race-rockets { display: none !important; }`,
  // (a local's spoken line lies over the taxi: the voice still plays)
  `${H} #lively-caption, body.sticky-run-card #race-caption { display: none !important; }`,
  // (a phone: less again; the voices still play)
  `@media (pointer: coarse), (max-height: 500px) { ${H} #race-caption, ${H} #race-gap, ${H} #race-clock, ${H} #sticky-toast { display: none !important; } }`,
  // (a phone: what is left is larger, readable at arm's length; the turn line takes the street name's room)
  `@media (pointer: coarse), (max-height: 500px) { ${H} #navcard #direction { font-size: 14px !important; font-weight: 700; letter-spacing: .02em; }`
  + ` ${H} #trip-meter small { font-size: 12px !important; } ${H} #trip-meter strong { font-size: 20px !important; } }`,
  // (after a loop that ended early: its note and the Race button, and nothing over them)
  ['#bayfm-line', '#caption-toggle', '#notice', '#pg-open', '#album-photo-btn', '#hail', '#sticky-next', '#sticky-arrow', '#act-prompt', '#act-hint', '#lively-caption', '#race-caption', '#race-start-hint']
    .map((id) => `body.loop-again ${id}`).join(', ') + ' { display: none !important; }',
  // (one line at a time: the race's money note first, in the tutorial line's place, then the tutorial line)
  `${H}:has(#sticky-finish-note) #sticky-coach { visibility: hidden; }`,
  // (a line that Dax says as the race ends lies on the note's title, "You earned $1,000": the voice still plays)
  'body:has(#sticky-finish-note) #race-caption { display: none !important; }',
  // (and the first tutorial line lies on what Dax says at the start)
  `${H}:has(#sticky-coach:not([hidden])) #race-caption { display: none !important; }`,
  `@media (pointer: coarse), (max-height: 500px) { ${H} #sticky-finish-note { position: fixed; top: calc(env(safe-area-inset-top, 0px) + 10px); } }`,
  // (the results card: nothing under the thumbs but its own buttons)
  `body.sticky-run-card #touch, body.sticky-run-card #touch-interact, body.sticky-run-card #meter { visibility: hidden !important; }`,
  // (the card at the end of a shift has its own Race button, and the last pay note showed half behind it)
  'body.sticky-shift-card #race-start, body.sticky-shift-card #notice { display: none !important; }',
  '.sticky-card button { min-height: 44px; }',
].join('\n');
