
// ---- the instance transform (moved from props_types.wgsl as it was) ----
// A prop's model-space point and normal as its instance places and turns them:
// its scale (and a vegetation instance's), a boat's roll and pitch afloat, the
// pad's and basin's grade, its yaw, the wind, the ground's gradient under
// vegetation and a coastal tree's lean. props.rs composes this file after
// props_types.wgsl into every props module (`pr_types_src`), so the colour,
// shadow and cull passes place a prop alike. The street trees' instance words
// (eo-props `veg_instance`: the mirror bit and the rest) are decoded here
// (W1-VARIETY, T6V); the base decodes none.

// a local normal as the instance turns it (a boat afloat: its roll and pitch).
fn pr_local_dir(i: PrInstance, n: vec3<f32>) -> vec3<f32> {
    if (pr_afloat_on(i)) {
        return pr_afloat_turn(pr_afloat(i), n);
    }
    return n;
}

fn pr_local(i: PrInstance, p: vec3<f32>) -> vec3<f32> {
    var l = p * i.scale * pr_veg_scale(i);
    if (pr_afloat_on(i)) {
        return pr_afloat_turn(pr_afloat(i), l);
    }
    if (i.model == PR_TACTILE_PAD || i.model == PR_TREE_BASIN || i.model == PR_YARD_FENCE) {
        // (a rear-yard fence piece: the ground's grade along its length, its boards plumb.)
        // The pad takes the ramp's running slope along its depth; a tree basin the street's grade along the kerb.
        l.y = l.y + l.z * i.slope;
    }
    return l;
}

fn pr_world(i: PrInstance, p: vec3<f32>, w: f32) -> vec3<f32> {
    let r = pr_rot(i.yaw, pr_local(i, p));
    var o = i.pos + r + pr_wind(i, p, w);
    o.y = o.y + dot(pr_veg_grad(i), r.xz);
    let lean = pr_tree_lean(i);
    o.x = o.x + lean.x * r.y;
    o.z = o.z + lean.y * r.y;
    return o;
}

fn pr_world_leaf(i: PrInstance, p: vec3<f32>, uv: vec2<f32>, w: f32, is_leaf: bool) -> vec3<f32> {
    var world = pr_world(i, p, w);
    if (is_leaf) {
        world = world + pr_leaf_wiggle(i, p, uv, w);
    }
    return world;
}
