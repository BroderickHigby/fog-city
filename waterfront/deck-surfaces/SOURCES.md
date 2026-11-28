# Deck surface sources

Every map in this folder is made from a CC0 scan. The scan pixels were re-laid, graded and given
generated joints and fasteners by `work/waterfront-decks/generate_r1.py` (asset pass
2026-11-28, revision 1). No photograph with another licence is in these files.

| File | Tile | Scan | Licence |
|---|---|---|---|
| `timber-deck_albedo.webp`, `_normal.webp`, `_orm.webp` | 4.5 m x 4.5 m, 28 boards of 161 mm along v | Poly Haven `plank_flooring_03`, https://polyhaven.com/a/plank_flooring_03 | CC0 |
| `marine-concrete_albedo.webp`, `_normal.webp`, `_orm.webp` | 4 m x 4 m, saw-cut joints on both tile edges (4 m slabs), broom strokes along u | ambientCG `Concrete047A`, https://ambientcg.com/view?id=Concrete047A | CC0 |
| `pier-asphalt_albedo.webp`, `_normal.webp`, `_orm.webp` | 4.04 m x 4.04 m, no direction | Poly Haven `asphalt_04`, https://polyhaven.com/a/asphalt_04 (broad tone removed, roughness stretched, normal relief x1.6) | CC0 |
| `../pier39/timber-normal.webp`, `timber-orm.webp` | 2.56 m x 8 m (same as `timber.webp`) | Poly Haven `brown_planks_03`, https://polyhaven.com/a/brown_planks_03 | CC0 |

ORM maps: R ambient occlusion, G roughness, linear. B is written as 0 and the game does not read it (no metalnessMap; metalness stays 0); lossy WebP leaves a mean under 0.005 and a peak of 0.16. Normal maps: OpenGL (+Y), tangent space, linear.
