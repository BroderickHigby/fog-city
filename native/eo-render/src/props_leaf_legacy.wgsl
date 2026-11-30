
// ---- the legacy leaves' chroma (moved from props_draw.wgsl as it was) ----
// `--crown-light`'s leaf card chroma (props_draw.wgsl's crown-light leaf block:
// a leaf takes this chroma, its luminance kept): a measured mature leaf's, as the
// far crowns' (hlod_trees.wgsl `FT_LEAF_CHROMA`). props.rs composes this file
// into every props module (`pr_types_src`) with one of its `llh:` blocks:
// `llh:on+` with `--legacy-leaf-hue` (W1-HUE's constant; in the base the same
// value), `llh:off+` without it; the markers are dropped.
// llh:off+
const PR_LEAF_CHROMA: vec3<f32> = vec3<f32>(0.64, 1.17, 0.50);
// llh:end
// llh:on+
const PR_LEAF_CHROMA: vec3<f32> = vec3<f32>(0.64, 1.17, 0.50);
// llh:end
