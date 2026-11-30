# Far-land surface scans

The far-land shader (`landforms.js`) multiplies its vertex and survey colours by two tiling scans. Each scan is divided by its own mean colour in the shader, so the palette in code stays in charge and the scans add only light, dark and grain.

| File | Source | Licence | Use |
|---|---|---|---|
| `land-scrub.webp` (1024 px) | Poly Haven `aerial_grass_rock`, diffuse map, https://polyhaven.com/a/aerial_grass_rock | CC0 | Level and rolling ground: grass, scrub and stony patches. Sampled at 173 m and 617 m per tile. |
| `land-rock.webp` (1024 px) | Poly Haven `sandstone_cracks`, diffuse map, https://polyhaven.com/a/sandstone_cracks | CC0 | Steep faces: Alcatraz cliffs, Marin sea cliffs and road cuts. Projected sideways at 71 m per tile. |

Both files were resized from the 2K source with ImageMagick and encoded with `cwebp -q 82`. The linear mean colours in the shader are (0.172, 0.124, 0.028) for scrub and (0.644, 0.362, 0.179) for rock. Measure again if a file changes.

Alcatraz (`alcatraz.js`) is authored by hand from the island's published dimensions (about 510 m by 180 m, summit 41 m) and building positions. It uses no survey raster. The USGS 3DEP export for the island returned HTTP 504 on 2026-11-28.
