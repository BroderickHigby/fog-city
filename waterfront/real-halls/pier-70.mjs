// The shipyard at Pier 70, 20th Street east of Illinois Street: machine shops of red brick, foundries of
// concrete, plate shops and warehouses of corrugated metal. The city's generator had drawn homes with bay windows
// and garages here. Same form as ../crissy-buildings/plans.mjs (its model.js draws them); sources: README.md.
//
// Every lot keeps the shape of its city footprint and the height of its laser survey. Names with a number follow
// the National Register form, matched by place, plan and height; names without one are not identified.

const windows = (extra = {}) => ({ kind: 'steel', every: 5.4, width: 3.8, sill: 1.6, height: 2.8, ...extra });
const doors = (extra = {}) => ({ kind: 'garage', every: 8.5, width: 5, height: 5.2, ...extra });
/** A steel-framed hall in corrugated metal: high window bands on the long sides, tall doors at the ends. */
const metalHall = (s, t, eave, ridge, tone, extra = {}) => ({
  s, t, eave, ridge, roof: 'gable', ridgeOn: 's', skin: 'metal', skinTone: tone, trim: tone, tint: tone === 'rust' ? 'roofRust' : 'roofZinc',
  faces: { '+t': windows({ sill: eave * 0.45, height: eave * 0.36, every: 6.2, width: 5 }), '-t': windows({ sill: eave * 0.45, height: eave * 0.36, every: 6.2, width: 5 }), '+s': doors(), '-s': doors() }, ...extra,
});
/** A round-headed row of tall windows in brick, as in the machine shop of 1885. */
const arches = (extra = {}) => ({ kind: 'arches', every: 5.2, width: 2.6, height: 6.4, glazed: true, ...extra });
const concrete = (s, t, eave, floors, extra = {}) => ({
  s, t, eave, roof: 'flat', panels: 5.6,
  faces: Object.fromEntries(['+t', '-t', '+s', '-s'].map((k) => [k, windows({ floors, every: 5.6, width: 4.4, sill: 1.2, height: 2.4, doorEvery: 5 })])), ...extra,
});
const low = (s, t, eave, tone = 'sage') => ({ s, t, eave, ridge: eave + (t[1] - t[0]) * 0.16, roof: 'gable', ridgeOn: 's', skin: 'metal', skinTone: tone, trim: tone, tint: 'roofZinc',
  faces: { '+t': windows({ sill: 1.4, height: 1.4, width: 2.2, every: 4.4 }), '-t': windows({ sill: 1.4, height: 1.4, width: 2.2, every: 4.4 }), '+s': doors({ height: 3, width: 3, every: 5 }), '-s': doors({ height: 3, width: 3, every: 5 }) } });

export const PIER_70 = Object.freeze([
  // 20th Street, south side. The oldest part of the yard: a long brick shop with a raised strip along its roof
  // and a concrete link across the middle.
  { id: '201006.0000154', name: 'Machine shop (113 and 114)', tower: true, brick: true, tone: 'brick', frame: [712.78, 3902.95, -0.9972, 0.0744], foot: 3.9, below: 1.2, blocks: [
    { s: [-73, 73], t: [-13.8, 26.6], eave: 9, ridge: 13.2, roof: 'gable', ridgeOn: 's', tint: 'roofZinc', monitor: { half: 5, rise: 1.7, inset: 5, panes: 26 },
      faces: { '+t': arches(), '-t': arches(), '+s': arches({ every: 5.8 }), '-s': arches({ every: 5.8 }) } },
    { s: [12.1, 73], t: [-26.6, -13.8], eave: 7.2, roof: 'flat', faces: { '-t': arches({ height: 4.6 }), '+s': arches({ height: 4.6 }), '-s': arches({ height: 4.6 }) } },
    { s: [-6.6, 16.2], t: [-8, 27], eave: 15.4, roof: 'flat', skinTone: 'pour', panels: 5.6, faces: { '+t': [{ kind: 'garage', every: 8, width: 5.4, height: 5.6 }, windows({ sill: 7, height: 6.6, every: 5.6, width: 4.4 })], '-t': windows({ sill: 11.6, height: 2.4 }), '+s': windows({ sill: 11.6, height: 2.4 }), '-s': windows({ sill: 11.6, height: 2.4 }) } },
  ] },
  { id: '201006.0005212', name: 'Foundry, north bay (115)', tone: 'pour', frame: [672.72, 3937.93, -0.9975, 0.0709], foot: 4.6, below: 1.4, blocks: [concrete([-30.5, 30.5], [-5.2, 5.2], 12.4, 2)] },
  { id: '201006.0001013', name: 'Foundry (115)', tone: 'pour', frame: [674.49, 3962.96, 0.9974, -0.0715], foot: 4.8, below: 1.4, blocks: [
    { s: [-30.5, 30.4], t: [-18.6, 18.7], eave: 11.4, ridge: 14.6, roof: 'gable', ridgeOn: 's', tint: 'roofZinc', panels: 6, monitor: { half: 4.6, rise: 1.8, inset: 3, panes: 12 },
      faces: { '+t': windows({ sill: 1.8, height: 6.6, every: 6, width: 4.8 }), '-t': windows({ sill: 1.8, height: 6.6, every: 6, width: 4.8 }), '+s': windows({ sill: 1.8, height: 6.6, every: 6, width: 4.8, doorEvery: 4 }), '-s': windows({ sill: 1.8, height: 6.6, every: 6, width: 4.8, doorEvery: 4 }) } },
  ] },
  { id: '201006.0000429', name: 'Warehouse (116)', tower: true, tone: 'pour', frame: [683.96, 4009.27, 0.9976, -0.0688], foot: 5, below: 1.6, blocks: [
    concrete([-36.6, 24.8], [-28, 28.2], 9.8, 2), concrete([24.8, 36.6], [-12.4, 28.2], 9.8, 2),
    { s: [-10.5, 10.5], t: [-10, 11], base: 10, eave: 13.2, roof: 'flat', faces: Object.fromEntries(['+t', '-t', '+s', '-s'].map((k) => [k, windows({ sill: 0.7, height: 1.8 })])) },
  ] },
  { id: '201006.0001684', name: 'Heavy warehouse (14)', frame: [767.66, 3932.86, 0.997, -0.0774], foot: 3.95, blocks: [
    metalHall([-21.5, 0], [-18.1, 18.1], 14.2, 19.6, 'zinc', { ridgeOn: 't', faces: { '-t': [doors({ width: 6, height: 6.5 }), windows({ sill: 8.4, height: 3.4 })], '+t': [doors({ width: 6, height: 6.5 }), windows({ sill: 8.4, height: 3.4 })], '-s': windows({ sill: 7.6, height: 4.2, every: 6, width: 5 }) } }),
    metalHall([0, 21.5], [-18.1, 18.1], 14.2, 19.6, 'zinc', { ridgeOn: 't', faces: { '-t': [doors({ width: 6, height: 6.5 }), windows({ sill: 8.4, height: 3.4 })], '+t': [doors({ width: 6, height: 6.5 }), windows({ sill: 8.4, height: 3.4 })], '+s': windows({ sill: 7.6, height: 4.2, every: 6, width: 5 }) } }),
  ] },
  // North side.
  { id: '201006.0001234', name: 'Forge shop (105)', tower: true, brick: true, tone: 'brick', frame: [754.01, 3838.57, 0.9972, -0.0743], foot: 3.55, blocks: [
    { s: [-34, 34], t: [-14.4, 14.4], eave: 8.6, ridge: 13, roof: 'gable', ridgeOn: 's', tint: 'roofZinc', monitor: { half: 3.6, rise: 1.8, inset: 3, panes: 14 },
      faces: { '+t': arches({ height: 5.8 }), '-t': arches({ height: 5.8 }), '+s': [doors({ every: 30, width: 5.4, height: 5.4 })], '-s': arches({ height: 5.8 }) } },
  ] },
  { id: '201006.0019602', name: 'Steam house (103)', tone: 'pour', frame: [804.7, 3852.78, -0.9971, 0.0767], foot: 3.45, blocks: [
    { s: [-9.4, 9.4], t: [-5.9, 5.9], eave: 13.4, roof: 'flat', panels: 4.7, faces: Object.fromEntries(['+t', '-t', '+s', '-s'].map((k) => [k, windows({ sill: 1.6, height: 8.6, every: 4.7, width: 3 })])) },
  ] },
  { id: '201006.0000971', name: 'Planing mill (108)', tone: 'putty', frame: [845.85, 3825.29, -0.0731, -0.9973], foot: 3.6, blocks: [
    concrete([-31, 16.7], [-13.2, 32.1], 14.2, 3),
    { s: [16.7, 31], t: [25, 32.1], eave: 7, roof: 'flat', faces: { '-t': windows(), '+t': windows(), '+s': windows() } },
    { s: [-30.5, -24], t: [-23.4, -13.2], eave: 6, roof: 'flat', faces: { '-t': windows(), '-s': windows() } },
  ] },
  { id: '201006.0005675', name: 'Garage (19)', frame: [846.53, 3864.28, -0.997, 0.0777], foot: 3.7, blocks: [
    metalHall([-18.7, 18.7], [-7.8, 7.8], 6.3, 9.2, 'sage', { faces: { '+t': doors({ every: 7, width: 4.2, height: 4.2 }), '-t': windows({ sill: 1.8, height: 2.6 }), '+s': windows({ sill: 1.8, height: 2.6 }), '-s': doors({ width: 4.2, height: 4.2 }) } }),
  ] },
  { id: '201006.0002318', name: 'Shop behind the office', brick: true, tone: 'brick', frame: [668.13, 3806.85, 0.997, -0.0778], foot: 3.8, blocks: [
    { s: [-30.8, 30.8], t: [-9.8, 9.8], eave: 10.4, ridge: 13.9, roof: 'gable', ridgeOn: 's', tint: 'roofZinc', vents: 4, faces: { '+t': arches({ height: 3.6 }), '-t': arches({ height: 3.6 }), '+s': arches({ height: 3.6 }), '-s': arches({ height: 3.6 }) } },
  ] },
  { id: '201006.0000268', name: 'Plate shop (109)', frame: [702.97, 3732.14, 0.997, -0.0778], foot: 3.5, blocks: [
    metalHall([-18.4, 73.8], [-17, 8.3], 8, 11.6, 'zinc', { monitor: { half: 3, rise: 1.4, inset: 4, panes: 18 } }),
    metalHall([-73.8, -18.4], [-17.6, 23.2], 7.4, 12, 'sage'),
    { s: [-73.7, -54.6], t: [-23.2, -17.6], eave: 5, roof: 'flat', skin: 'metal', skinTone: 'sage', faces: { '-t': windows({ height: 1.8 }) } },
  ] },
  { id: '201006.0001268', name: 'Pipe and electric shop (38)', tone: 'putty', frame: [829.22, 3761.28, 0.9969, -0.0785], foot: 3.4, blocks: [
    concrete([-21.6, 21.5], [-14.2, 23.7], 12.2, 3), concrete([-21.1, 10.3], [-23.5, -14.2], 12.2, 3),
  ] },
  { id: '201006.0002894', name: 'Welding hall (36)', frame: [864.86, 3749.85, 0.0743, 0.9972], foot: 3.8, below: 2.8, blocks: [
    metalHall([-32.3, 32.3], [-7.7, 7.7], 20, 23.4, 'iron', { faces: { '+t': windows({ sill: 12, height: 5.6, every: 6.4, width: 5.2 }), '-t': windows({ sill: 12, height: 5.6, every: 6.4, width: 5.2 }), '+s': { kind: 'garage', every: 20, width: 8, height: 12 }, '-s': { kind: 'garage', every: 20, width: 8, height: 12 } } }),
  ] },
  { id: '201006.0000436', name: 'Light warehouse on the pier (6)', frame: [955.09, 3786.11, -0.5923, -0.8057], foot: 3.95, below: 3.9, blocks: [
    metalHall([-78, 78], [-12.5, 12.6], 12.8, 17, 'zinc', { monitor: { half: 2.8, rise: 1.2, inset: 6, panes: 30 } }),
  ] },
  // The yard toward 22nd Street.
  { id: '201006.0001567', name: 'Warehouse of six floors (2)', tone: 'pour', frame: [797.92, 4008.85, -0.0764, -0.9971], foot: 4.1, blocks: [
    concrete([-36, 36], [-11.3, 11.7], 23.9, 6), { s: [11.8, 18.7], t: [-11.7, -5], base: 24, eave: 27, roof: 'flat', faces: {} },
  ] },
  { id: '201006.0001311', name: 'Welding shed (66)', frame: [875.13, 4002.75, 0.0768, 0.997], foot: 3.95, blocks: [
    metalHall([-33.6, 33.6], [-13.9, 13.9], 10.6, 14.6, 'rust', { monitor: { half: 3, rise: 1.4, inset: 3, panes: 14 } }),
  ] },
  { id: '201006.0010410', name: 'Substation, west half (21)', frame: [909.08, 3979.38, 0.0759, 0.9971], foot: 3.85, blocks: [metalHall([-11.7, 11.7], [-7.8, 7.8], 9, 12, 'sage', { monitor: { half: 1.8, rise: 1.3, inset: 2, panes: 4 }, faces: { '+s': doors({ every: 20, width: 4, height: 4.6 }), '-s': doors({ every: 20, width: 4, height: 4.6 }), '+t': windows() } })] },
  { id: '201006.0010429', name: 'Substation, east half (21)', frame: [924.72, 3978.24, 0.0738, 0.9973], foot: 3.85, blocks: [metalHall([-11.9, 11.9], [-7.7, 7.7], 9, 12, 'sage', { monitor: { half: 1.8, rise: 1.3, inset: 2, panes: 4 }, faces: { '+s': doors({ every: 20, width: 4, height: 4.6 }), '-s': doors({ every: 20, width: 4, height: 4.6 }), '-t': windows() } })] },
  { id: '201006.0002739', name: 'Tool room and office (11)', tone: 'cream', frame: [945.48, 3983.77, -0.0755, -0.9971], foot: 3.8, blocks: [
    { s: [-23.8, 23.8], t: [-11, 11], eave: 13.2, roof: 'flat', eaves: 0.4, faces: Object.fromEntries(['+t', '-t', '+s', '-s'].map((k) => [k, windows({ floors: 3, every: 3.8, width: 2.8, sill: 1.1, height: 2, frame: 'frame' })])) },
  ] },
  { id: '201006.0000113', name: 'Plate shop (12)', frame: [831.67, 4107.43, -0.0694, -0.9976], foot: 4.05, blocks: [
    { s: [-34.8, 62], t: [-38, 38], eave: 14.2, roof: 'flat', skin: 'metal', skinTone: 'zinc', faces: Object.fromEntries(['+t', '-t', '+s', '-s'].map((k) => [k, [doors({ every: 19, width: 6, height: 6.4 }), windows({ sill: 8.2, height: 4.2, every: 6.3, width: 5.4 })]])) },
    // (its roof is a row of raised glass strips from side to side, the Aiken roof of the Register's form)
    ...[-26, -10, 6, 22, 38, 54].map((s) => ({ s: [s - 3.6, s + 3.6], t: [-36.5, 36.5], base: 14.4, eave: 17.8, roof: 'flat', skin: 'metal', skinTone: 'zinc', faces: { '+s': windows({ sill: 0.6, height: 2.1, every: 5.2, width: 4.6 }), '-s': windows({ sill: 0.6, height: 2.1, every: 5.2, width: 4.6 }) } })),
    metalHall([-62, -34.8], [-11.1, 4.7], 9.4, 12, 'zinc'),
  ] },
  { id: '201006.0004174', name: 'Stress relieving shop (16)', frame: [860.74, 4163.46, -0.0764, -0.9971], foot: 4.05, blocks: [metalHall([-23.3, 23.3], [-8, 8], 11, 14, 'zinc')] },
  { id: '201006.0054076', name: 'Washroom (25)', frame: [846.15, 4149.31, 0.0778, 0.997], foot: 4, blocks: [low([-8, 8], [-4.7, 4.7], 4)] },
  { id: '201006.0078247', name: 'Shed in the court, with its raised hopper', tower: true, frame: [846.03, 4173.73, -0.9975, 0.0704], foot: 4.05, blocks: [low([-7.5, 7.5], [-4.6, 4.6], 5.4), { s: [-2.6, 2.6], t: [-2.6, 2.6], base: 5.6, eave: 12.6, roof: 'flat', skin: 'metal', skinTone: 'rust', faces: {} }] },
  // Small sheds of the ship repair yard, not identified.
  { id: '201006.0012569', name: 'Yard shed', frame: [761.09, 3743.49, 0.9973, -0.0732], foot: 3.35, blocks: [low([-12.8, 12.9], [-6.2, 6.2], 5.2, 'zinc')] },
  { id: '201006.0041965', name: 'Yard shed', frame: [728.8, 3745, -0.9975, 0.0713], foot: 3.45, blocks: [low([-9.8, 8.7], [-2.4, 5.1], 3.1)] },
  { id: '201006.0106503', name: 'Yard shed', frame: [712.3, 3744.88, -0.9969, 0.0791], foot: 3.5, blocks: [low([-7.7, 7.7], [-3.8, 3.8], 2.9)] },
  { id: '201006.0053221', name: 'Yard shed', frame: [834.96, 3789.93, 0.9981, -0.062], foot: 3.5, blocks: [low([-9.4, 9.4], [-4, 4], 4.6)] },
  { id: '201006.0019085', name: 'Yard shed', frame: [775.37, 3804.72, -0.997, 0.0776], foot: 3.8, blocks: [low([-9.2, 9.2], [-6.2, 6.2], 4.6, 'zinc')] },
  { id: '201006.0142454', name: 'Yard shed', frame: [726.9, 4003.27, -0.9972, 0.0754], foot: 4.2, blocks: [low([-6.1, 6.1], [-3.7, 3.7], 4.6)] },
]);
export const PIER_70_PARTS = Object.freeze([{ name: 'Pier 70 shipyard', x: 800, z: 3930, holds: () => true }]);
