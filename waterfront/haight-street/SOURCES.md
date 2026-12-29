# Sources

All geometry, lettering and artwork are drawn by the game. No logo, photograph or artwork from a
source is copied. Real business names appear as plain lettering, per the owner's standing rule
(December 4, 2026) that real businesses and places keep their names. The murals are original game
art and show no real person.

| What | Source | How sure |
|---|---|---|
| Building footprints, heights, uses | DataSF Building Footprints (`ynuv-fyni`), as the game's collider tiles carry them | exact |
| Love on Haight and Ben & Jerry's on their footprints | `public/tiles/sf/storefront-names.json` (OpenStreetMap nodes 4359144390 and 4618068069), joined to `storefronts.json` | exact |
| Ben & Jerry's at 1480 Haight | [Ben & Jerry's shop page](https://www.benjerry.com/haightashbury) | exact |
| Addresses: Love on Haight 1400, Piedmont Boutique 1452, Amoeba Music 1855, The Booksmith, Decades of Fashion 1653, Wasteland 1660 | [San Francisco Travel shopping guide](https://www.sftravel.com/article/san-francisco-shopping-guide-to-haight-ashbury) | exact |
| Red Victorian at 1665 Haight | [Wikivoyage: San Francisco/Haight](https://en.wikivoyage.org/wiki/San_Francisco/Haight) | exact |
| Piedmont Boutique's legs hanging over the door | [San Francisco Travel](https://www.sftravel.com/article/san-francisco-shopping-guide-to-haight-ashbury), [Atlas Obscura](https://atlasobscura.com/places/dangling-legs-at-the-piedmont-boutique) | exact |
| Amoeba's building is a former bowling alley | [LocalWiki SF: Amoeba Records](https://localwiki.org/sf/Amoeba_Records) | exact |
| The clock at Haight and Ashbury that always reads 4:20 | [Lonely Planet: Haight & Ashbury](https://www.lonelyplanet.com/points-of-interest/haight-ashbury/1406555) | the clock is real; which corner building carries it is an estimate (the game puts it on the Ben & Jerry's corner) |

## Estimates

- Haight numbers run even on the north side and odd on the south (1500 Haight, the Doolan Building in
  `city-facades/catalog.json`, is on the north side; 1451 Pork Store Cafe and 1727 The Booksmith are
  mapped on the south side).
- Piedmont Boutique (1452) has no mapped storefront. Its footprint is the one between Love on Haight
  (1400) and Ben & Jerry's (1480) where 1452 falls by linear interpolation of the street numbers: a
  two-storey building, as the legs need an upstairs window.
- The Red Victorian (1665) is the three-storey hotel next to Decades of Fashion (1653, mapped) between
  Belvedere and Cole. Amoeba (1855) is the one-storey commercial building, 39 m of front, between
  Shrader and Stanyan on the south side.
- Shop widths, window spacing, sign sizes and the legs' size are estimates from the street's general
  look. Colours of the dressing (awnings, flags) are chosen by a hash of each building ID, not from
  photographs.
