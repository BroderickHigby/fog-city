// The streets fitted between their buildings, over the survey's street tables. scripts/assets/street-fit-widths.mjs
// writes public/tiles/sf/street-fits.json: {table: {list: [records]}}, each record by its id. The release packs hold
// the tables with these in (waterfront/build.mjs); a page that reads the plain files gets them in loadWorld.
export const FITS_FILE = 'street-fits.json';
/** The tables that change. */
export const FITTED_TABLES = Object.freeze(['roads.json', 'street-markings.json', 'street-furniture.json', 'street-signs.json']);

/**
 * One street table with its fitted records in place; the input stays as it is. An edge keeps what the tiles have
 * drawn (`bakedWidthM`, `bakedPoints`), for the ribbons (street-width-ribbons.js). Any other record names its fitted
 * fields in `fitted`: they win over the corrected junctions, signals and corner posts of street-widths.json. A record the table does not have is left out.
 */
export function applyStreetFits(file, table, fits) {
  const lists = fits?.[file];
  if (!lists || !table) return table;
  const out = { ...table };
  for (const [list, records] of Object.entries(lists)) {
    if (!Array.isArray(table[list])) continue;
    const byId = new Map(records.map((r) => [r.id, r]));
    out[list] = table[list].map((r) => {
      const f = byId.get(r.id);
      if (!f) return r;
      return list === 'edges' ? { ...r, ...f, bakedWidthM: r.widthM, ...(f.points ? { bakedPoints: r.points } : {}) } : { ...r, ...f, fitted: Object.keys(f) };
    });
  }
  return out;
}
