// Switches for the Marina Boulevard pass of 2026-11-30 (marina-blvd-2). Each one is an owner decision; the
// default is the safest choice that makes the row read as Mediterranean Revival from the Green.
//
// tileCoping: a clay tile pent along the parapet of the flat-topped Mediterranean houses (the visor of red
//   barrel tile that most of the row shows on Commons photographs). Moderne and ribbon fronts stay plain.
// copingSkip: street numbers that keep a plain parapet (houses photographed without a tile pent).
// coping: the pent's size in metres (out from the wall, rise, and the drop of its eave below the parapet top).
//   Sized so the tile reads from the Green (about 70 m): rise .9 m is about 8 px there.
// hipBack: the shed tile roofs get their back slope (a ridge from the air). Off: no street, Green or 800 m
//   camera sees it, and the triangles pay for the hedges.
// hedges: one clipped hedge per lot, in the widest free span of the ground-floor wall (hedgeSpan m or more).
// aprons: street number -> metres of drop from the garage sill to the sidewalk. A concrete ramp fills it.
//
// Pass 3 (marina-blvd-3, 2026-11-30, owner: "trailer-ready, highest-definition Marina Boulevard"):
// fine: the third detail tier and the lifted finishes (finishes.js). Off: the row is the marina-blvd-2 row.
// paint: chroma and value gain on the documented wall colours (liftPaint).
// fineRange: metres from a block's centre inside which its fine tier draws (muntins, eave tiles, rafter
//   tails, rail scrolls, lanterns). Casings, curtains, chimneys and awnings are in the older tiers.
// chimneys / awnings / juliets: shares of the houses that get each (0 to 1), picked by the lot seed.
// skyFill: extra sky and lawn bounce on the plaster, per weather. The fronts face north and never take
//   the sun in the game; the photographs show bright cream fronts.
// skyGlass: how bright the panes read by weather (the glass material's emissive share; .13 is the old value).
// roomGlow: share of the night window glow at dusk and blue hour (the rooms that are lit at night).
// planting: front-garden hedges, shrubs and clipped trees from the shrub and tree kits (../marina-boulevard).
// gardenDepth: metres from the wall to the front edge of a planting bed.
export const BOULEVARD = Object.freeze({
  fine: true,
  paint: Object.freeze({ chroma: 1.3, value: 1.04 }),
  fineRange: 170,
  chimneys: .6,
  awnings: .16,
  juliets: .5,
  skyFill: Object.freeze({ clear: .13, morning: .12, golden: .12, dusk: .1, 'blue-hour': .04, fog: .1, night: 0 }),
  skyGlass: Object.freeze({ clear: .46, morning: .42, golden: .42, fog: .38, dusk: .28, 'blue-hour': .16, night: .13 }),
  roomGlow: Object.freeze({ dusk: .5, 'blue-hour': .85 }),
  planting: true,
  gardenDepth: 1.7,
  tileCoping: true,
  copingSkip: Object.freeze([499]),
  copingStyles: Object.freeze(['classical', 'canted', 'twin', 'timber', 'picture', 'terrace']),
  coping: Object.freeze({ out: .8, rise: .9, drop: .98 }),
  hipBack: false,
  hedges: true,
  hedgeSpan: 1.6,
  aprons: Object.freeze({ 685: .41 }),
});
