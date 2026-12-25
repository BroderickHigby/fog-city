// The Great Highway along Ocean Beach, Balboa St to Sloat Blvd: a divided road of two lanes each way.
//
// The fault. The road graph gives each of its two carriageways the class default for an arterial: three
// lanes and 14.7 m. Their centre lines are only 10 to 14 m apart, so the two overlapped by up to 4.7 m and
// the road was one field of asphalt 25 m wide, with cars parked along both sides of it.
//
// The correction: two lanes and 8 m each (lanes of 3.65 m and a narrow shoulder), on the same lines. That
// leaves 2 to 6 m between them for the median, and no parking lane, as on the real road.
// The rows of street-widths.mjs carry it; the median itself is great-highway-median.mjs.
export const HIGHWAY_WIDTH = 8;
export const HIGHWAY_NODES = Object.freeze(['n28009000', 'n27982000', 'n27981000', 'n27966000', 'n27942000', 'n32904000']);
/** Both carriageways of each block, north to south, as roads.json has them: ...101 runs north, ...201 south. */
export const HIGHWAY_LINES = Object.freeze({
  c6432101: [[-10356.13, 2501.78], [-10349.42, 2495.49], [-10347.38, 2434.17], [-10342.94, 2365.01], [-10349.91, 2277.41], [-10357.26, 2266.92]],
  c6432201: [[-10357.26, 2266.92], [-10361.59, 2276.56], [-10354.42, 2364.94], [-10358.96, 2433.57], [-10361.01, 2495.23], [-10356.13, 2501.78]],
  c6433101: [[-10336.02, 2681.3], [-10330.4, 2671.18], [-10348.5, 2516.13], [-10356.13, 2501.78]],
  c6433201: [[-10356.13, 2501.78], [-10361.01, 2516.39], [-10343.82, 2672.72], [-10336.02, 2681.3]],
  c6434101: [[-10324.77, 2781.95], [-10318.93, 2767.95], [-10325.56, 2699.37], [-10336.02, 2681.3]],
  c6434201: [[-10336.02, 2681.3], [-10339.35, 2701.55], [-10333.93, 2768.5], [-10324.77, 2781.95]],
  c6435101: [[-10273.27, 3496.17], [-10270.26, 3477.08], [-10270.74, 3426.24], [-10264.48, 3336.21], [-10263.12, 3275.74], [-10263.7, 3210.19], [-10269.18, 3136.56], [-10299.83, 2949.34], [-10310.49, 2863.32], [-10316.63, 2796.66], [-10324.77, 2781.95]],
  c6435201: [[-10324.77, 2781.95], [-10331.42, 2794.93], [-10322.92, 2866.45], [-10311.71, 2946.5], [-10281.23, 3134.19], [-10275.39, 3209.83], [-10274.06, 3273.13], [-10276.79, 3331.25], [-10284.76, 3426.37], [-10283.15, 3477.97], [-10273.27, 3496.17]],
  c6436101: [[-9954.1, 6662.91], [-9950.1, 6643.82], [-9951.86, 6579.29], [-10119.8, 4952.27], [-10162.36, 4540.11], [-10248.12, 3706.65], [-10260.08, 3581.48], [-10265.25, 3510], [-10273.27, 3496.17]],
  c6436201: [[-10273.27, 3496.17], [-10279.05, 3510.86], [-10258.51, 3707.05], [-10216.01, 4114.38], [-10172.39, 4540.9], [-10129.75, 4953.69], [-9963.46, 6579.53], [-9961, 6645.56], [-9954.1, 6662.91]],
});
export const HIGHWAY_FIXES = Object.freeze(Object.entries(HIGHWAY_LINES).map(([id, points]) =>
  Object.freeze({ id, lanes: 3, lanesTo: 2, was: 14.7, before: points, widthM: HIGHWAY_WIDTH, after: points })));
