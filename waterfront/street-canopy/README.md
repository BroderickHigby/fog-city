# Street trees

`tree-crowns.js` gives the street trees their models, leaf colors and pictures (drawn by `src/render/foliage.ts`).

- **Pictures first.** On a computer each tree is a flat picture from the first frame (`tree-pictures/*.webp`, eight
  views of each model, 260 KB in all). When the models have loaded they spread outward from the eye, and each tree fades
  from its picture to the near model and then to the full model (`src/render/tree-fade.ts`). Phones (`?quality=low`)
  load no pictures and keep the older levels.
- **Same tree in every level.** Two levels share a tree's pixels during the fade, so they must have the same outline.
  The near magnolia has a thinner trunk than the full one, so it borrows the full model's wood (`OWN_WOOD`).
- **Leaf color** is a factor on the leaf pictures (`LEAF_COLOR`), set against photographs of San Francisco streets. The
  flat pictures take the same factor, so a new color needs no new pictures.

After a change to a tree model or its maps, make the pictures again with a dev server running (needs `cwebp`):
see the first lines of `bake-pictures.mjs`. `bake.mjs` makes `crowns.json` (crown sizes from the survey).
