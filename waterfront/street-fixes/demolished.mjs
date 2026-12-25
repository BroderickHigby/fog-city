// Buildings of the 2010 survey that stood where a street of today runs: they are gone, so the game leaves them out.
// Found by the count of scripts/qa/waterfront/route-audit/city-lanes.mjs: the line of a new street goes through them.
const ids = (list) => list.map((n) => '201006.' + n);

/** Treasure Island and Yerba Buena Island: the navy's housing and sheds, replaced by the new street grid. (Buildings 1, 2 and 3 still stand.) */
const TREASURE_ISLAND = ids([
  '0000209', '0000244', '0000332', '0000337', '0000379', '0000955', '0001127', '0001295', '0001590', '0001612',
  '0002052', '0003074', '0003092', '0003429', '0003843', '0003864', '0003913', '0003996', '0004097', '0004218',
  '0004236', '0004249', '0004308', '0005703', '0005709', '0005858', '0006526', '0006675', '0006827', '0006854',
  '0006869', '0006890', '0006914', '0006927', '0006972', '0006978', '0006994', '0006997', '0007028', '0007036',
  '0007047', '0007061', '0007067', '0007068', '0007096', '0007178', '0007312', '0007376', '0007944', '0013537',
  '0013583', '0013639', '0013843', '0156371', '0172642', '0173375', '0173377', '0173597',
]);
/** The public housing at Sunnydale (Malosi and Harmonia Streets) and Potrero Terrace (Arkansas Street), rebuilt with new streets. */
const REBUILT_HOUSING = ids([
  '0010427', '0010550', '0010569', '0010680', '0027570',
]);
/** What was left of the old bus terminal over First Street. */
const OLD_TERMINAL = ids(['0000060', '0000060-tower']);

export const DEMOLISHED = Object.freeze([...TREASURE_ISLAND, ...REBUILT_HOUSING, ...OLD_TERMINAL]);
