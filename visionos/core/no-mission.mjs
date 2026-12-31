// The missions of the game's table (missions/table.mjs) that the drive does not run: robotaxi, bomb and heist. The table's
// rows load their files by import(); the drive runs only the getaway, whose file core/getaway.mjs imports itself, so the
// others stand here (visionos/tools/build-core.mjs), and a row of theirs that were started would say so.
export function start() {
  throw Error('this mission is not on the drive');
}
