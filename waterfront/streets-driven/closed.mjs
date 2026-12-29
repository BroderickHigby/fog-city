// The blocks no car can drive (waterfront/streets-driven): they do not count, so every street, every district
// and the city can reach 100%. Written by survey.mjs (read its header for the two surveys) from the road file and
// the colliders of this commit: do not edit by hand, run `node waterfront/streets-driven/survey.mjs --write`.
// city.spec-node.mjs repeats the first survey on every run and fails when a block that counts is shut.
//
// 41 blocks are shut (4.6 km) and 19 are cut off (7.0 km), 2 are in a tunnel, of 15670 blocks.

/** No car fits through the gate: a building stands on the street, or it is open water. */
export const SHUT = Object.freeze([
  'c105000', // 1st St, 58 m
  'c10961000', // Reno Pl, 20 m
  'c12929000', // Unnamed 42, 84 m
  'c13676000', // Windsor Pl, 41 m
  'c14257000', // Trade Winds Ave, 206 m
  'c14289000', // Kelham St, 65 m
  'c14308000', // Avenue of the Palms, 190 m
  'c14311000', // Garden Walk, 175 m
  'c14312000', // Garden Walk, 194 m
  'c14317000', // Seven Seas Ave, 89 m
  'c14327000', // Seven Seas Ave, 131 m
  'c14342000', // Passiflora Way, 133 m
  'c14358000', // Portway Psge, 843 m
  'c15078000', // Lysette St, 37 m
  'c15089000', // Lick Pl, 105 m
  'c15095000', // Catherine Ct, 38 m
  'c15233000', // 21st St, 141 m
  'c15235000', // 22nd St, 103 m
  'c15298000', // Yerba Buena Rd, 30 m
  'c15354000', // Walnut St, 237 m
  'c15358000', // Pier 50 Vly, 427 m
  'c19814000', // Ccsf Parking Lot, 119 m
  'c19846000', // Gaiser Ct, 56 m
  'c19966000', // Torrens Ct, 39 m
  'c2266000', // Amity Aly, 27 m
  'c2546000', // August Aly, 105 m
  'c3092000', // Brant Aly, 84 m
  'c4082000', // Clay St, 105 m
  'c4367000', // Copper Aly, 51 m
  'c4625000', // De Forest Way, 41 m
  'c5186000', // Ellis St, 100 m
  'c5203000', // Elm St, 21 m
  'c5228000', // Emma St, 43 m
  'c6290000', // Golding Ln, 43 m
  'c6933000', // Hobart Aly, 38 m
  'c7156000', // Icehouse Aly, 48 m
  'c7759000', // Kearny St, 52 m
  'c7896000', // Kirkwood Ave, 87 m
  'c8079000', // Lamson Ln, 31 m
  'c8587000', // Mabel Aly, 33 m
  'c9043000', // Minna St, 97 m
]);

/** The gate is free, but no car gets there from any place the game starts a drive. */
export const CUT_OFF = Object.freeze([
  'c10591000', // Pontiac St, 35 m
  'c13690000', // Winter Pl, 60 m
  'c14248000', // I-80 Eastbound, 2811 m
  'c14249000', // I-80 Westbound, 2810 m
  'c15085000', // Old Chinatown Ln, 56 m
  'c15087000', // Wagner Aly, 32 m
  'c15088000', // Attridge Aly, 31 m
  'c15104000', // Campus Ln, 43 m
  'c15207000', // Al Scoma Way, 258 m
  'c15356000', // Pier 45 Vly, 305 m
  'c19939000', // Toll Plaza Tunnel, 97 m
  'c2086000', // Acorn Aly, 43 m
  'c4666000', // Decker Aly, 28 m
  'c5014000', // Duncombe Aly, 49 m
  'c5056000', // Ecker St, 66 m
  'c5461000', // Fella Pl, 52 m
  'c7823000', // Keyes Aly, 36 m
  'c8309000', // Leona Ter, 72 m
  'c8634000', // Malden Aly, 69 m
]);

/** In a tunnel that no car can enter: the street is not on the ground over it. */
export const IN_TUNNEL = Object.freeze([
  'c14240000', // I-80 Eastbound, 341 m
  'c14245000', // I-80 Westbound, 268 m
]);

/** Every block that does not count. */
export const CLOSED = Object.freeze([...SHUT, ...CUT_OFF, ...IN_TUNNEL]);
