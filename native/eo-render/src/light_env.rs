//! Global environment-variable controls for lighting, bounce rates, and surface
//! roughness/specular response (`EO_LIGHT_*`, `EO_FLOOR_*`, `EO_SURFACE_*`, `EO_EXPOSURE_EV`).
//!
//! Works globally across **every** light source in the renderer (sun, sky, street
//! lamps, headlamps, taillights, shop windows, neon signs, garage luminaires,
//! GTAO colour multi-bounce, and analytical ground/deck bounce) and across every
//! opaque floor and surface texture.
//!
//! When no `EO_*` lighting environment variables are set, `is_active()` is `false`
//! and `const EO_LIGHT_ENV_ACTIVE: bool = false;` lets Naga/Metal constant-fold
//! every branch completely out (`0.000 ms` GPU overhead, bit-identical default).

use std::cell::Cell;
use std::sync::OnceLock;
use std::sync::atomic::{AtomicBool, Ordering};

/// Environment variable names, defaults, and safe physical clamp ranges.
pub const VAR_LOCAL_GAIN: &str = "EO_LIGHT_LOCAL_GAIN";
pub const VAR_SUN_GAIN: &str = "EO_LIGHT_SUN_GAIN";
pub const VAR_SKY_GAIN: &str = "EO_LIGHT_SKY_GAIN";
pub const VAR_EMISSIVE_GAIN: &str = "EO_LIGHT_EMISSIVE_GAIN";
pub const VAR_BOUNCE_GAIN: &str = "EO_LIGHT_BOUNCE_GAIN";
pub const VAR_FLOOR_BOUNCE_GAIN: &str = "EO_FLOOR_BOUNCE_GAIN";
pub const VAR_FLOOR_SPEC_GAIN: &str = "EO_FLOOR_SPEC_GAIN";
pub const VAR_FLOOR_ROUGH_SCALE: &str = "EO_FLOOR_ROUGH_SCALE";
pub const VAR_SURFACE_ROUGH_SCALE: &str = "EO_SURFACE_ROUGH_SCALE";
pub const VAR_SURFACE_SPEC_GAIN: &str = "EO_SURFACE_SPEC_GAIN";
pub const VAR_EXPOSURE_EV: &str = "EO_EXPOSURE_EV";

/// Global lighting, bounce, and material calibration parameters read from `EO_*` env vars.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LightEnv {
    /// Multiplier on all clustered local / practical lights (street lamps, cobra heads,
    /// vehicle headlamps/taillights, shop windows, neon signs, garage luminaires, far lamp map).
    pub local_gain: f32,
    /// Multiplier on direct sunlight (key diffuse, key specular, primary sun contribution).
    pub sun_gain: f32,
    /// Multiplier on sky & ambient hemisphere diffuse fill (including open-bay daylight fill).
    pub sky_gain: f32,
    /// Multiplier on emissive practical surfaces (lamp lenses, lit rooms, signs, lightboxes).
    pub emissive_gain: f32,
    /// Multiplier on global indirect bounce rate across all light sources (GTAO colour
    /// multi-bounce, ground-to-wall bounce, and analytical sky/deck bounce).
    pub bounce_gain: f32,
    /// Multiplier on upward bounce rate coming off floors, streets, sidewalks, and decks
    /// onto ceilings, soffits, undersides, vehicles, and lower walls (daylight & local lights).
    pub floor_bounce_gain: f32,
    /// Multiplier on specular reflection & sheen gain for horizontal floors, streets,
    /// sidewalks, plazas, and garage decks (`n.y > 0.65`) across all lights.
    pub floor_spec_gain: f32,
    /// Roughness scale for horizontal floors, streets, sidewalks, plazas, and garage decks
    /// (`n.y > 0.65`), tightening or softening reflections for all light sources.
    pub floor_rough_scale: f32,
    /// Global texture roughness multiplier across all opaque surfaces (composes with
    /// `floor_rough_scale` on horizontal floors).
    pub surface_rough_scale: f32,
    /// Global specular reflectance multiplier across all opaque surfaces (composes with
    /// `floor_spec_gain` on horizontal floors).
    pub surface_spec_gain: f32,
    /// Global camera exposure bias in EV stops (`-4.0 .. +4.0`), preserving `f(0) = 0`.
    pub exposure_ev: f32,
}

impl Default for LightEnv {
    fn default() -> Self {
        Self::NEUTRAL
    }
}

impl LightEnv {
    /// Neutral identity settings: every multiplier 1.0, exposure offset 0.0.
    pub const NEUTRAL: Self = Self {
        local_gain: 1.0,
        sun_gain: 1.0,
        sky_gain: 1.0,
        emissive_gain: 1.0,
        bounce_gain: 1.0,
        floor_bounce_gain: 1.0,
        floor_spec_gain: 1.0,
        floor_rough_scale: 1.0,
        surface_rough_scale: 1.0,
        surface_spec_gain: 1.0,
        exposure_ev: 0.0,
    };

    /// Parse all global lighting/surface settings from an env-lookup closure.
    pub fn from_lookup<F: Fn(&str) -> Option<String>>(get: F) -> Self {
        let num = |k: &str, def: f32, lo: f32, hi: f32| -> f32 {
            get(k)
                .and_then(|s| s.trim().parse::<f32>().ok())
                .filter(|v| v.is_finite())
                .map(|v| v.clamp(lo, hi))
                .unwrap_or(def)
        };
        Self {
            local_gain: num(VAR_LOCAL_GAIN, 1.0, 0.0, 8.0),
            sun_gain: num(VAR_SUN_GAIN, 1.0, 0.0, 4.0),
            sky_gain: num(VAR_SKY_GAIN, 1.0, 0.0, 4.0),
            emissive_gain: num(VAR_EMISSIVE_GAIN, 1.0, 0.0, 8.0),
            bounce_gain: num(VAR_BOUNCE_GAIN, 1.0, 0.0, 4.0),
            floor_bounce_gain: num(VAR_FLOOR_BOUNCE_GAIN, 1.0, 0.0, 4.0),
            floor_spec_gain: num(VAR_FLOOR_SPEC_GAIN, 1.0, 0.0, 4.0),
            floor_rough_scale: num(VAR_FLOOR_ROUGH_SCALE, 1.0, 0.15, 2.0),
            surface_rough_scale: num(VAR_SURFACE_ROUGH_SCALE, 1.0, 0.15, 2.0),
            surface_spec_gain: num(VAR_SURFACE_SPEC_GAIN, 1.0, 0.0, 4.0),
            exposure_ev: num(VAR_EXPOSURE_EV, 0.0, -4.0, 4.0),
        }
    }

    /// Read from the current process environment.
    pub fn from_env() -> Self {
        Self::from_lookup(|k| std::env::var(k).ok())
    }

    /// Whether any shader-side lighting, bounce, or surface multiplier is non-neutral.
    pub fn shader_active(&self) -> bool {
        (self.local_gain - 1.0).abs() > 1e-4
            || (self.sun_gain - 1.0).abs() > 1e-4
            || (self.sky_gain - 1.0).abs() > 1e-4
            || (self.emissive_gain - 1.0).abs() > 1e-4
            || (self.bounce_gain - 1.0).abs() > 1e-4
            || (self.floor_bounce_gain - 1.0).abs() > 1e-4
            || (self.floor_spec_gain - 1.0).abs() > 1e-4
            || (self.floor_rough_scale - 1.0).abs() > 1e-4
            || (self.surface_rough_scale - 1.0).abs() > 1e-4
            || (self.surface_spec_gain - 1.0).abs() > 1e-4
    }

    /// Whether any setting (shader or camera exposure) differs from neutral defaults.
    pub fn is_active(&self) -> bool {
        self.shader_active() || self.exposure_ev.abs() > 1e-4
    }

    /// Emit WGSL constants appended to `look_common_source()`.
    pub fn wgsl_consts(&self) -> String {
        let active = self.shader_active();
        format!(
            "\n// generated by light_env.rs (`EO_LIGHT_*`, `EO_FLOOR_*`, `EO_SURFACE_*`)\n\
             const EO_LIGHT_ENV_ACTIVE: bool = {active};\n\
             const EO_LIGHT_LOCAL_GAIN: f32 = {:.6};\n\
             const EO_LIGHT_SUN_GAIN: f32 = {:.6};\n\
             const EO_LIGHT_SKY_GAIN: f32 = {:.6};\n\
             const EO_LIGHT_EMISSIVE_GAIN: f32 = {:.6};\n\
             const EO_LIGHT_BOUNCE_GAIN: f32 = {:.6};\n\
             const EO_FLOOR_BOUNCE_GAIN: f32 = {:.6};\n\
             const EO_FLOOR_SPEC_GAIN: f32 = {:.6};\n\
             const EO_FLOOR_ROUGH_SCALE: f32 = {:.6};\n\
             const EO_SURFACE_ROUGH_SCALE: f32 = {:.6};\n\
             const EO_SURFACE_SPEC_GAIN: f32 = {:.6};\n",
            self.local_gain,
            self.sun_gain,
            self.sky_gain,
            self.emissive_gain,
            self.bounce_gain,
            self.floor_bounce_gain,
            self.floor_spec_gain,
            self.floor_rough_scale,
            self.surface_rough_scale,
            self.surface_spec_gain,
        )
    }

    /// Human-readable summary of non-default settings for startup logs.
    pub fn summary(&self) -> String {
        let mut parts = Vec::new();
        let mut push_mul = |name: &str, v: f32| {
            if (v - 1.0).abs() > 1e-4 {
                parts.push(format!("{name}={v:.3}"));
            }
        };
        push_mul("local", self.local_gain);
        push_mul("sun", self.sun_gain);
        push_mul("sky", self.sky_gain);
        push_mul("emissive", self.emissive_gain);
        push_mul("bounce", self.bounce_gain);
        push_mul("floor_bounce", self.floor_bounce_gain);
        push_mul("floor_spec", self.floor_spec_gain);
        push_mul("floor_rough", self.floor_rough_scale);
        push_mul("surface_rough", self.surface_rough_scale);
        push_mul("surface_spec", self.surface_spec_gain);
        if self.exposure_ev.abs() > 1e-4 {
            parts.push(format!("exposure_ev={:+.2}", self.exposure_ev));
        }
        parts.join(", ")
    }
}

static PROCESS_ENV: OnceLock<LightEnv> = OnceLock::new();
static LOGGED: AtomicBool = AtomicBool::new(false);

thread_local! {
    static TEST_OVERRIDE: Cell<Option<LightEnv>> = const { Cell::new(None) };
}

/// Active global `LightEnv` (cached once from process environment; thread-local override in tests).
pub fn current() -> LightEnv {
    if let Some(ov) = TEST_OVERRIDE.with(Cell::get) {
        return ov;
    }
    *PROCESS_ENV.get_or_init(LightEnv::from_env)
}

/// Convenience helper for `look_common_source()`.
pub fn wgsl_consts() -> String {
    current().wgsl_consts()
}

/// Log active non-default `EO_*` lighting environment overrides once at startup.
pub fn log_if_active() {
    let e = current();
    if e.is_active() && !LOGGED.swap(true, Ordering::Relaxed) {
        eprintln!("light-env: {}", e.summary());
    }
}

/// Run a closure with a thread-local `LightEnv` override (for deterministic unit tests).
#[cfg(test)]
pub fn with_light_env<R>(env: LightEnv, f: impl FnOnce() -> R) -> R {
    let prev = TEST_OVERRIDE.with(|c| c.replace(Some(env)));
    let out = f();
    TEST_OVERRIDE.with(|c| c.set(prev));
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    #[test]
    fn neutral_default_compiles_out_cleanly() {
        let e = LightEnv::from_lookup(|_| None);
        assert_eq!(e, LightEnv::NEUTRAL);
        assert!(!e.shader_active());
        assert!(!e.is_active());
        let w = e.wgsl_consts();
        assert!(w.contains("const EO_LIGHT_ENV_ACTIVE: bool = false;"));
        assert!(w.contains("const EO_LIGHT_LOCAL_GAIN: f32 = 1.000000;"));
        assert!(w.contains("const EO_FLOOR_BOUNCE_GAIN: f32 = 1.000000;"));
    }

    #[test]
    fn parses_clamps_and_rejects_non_finite_values() {
        let map: HashMap<&str, &str> = [
            (VAR_LOCAL_GAIN, "1.85"),
            (VAR_SUN_GAIN, "99.0"),
            (VAR_SKY_GAIN, "-2.0"),
            (VAR_EMISSIVE_GAIN, "2.5"),
            (VAR_BOUNCE_GAIN, "1.35"),
            (VAR_FLOOR_BOUNCE_GAIN, "0.65"),
            (VAR_FLOOR_SPEC_GAIN, "2.1"),
            (VAR_FLOOR_ROUGH_SCALE, "0.01"),
            (VAR_SURFACE_ROUGH_SCALE, "NaN"),
            (VAR_SURFACE_SPEC_GAIN, "inf"),
            (VAR_EXPOSURE_EV, "-0.75"),
        ]
        .into_iter()
        .collect();
        let e = LightEnv::from_lookup(|k| map.get(k).map(|s| (*s).to_string()));
        assert!(e.shader_active());
        assert!(e.is_active());
        assert!((e.local_gain - 1.85).abs() < 1e-5);
        assert!((e.sun_gain - 4.0).abs() < 1e-5);
        assert!((e.sky_gain - 0.0).abs() < 1e-5);
        assert!((e.emissive_gain - 2.5).abs() < 1e-5);
        assert!((e.bounce_gain - 1.35).abs() < 1e-5);
        assert!((e.floor_bounce_gain - 0.65).abs() < 1e-5);
        assert!((e.floor_spec_gain - 2.1).abs() < 1e-5);
        assert!((e.floor_rough_scale - 0.15).abs() < 1e-5);
        assert!((e.surface_rough_scale - 1.0).abs() < 1e-5);
        assert!((e.surface_spec_gain - 1.0).abs() < 1e-5);
        assert!((e.exposure_ev - (-0.75)).abs() < 1e-5);
        let w = e.wgsl_consts();
        assert!(w.contains("const EO_LIGHT_ENV_ACTIVE: bool = true;"));
        assert!(e.summary().contains("local=1.850"));
        assert!(e.summary().contains("exposure_ev=-0.75"));
    }

    #[test]
    fn exposure_only_keeps_shader_active_false() {
        let e = LightEnv::from_lookup(|k| (k == VAR_EXPOSURE_EV).then(|| "0.5".to_string()));
        assert!(!e.shader_active());
        assert!(e.is_active());
    }

    #[test]
    fn wgsl_validates_with_light_env_active_and_inactive() {
        let validate = |label: &str, src: &str| {
            let m = wgpu::naga::front::wgsl::parse_str(src).unwrap_or_else(|e| panic!("{label}: {}", e.emit_to_string(src)));
            let mut v = wgpu::naga::valid::Validator::new(
                wgpu::naga::valid::ValidationFlags::all(),
                wgpu::naga::valid::Capabilities::all(),
            );
            v.validate(&m).unwrap_or_else(|e| panic!("{label}: {e:#}"));
        };
        let active = LightEnv {
            local_gain: 1.4,
            sun_gain: 1.15,
            sky_gain: 0.9,
            emissive_gain: 1.25,
            bounce_gain: 1.2,
            floor_bounce_gain: 0.75,
            floor_spec_gain: 1.6,
            floor_rough_scale: 0.55,
            surface_rough_scale: 0.9,
            surface_spec_gain: 1.1,
            exposure_ev: -0.4,
        };
        let f = crate::look::ShaderFeatures {
            garage_lights: true,
            ..crate::look::ShaderFeatures::ALL
        };
        for (tag, env) in [("neutral", LightEnv::NEUTRAL), ("active", active)] {
            with_light_env(env, || {
                crate::look::with_shader_features(f, || {
                    validate(&format!("city ({tag})"), &crate::look::city_shader_source());
                    validate(&format!("far ({tag})"), &crate::look::city_shader_source_far());
                    validate(
                        &format!("lean ({tag})"),
                        &crate::look::city_shader_source_variant_probes(
                            crate::ambient::ShaderLevels::Full,
                            crate::look::ShadowLevels::Full,
                            false,
                        ),
                    );
                });
            });
        }
    }
}
