// What stands on the left side of Mason Street from the old commissary to the west end of Crissy Field, and on
// the Coast Guard lot across the field: airplane hangars, Army workshops, a barracks and offices, not houses.
// Pure data (no three.js); model.js draws it. Sources and what is not known: README.md.
//
// Every lot keeps the shape of its city footprint (DataSF ynuv-fyni) and the heights of its laser survey. `frame`
// is the middle of the lot and the direction of its long side: s runs along that side, t to the right of it on the
// map. A lot is a list of blocks; heights are meters above the lowest ground at its walls.
//   block: s, t: [from, to]; eave, ridge; roof: 'gable' (ridge along `ridgeOn`, 's' or 't'), 'hip' or 'flat';
//          faces: { '+s' | '-s' | '+t' | '-t': a row of openings (model.js, FACES) }.

const steel = (extra = {}) => ({ kind: 'steel', every: 5.2, width: 3.4, sill: 1.5, height: 2.7, ...extra });
const sash = (floors, extra = {}) => ({ kind: 'sash', every: 3.3, width: 1.15, floors, ...extra });

/** The two hangars of 1921 (photos of 2008 to 2024): corrugated metal walls, a low red sheet roof, and a raised
 * closed strip a quarter as wide along the ridge with a few small openings. */
const hangar = (front, back) => ({
  s: [-24.9, 24.9], t: [-17.4, 17.4], eave: 6.6, ridge: 12, roof: 'gable', ridgeOn: 's', skin: 'metal', monitor: { half: 4.3, rise: 1.6, inset: 2, panes: 4 },
  faces: { '-s': front, '+s': back, '+t': steel({ sill: 2.6, every: 12.4, width: 2.6, height: 1.6 }), '-t': steel({ sill: 2.6, every: 12.4, width: 2.6, height: 1.6 }) },
});
const lowBand = { kind: 'steel', every: 5.4, width: 4.9, sill: 1.1, height: 2.4 };

export const LOTS = Object.freeze([
  { id: '201006.0001463', name: 'Seaplane hangar (937)', tower: true, frame: [-6644.43, -1158.06, 0.9797, -0.2005], foot: 3.31, blocks: [
    hangar(lowBand, { kind: 'slide', every: 9.6, width: 5.2, height: 5.6 }),
  ] },
  { id: '201006.0001467', name: 'Landplane hangar (926)', tower: true, frame: [-6614.80, -1042.72, -0.9377, 0.3476], foot: 3.17, blocks: [
    hangar({ kind: 'hangar', width: 13.7, height: 6.1 }, lowBand),
  ] },
  { id: '201006.0002072', name: 'Maintenance shop (933)', tower: true, frame: [-6645.23, -1098.51, 0.2295, 0.9733], foot: 3.27, blocks: [
    { s: [-35.3, 35.3], t: [-9.45, 9.4], eave: 6, ridge: 9.4, roof: 'gable', ridgeOn: 's', skin: 'metal', monitor: { half: 2.5, rise: 1.5, inset: 1, panes: 22, tint: 'amber' },
      faces: { '-t': steel({ every: 5.05, doorEvery: 4 }), '+t': lowBand, '-s': { kind: 'garage', every: 6.4, width: 4.4, height: 4.2 }, '+s': { kind: 'garage', every: 6.4, width: 4.4, height: 4.2 } } },
  ] },
  { id: '201006.0010529', name: 'Shop (935)', frame: [-6622.27, -1130.75, 0.9734, -0.2289], foot: 3.26, blocks: [
    { s: [-9.6, 9.6], t: [-9.4, 9.4], eave: 6.4, ridge: 10.2, roof: 'gable', ridgeOn: 's', monitor: { half: 2.4, rise: 1.4, inset: 1.2, panes: 6 }, faces: { '+s': steel({ every: 5.6, doorEvery: 3 }), '-s': steel(), '+t': steel(), '-t': steel() } },
  ] },
  { id: '201006.0013013', name: 'Shop (934)', frame: [-6610.65, -1079.62, 0.9729, -0.2313], foot: 3.23, blocks: [
    { s: [-10.1, 10.1], t: [-7.5, 7.5], eave: 4.9, ridge: 7.9, roof: 'gable', ridgeOn: 's', vents: 3, faces: { '+s': { kind: 'garage', every: 4.8, width: 3.7, height: 3.5 }, '-s': steel(), '+t': steel(), '-t': steel() } },
  ] },
  // The Army's maintenance shop of 1959: a concrete frame filled with glass, today a climbing gym.
  { id: '201006.0001005', name: 'Glass hall (924)', frame: [-6583.66, -979.88, -0.4506, -0.8927], foot: 3.46, blocks: [
    { s: [-37, 37.1], t: [-3, 22.2], eave: 10.4, roof: 'flat', eaves: 0.9, faces: { '+t': { kind: 'curtain', every: 5.6, sill: 0.9, rows: 2 }, '-t': { kind: 'curtain', every: 5.6, sill: 0.9, rows: 2 }, '-s': { kind: 'curtain', every: 6, sill: 0.9, rows: 2 },
      '+s': { kind: 'garage', every: 8, width: 5, height: 6.6, door: 'redDoor' } } },
    { s: [-12, 13], t: [4, 15], base: 10.6, eave: 13.2, roof: 'flat', skin: 'metal', faces: {} },
    { s: [-8.4, 13.1], t: [-22.1, -3], eave: 7.4, roof: 'flat', faces: { '-t': steel(), '+s': steel(), '-s': steel() } },
  ] },
  { id: '201006.0003888', name: 'Shop (920)', frame: [-6532.73, -919.23, 0.6666, 0.7454], foot: 3.59, blocks: [
    { s: [-18.8, 18.8], t: [-10.4, 10.4], eave: 5.5, ridge: 8.9, roof: 'gable', ridgeOn: 's', vents: 5, tint: 'roofBrown', faces: { '-t': steel({ every: 3.7, width: 3.5, sill: 1.2, height: 2.8 }), '+t': steel(), '-s': { kind: 'garage', every: 6.4, width: 4.4, height: 4.1 }, '+s': steel() } },
  ] },
  { id: '201006.0090848', name: 'Guardhouse (654)', frame: [-6530.68, -870.01, 0.6239, -0.7815], foot: 4.65, blocks: [
    { s: [-6.3, 5.9], t: [-5.1, 5.1], eave: 5, ridge: 7.2, roof: 'hip', tint: 'tile', faces: { '+s': { kind: 'arches', every: 3, width: 1.9, height: 3.2 }, '-s': sash(1), '+t': sash(1), '-t': sash(1) } },
  ] },
  // The headquarters: a two-story center with two dormers and a porch, a one-story wing on each side, low links between.
  { id: '201006.0005138', name: 'Headquarters (651)', tower: true, frame: [-6483.61, -876.94, -0.8326, -0.5538], foot: 4.24, blocks: [
    { s: [-7.5, 7.5], t: [-4.3, 8.2], eave: 7.6, ridge: 11.2, roof: 'hip', tint: 'tile', dormers: 2, faces: { '+t': sash(2, { every: 2.9, door: true }), '-t': sash(2), '+s': sash(2, { from: 2 }), '-s': sash(2, { from: 2 }) } },
    { s: [7.4, 10], t: [-3.5, 7], eave: 3.9, roof: 'flat', faces: { '+t': { kind: 'arches', every: 2.4, width: 1.5, height: 2.9 }, '-t': sash(1) } },
    { s: [-10, -7.4], t: [-3.5, 7], eave: 3.9, roof: 'flat', faces: { '+t': { kind: 'arches', every: 2.4, width: 1.5, height: 2.9 }, '-t': sash(1) } },
    { s: [9.8, 20.2], t: [-9.9, 9.4], eave: 4.6, ridge: 7.4, roof: 'hip', tint: 'tile', faces: { '+t': sash(1), '-t': sash(1), '+s': sash(1), '-s': sash(1) } },
    { s: [-20.2, -9.8], t: [-7.5, 9.4], eave: 4.6, ridge: 7.4, roof: 'hip', tint: 'tile', faces: { '+t': sash(1), '-t': sash(1), '+s': sash(1), '-s': sash(1) } },
    { s: [-2.7, 3], t: [8.2, 9.9], eave: 3.7, roof: 'flat', faces: { '+t': { kind: 'arches', every: 2.7, width: 1.7, height: 3 } } },
  ] },
  // Stilwell Hall, the enlisted men's barracks of 1921: arches on the ground floor, an open porch behind square
  // posts above them, a closed third floor, and a wing at each end with a curved Mission top.
  { id: '201006.0001459', name: 'Stilwell Hall (650)', frame: [-6428.06, -832.27, -0.9485, -0.3168], foot: 3.62, blocks: [
    { s: [16, 28.3], t: [-12.1, 26], eave: 11, ridge: 13.8, roof: 'gable', ridgeOn: 't', tint: 'tile', mission: ['+t'], faces: { '+t': sash(3, { every: 3.2, width: 1.7 }), '-t': sash(3), '+s': sash(3), '-s': sash(3) } },
    { s: [-28.3, -16], t: [-12.1, 26], eave: 11, ridge: 13.8, roof: 'gable', ridgeOn: 't', tint: 'tile', mission: ['+t'], faces: { '+t': sash(3, { every: 3.2, width: 1.7 }), '-t': sash(3), '+s': sash(3), '-s': sash(3) } },
    { s: [-16.1, 16.1], t: [0.9, 13], eave: 11, ridge: 13.8, roof: 'gable', ridgeOn: 's', tint: 'tile', sign: { text: 'STILWELL HALL', on: '+t', at: 0.5, y: 3.62, size: 0.42 }, faces: {
      '+t': [{ kind: 'arches', every: 3.15, width: 2.1, height: 3.3, open: 3 }, { kind: 'porch', every: 3.15, width: 2.75, y0: 4.35, y1: 7.05 }, sash(3, { every: 3.15, width: 1.2, from: 3 })], '-t': sash(3) } },
    { s: [-5.9, 12.9], t: [-26, 0.9], eave: 8.4, ridge: 11.2, roof: 'hip', tint: 'tile', faces: { '-t': sash(2), '+s': sash(2), '-s': sash(2) } },
  ] },
  { id: '201006.0001702', name: 'Shop beside Stilwell Hall (649)', frame: [-6349.33, -830.20, -0.2999, -0.9540], foot: 4.20, blocks: [
    { s: [-24.9, 24.9], t: [-15.85, 15.85], eave: 7, roof: 'flat', eaves: 0.4, faces: { '+s': { kind: 'garage', every: 7.4, width: 3.6, height: 3.6 }, '-s': steel(), '+t': steel({ every: 6.6, width: 1.9, height: 1.7, sill: 2 }), '-t': steel({ every: 6.6, width: 1.9, height: 1.7, sill: 2 }) } },
  ] },
  { id: '201006.0002234', name: 'Two sheds side by side (644)', frame: [-6268.37, -838.92, 0.9891, 0.1474], foot: 2.88, blocks: [
    { s: [-19.7, 0], t: [-15.9, 15.9], eave: 4.7, ridge: 7.2, roof: 'gable', ridgeOn: 't', tint: 'roofBrown', skinTone: 'cream', faces: { '-t': { kind: 'hangar', width: 7.4, height: 4.2, shut: true }, '+t': steel(), '+s': steel({ width: 1.8, height: 1.6, sill: 2 }), '-s': steel({ width: 1.8, height: 1.6, sill: 2 }) } },
    { s: [0, 19.7], t: [-15.9, 15.9], eave: 4.7, ridge: 7.2, roof: 'gable', ridgeOn: 't', tint: 'roofBrown', skinTone: 'cream', faces: { '-t': { kind: 'hangar', width: 7.4, height: 4.2, shut: true }, '+t': steel(), '+s': steel({ width: 1.8, height: 1.6, sill: 2 }), '-s': steel({ width: 1.8, height: 1.6, sill: 2 }) } },
  ] },
  // Two hangars of 1923 joined by offices: white plaster, curved Mission tops at both ends and in the middle, red window
  // frames, and the field's name in block letters on the new roof. (335 ft long, as this footprint is.)
  { id: '201006.0001114', name: 'Air Reserve hangars (643)', frame: [-6178.32, -831.16, 0.9894, 0.1455], foot: 2.90, blocks: [
    { s: [-51, 51], t: [-10.55, 10.55], eave: 5, ridge: 7.9, roof: 'gable', ridgeOn: 's', mission: ['-s', '+s'], walls: [-9, 9], roofText: 'CRISSY FIELD', faces: { '-t': steel({ every: 4.9, width: 3.4, sill: 1.1, height: 2.6, doorEvery: 9, frame: 'red' }), '+t': steel({ every: 4.9, width: 3.4, sill: 1.1, height: 2.6, frame: 'red' }),
      '-s': { kind: 'hangar', width: 9.4, height: 4.4, shut: true }, '+s': { kind: 'hangar', width: 9.4, height: 4.4, shut: true } } },
  ] },
  { id: '201006.0003390', name: 'Air mail hangar (640)', tone: 'cream', frame: [-6078.46, -813.54, -0.9882, -0.1532], foot: 3.11, blocks: [
    { s: [-23.1, 7.5], t: [-11.3, 13.7], eave: 5.6, ridge: 9.2, roof: 'gable', ridgeOn: 't', faces: { '+t': { kind: 'hangar', width: 15, height: 5, shut: true }, '-t': steel(), '-s': steel({ height: 2.4 }), '+s': steel({ height: 2.4 }) } },
    { s: [7.4, 23.1], t: [-2.2, 4.5], eave: 3.5, roof: 'flat', faces: { '+t': sash(1), '-t': sash(1), '+s': sash(1) } },
  ] },
  // The Army's food store of 1989, today a sports store: one wide floor, a covered entrance toward the field.
  { id: '201006.0000181', name: 'Old commissary (610)', frame: [-5784.97, -812.48, -0.1602, -0.9871], foot: 2.75, tone: 'sand', blocks: [
    { s: [-48.5, 48.7], t: [-32.6, 32.5], eave: 8.6, roof: 'flat', tileEdge: true, panels: 6.2, sign: { text: 'SPORTS BASEMENT', on: '+s', at: 0.7, y: 6, size: 1.35 },
      faces: { '+s': { kind: 'freight', every: 16, width: 3.2, height: 3.4, plain: true }, '-t': { kind: 'arches', every: 5.4, width: 4.7, height: 3.6, square: true, from: 0.45, to: 0.95, glazed: true }, '-s': { kind: 'freight', every: 13, width: 3.6, height: 3.8, plain: true } } },
  ] },
  { id: '201006.0000989', name: 'Cold store (653)', tower: true, frame: [-5746.47, -835.03, -0.1697, -0.9855], foot: 2.96, tone: 'sand', blocks: [
    { s: [-56.4, -26.5], t: [-9.6, 10.6], eave: 6.1, roof: 'flat', faces: { '+t': { kind: 'freight', every: 7.4, width: 3.4, height: 3.6 }, '-s': steel({ height: 1.6, sill: 2.6 }) } },
    { s: [-26.5, 24.6], t: [-9.1, 9.4], eave: 7.4, roof: 'flat', faces: { '+t': { kind: 'freight', every: 7.4, width: 3.4, height: 3.6 }, '+s': steel({ height: 1.6, sill: 2.6 }) } },
    { s: [24.6, 56.4], t: [-12.8, 8], eave: 6.1, roof: 'flat', faces: { '+t': { kind: 'freight', every: 7.4, width: 3.4, height: 3.6 }, '+s': steel({ height: 2.2 }), '-t': steel({ height: 2.2 }) } },
  ] },
  { id: '201006.0131338', name: 'Field house', frame: [-5961.76, -786.71, -0.9906, -0.1370], foot: 3.77, blocks: [
    { s: [-5.2, 5.2], t: [-4.8, 4.8], eave: 3.5, ridge: 5.3, roof: 'gable', ridgeOn: 's', faces: { '+t': sash(1, { door: true }), '-t': sash(1), '+s': sash(1), '-s': sash(1) } },
  ] },
  // The old Coast Guard station across the field: white wood, red roofs.
  { id: '201006.0093516', name: 'Coast Guard house', frame: [-6512.41, -1137.52, 0.6170, -0.7870], foot: 2.85, blocks: [
    { s: [-6.9, 6.9], t: [-4.4, 4.4], eave: 5.6, ridge: 8.4, roof: 'gable', ridgeOn: 's', faces: { '+t': sash(2, { every: 2.8, door: true }), '-t': sash(2, { every: 2.8, door: true }), '+s': sash(2), '-s': sash(2) } },
  ] },
  { id: '201006.0040809', name: 'Coast Guard keeper\'s house', frame: [-6493.59, -1122.78, 0.7887, 0.6148], foot: 2.84, blocks: [
    { s: [-6.9, 4.9], t: [-6.5, 6.5], eave: 7.2, ridge: 10.6, roof: 'hip', faces: { '+t': sash(2, { every: 3 }), '-t': sash(2, { every: 3 }), '+s': sash(2), '-s': sash(2) } },
    { s: [4.9, 6.9], t: [-2.8, 3.1], eave: 3.3, roof: 'flat', faces: { '+s': { kind: 'arches', every: 2.8, width: 2, height: 2.7, square: true } } },
  ] },
  { id: '201006.0008998', name: 'Coast Guard station', frame: [-6459.99, -1101.43, 0.6095, -0.7928], foot: 2.94, blocks: [
    { s: [-9.5, 9.5], t: [-10.4, 8.6], eave: 9.4, ridge: 13.4, roof: 'hip', faces: { '+t': sash(3, { every: 3.1, from: 1 }), '-t': sash(3, { every: 3.1 }), '+s': sash(3, { every: 3.1 }), '-s': sash(3, { every: 3.1 }) } },
    { s: [-5.5, 5.4], t: [8.6, 10.4], eave: 3.6, roof: 'flat', faces: { '+t': { kind: 'arches', every: 2.7, width: 1.9, height: 2.9, square: true } } },
    { s: [-11.3, -9.5], t: [-9.3, 5.6], eave: 3.6, roof: 'flat', faces: { '-s': sash(1) } },
    // (the lookout: the survey's highest point here is 16.1 m)
    { s: [-2, 2], t: [-3, 1], base: 11, eave: 15, ridge: 16.1, roof: 'hip', faces: { '+t': sash(1, { every: 1.9, up: 0.5 }), '-t': sash(1, { every: 1.9, up: 0.5 }), '+s': sash(1, { every: 1.9, up: 0.5 }), '-s': sash(1, { every: 1.9, up: 0.5 }) } },
  ] },
  { id: '201006.0040157', name: 'Coast Guard boathouse', frame: [-6433.56, -1105.41, -0.7929, -0.6094], foot: 2.82, blocks: [
    { s: [-9.1, 9.1], t: [-5.4, 5.4], eave: 4.7, ridge: 6.8, roof: 'gable', ridgeOn: 's', faces: { '+s': { kind: 'garage', every: 5, width: 3.6, height: 3.4 }, '-s': { kind: 'garage', every: 5, width: 3.6, height: 3.4 }, '+t': sash(1), '-t': sash(1) } },
  ] },
]);

/** City records these replace: the lots and the "-tower" records the survey cut out of their ridges. */
export const REPLACED = Object.freeze(LOTS.flatMap((l) => (l.tower ? [l.id, `${l.id}-tower`] : [l.id])));

/** A point of a lot's frame on the map. */
export const place = ([cx, cz, ux, uz], s, t) => [cx + ux * s - uz * t, cz + uz * s + ux * t];
