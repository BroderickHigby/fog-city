// Distances in metres on the mapped tread and on the land beside it.
@group(0) @binding(33) var park_margin_map: texture_2d<f32>;
@group(0) @binding(34) var<uniform> park_map_transform: vec4<f32>;

fn park_margin_sample(p: vec2<f32>) -> vec4<f32> {
    let uv = (p-park_map_transform.xy)*park_map_transform.zw;
    if (any(uv <= vec2<f32>(0.0)) || any(uv >= vec2<f32>(1.0))) {
        return vec4<f32>(3.0,9.0,-128.0,0.0);
    }
    let b = textureSampleLevel(park_margin_map, street_sampler, uv, 0.0);
    // A fully dry cell can carry the mineral track's coverage and tone in
    // the spare lake-height bytes. Interpolation is premultiplied by coverage.
    if (SF_PARK_UPPER_TRACK && b.g >= 1.0 && b.a < 0.999) {
        let coverage = 1.0 - b.a;
        return vec4<f32>((255.0*b.r-128.0)*(3.0/127.0), 9.0,
                         clamp((1.0-b.b)/coverage,0.0,1.0), -coverage);
    }
    let mown = select(0.0, 1.0 - b.b, b.g > 0.999 && b.a > 0.999);
    return vec4<f32>((255.0*b.r-128.0)*(3.0/127.0),9.0*b.g,
                     dot(b.ba,vec2<f32>(2.55,652.8))-128.0,mown);
}
