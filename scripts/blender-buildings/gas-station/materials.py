"""The station's material palette.

Every exterior architectural surface is a kit material name, so
`eo_render::cc0::kit_class()` routes it through the shared 4K CC0 scan pipeline
(`native/assets/cc0-manifest.json`, `native/eo-assets/data/kit-material-specs.json`,
and the opt-in gas-station 4K finishes registered in `eo_app::gas_station::extend_kit`).

Rules enforced by the renderer (`eo_render::authored`, `gas_station.rs`):

* A kit material's colour is baked into its kit maps and `@rrggbb` is a linear
  multiply on top, so a tint can only darken. `tint_for()` computes the multiply
  that lands on a target colour and reports any channel it had to clamp.
* Kit-named materials never emit (`eo_render::authored`: the kit path zeroes
  emissive). Every light emitter and LED screen is therefore a `gas-*` factor
  material or a backlit `gas-uv-*` UV0 texture material.
* `gas-uv-*` materials carry authored UV0 coordinates (preserved by
  `gas_common.uv_box()`) mapped to external deterministic 512x512 RGBA8 PNGs
  declared in `gas-station.provenance.json`'s `"textures"` list.
* Glass is `glass-station-*` (non-kit, low dark diffuse base, blended) so the
  modelled interior shows through with Fresnel sky/canopy reflection instead of
  a synthetic room box or milky haze.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any, Sequence

import market_common as mc

# The station's own colours, read from its exact-location photograph
# (`01_Shell_gas_station_in_San_Francisco.jpg`). The brand marks themselves
# (the operator's emblem and the store's name) are not reproduced:
# the model carries an invented, neutral mark in their place.
BRAND_YELLOW = "#d89c1e"
BRAND_RED = "#ba2226"
SHOP_OCHRE = "#cf7f2a"
SHOP_DADO = "#4b3d35"
SHOP_MID = "#c2c0b9"
SAFETY_YELLOW = "#9a7620"


def _lin(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def _srgb(c: float) -> float:
    c = max(0.0, min(1.0, c))
    return 12.92 * c if c <= 0.0031308 else 1.055 * c ** (1.0 / 2.4) - 0.055


def hex_to_linear(h: str) -> tuple[float, float, float]:
    h = h.lstrip("#")
    return tuple(_lin(int(h[i : i + 2], 16) / 255.0) for i in (0, 2, 4))  # type: ignore[return-value]


def linear_to_hex(rgb) -> str:
    return "".join(f"{int(round(_srgb(c) * 255.0)):02x}" for c in rgb)


def tint_for(base_hex: str, target_hex: str) -> tuple[str, list[str]]:
    """The `@rrggbb` multiply that turns a kit finish's own colour into `target_hex`.

    Returns the tint and the channels that had to be clamped (the target is
    brighter than the finish there, so the result stays darker than asked).
    """
    base = hex_to_linear(base_hex)
    want = hex_to_linear(target_hex)
    mul = []
    clamped = []
    for i, (b, w) in enumerate(zip(base, want)):
        m = w / max(b, 1e-6)
        if m > 1.0:
            clamped.append("rgb"[i])
            m = 1.0
        mul.append(m)
    return linear_to_hex(mul), clamped


def kit(name: str, base_hex: str, target_hex: str | None = None, roughness: float | None = None) -> Any:
    """A kit material, optionally tinted to `target_hex`."""
    if target_hex is None:
        return mc.make_material(name, hex_to_linear(base_hex), roughness=roughness if roughness is not None else 0.7)
    tint, _ = tint_for(base_hex, target_hex)
    return mc.make_material(f"{name}@{tint}", hex_to_linear(target_hex), roughness=roughness if roughness is not None else 0.7)


def kit_exact(name: str, tint_hex: str, roughness: float = 0.25) -> Any:
    """A kit material with an explicit `@rrggbb` suffix (used for wet car-wash finishes)."""
    t = tint_hex.lstrip("#").lower()
    return mc.make_material(f"{name}@{t}", hex_to_linear(t), roughness=roughness)


def factor(name: str, rgb, roughness: float = 0.5, metallic: float = 0.0, double_sided: bool = False) -> Any:
    return mc.make_material(name, rgb, roughness=roughness, metallic=metallic, double_sided=double_sided)


def emitter(name: str, base, emit, strength: float, roughness: float = 0.25) -> Any:
    return mc.make_emissive_material(name, base, emit, strength=strength, roughness=roughness)


def glass(name: str, rgb: Sequence[float], alpha: float, roughness: float = 0.025, double_sided: bool = False) -> Any:
    """Low-diffuse architectural glazing (`glass-station-*`) exported with `alphaMode: BLEND`."""
    return mc.make_material(name, rgb, roughness=roughness, metallic=0.0, alpha=alpha, double_sided=double_sided)


def uv_mat(
    name: str,
    roughness: float = 0.42,
    metallic: float = 0.0,
    alpha: float = 1.0,
    backlit: bool = False,
    emissive_strength: float = 1.25,
    alpha_cutoff: float | None = None,
    double_sided: bool = False,
    preview_albedo_path: Path | str | None = None,
) -> Any:
    """Create or fetch a `gas-uv-*` UV0-mapped PBR material (`F_UV0_MAPS`)."""
    if not name.startswith("gas-uv-"):
        raise ValueError(f"UV0 material name must start with 'gas-uv-', got '{name}'")
    mat = mc.make_uv_material(
        name=name,
        base_color=(1.0, 1.0, 1.0),
        roughness=roughness,
        metallic=metallic,
        alpha=alpha,
        emissive=(1.0, 1.0, 1.0) if backlit else None,
        emissive_strength=emissive_strength if backlit else 0.0,
        double_sided=double_sided,
        preview_albedo_path=preview_albedo_path,
    )
    if alpha_cutoff is not None:
        try:
            mat.blend_method = "CLIP"
            mat.alpha_threshold = float(alpha_cutoff)
        except (AttributeError, TypeError):
            pass
    return mat


def palette() -> dict[str, Any]:
    """Every material the station uses, keyed by role."""
    p: dict[str, Any] = {}

    # --- 4K CC0 painted sheet metal & canopy/architectural cladding -----------
    # Never route sheet-metal panels through `painted-white` (white_stucco)!
    p["white"] = kit("enamel-metal", "#eceae4", "#e4e2dc", roughness=0.34)             # fascia, soffit, cabinets
    p["soffit_white"] = kit("enamel-metal", "#eceae4", "#e6e5e0", roughness=0.38)      # bright crisp white canopy soffit matching real 19th & Lincoln photo
    p["fascia_white"] = kit("enamel-metal", "#eceae4", "#e6e4de", roughness=0.32)      # enameled off-white canopy fascia
    p["brand"] = kit("enamel-metal", "#eceae4", BRAND_YELLOW, roughness=0.32)          # fascia weathered gold-yellow band
    p["accent"] = kit("enamel-metal", "#eceae4", BRAND_RED, roughness=0.32)            # fascia red band, sign accents
    p["column_cladding"] = kit("enamel-metal", "#eceae4", "#aeb3b8", roughness=0.34)   # pale silver-grey steel column wrap matching exact SF photo
    p["column_base_weathered"] = kit("painted-steel-mid", "#6e7478", "#656a6f", roughness=0.56)
    p["enamel_grey"] = kit("enamel-metal", "#eceae4", "#868c92", roughness=0.36)
    p["enamel_silver"] = kit("enamel-metal", "#eceae4", "#c8ccd0", roughness=0.38)     # matte satin silver painted aluminum (pylon sides)
    p["cw_frp_damp"] = kit("enamel-metal", "#eceae4", "#dde1e5", roughness=0.28)       # luminous damp enclosed car-wash tunnel FRP ceiling & upper walls
    p["enamel_blue"] = kit("enamel-metal", "#eceae4", "#1b589c", roughness=0.26)
    p["enamel_cream"] = kit("enamel-metal", "#eceae4", "#e8e3d6", roughness=0.40)
    p["enamel_black"] = kit("enamel-metal", "#eceae4", "#1d2125", roughness=0.34)

    # --- 4K CC0 exterior architectural walls, masonry, concrete & asphalt -----
    # Smooth architectural cast-concrete/plaster (`painted-concrete` -> concrete_wall_008)
    # gives crisp mineral variation without popcorn-stucco specular glitter at night.
    p["ochre"] = kit("painted-concrete", "#d3d0c7", SHOP_OCHRE, roughness=0.86)        # shop/carwash upper band
    p["shop_dado"] = kit("painted-concrete", "#d3d0c7", SHOP_DADO, roughness=0.88)     # shop/carwash dark lower dado
    p["shop_mid"] = kit("painted-concrete", "#d3d0c7", SHOP_MID, roughness=0.86)       # shop/carwash warm-grey middle wall
    p["steel_dark"] = kit("painted-steel", "#2b3236")                                  # structural steel frames, poles
    p["steel_mid"] = kit("painted-steel-mid", "#6e7478")                               # structural steel columns/legs
    p["steel_light"] = kit("painted-steel-light", "#9aa0a3")                           # galvanised conduits, vents
    p["alu"] = kit("anodized-aluminium", "#3a3d40")                                    # storefront mullions, coping caps
    p["block"] = kit("painted-block", "#e3e0d8")                                       # architectural CMU / accents
    p["precast"] = kit("concrete-precast", "#b8b5ad")                                  # island kerbs, footings, planters
    p["precast_weathered"] = kit("concrete-precast", "#b8b5ad", "#918d85", roughness=0.86)
    p["deck"] = kit("deck-concrete", "#9a968f")                                        # poured concrete fueling & UST pads
    p["deck_worn"] = kit("deck-concrete", "#9a968f", "#7e7b74")                        # subtly worn concrete fueling lanes
    p["deck_walk"] = kit("deck-concrete", "#9a968f", "#97948d")                        # scored concrete storefront promenade
    p["asphalt"] = kit("forecourt-asphalt", "#4c5056", roughness=0.86)                 # 4K CC0 weathered blacktop apron
    p["roof"] = kit("membrane-roof", "#cfccc5")                                        # canopy and shop roofs
    p["green_roof"] = kit("painted-white", "#e6e3dc", "#5a7a42")                       # sedum green roof base mat

    # --- 4K CC0 wet car-wash & machinery finishes (real-world wet tunnel calibrated) ---
    p["deck_wash"] = kit_exact("wet-concrete", "#1c2126", roughness=0.06)              # flooded dark wet concrete wash deck (Jensen water-film darkening)
    p["wet_concrete_dark"] = kit_exact("wet-concrete", "#12161b", roughness=0.04)      # flooded wet tire track / drain concrete slab
    p["wet_wash_tile"] = kit_exact("wet-wash-tile", "#3c525c", roughness=0.14)         # glossy damp slate ceramic tile dado
    p["wet_wash_tile_dark"] = kit_exact("wet-wash-tile", "#1d2d36", roughness=0.12)    # lower splash-darkened ceramic tile
    p["wash_tile"] = p["wet_wash_tile"]                                                # alias for compatibility
    p["wash_blue"] = kit("enamel-metal", "#eceae4", "#1b4f8c", roughness=0.36)
    # Outdoor industrial safety-yellow gantry, bollards & conveyor rails routed through 4K painted-steel
    # (`blue_metal_plate`) so real weathered paint grain & subtle grime replace flat CAD plastic!
    p["safety_yellow"] = kit("painted-steel-light", "#9aa0a3", SAFETY_YELLOW, roughness=0.56)
    p["brushed_stainless"] = kit("brushed-stainless", "#c6cbcf", roughness=0.26)       # 4K Metal049A
    p["diamond_plate"] = kit("diamond-plate", "#8a9096", roughness=0.38)               # 4K DiamondPlate008C
    p["enamel_white"] = kit("enamel-metal", "#eceae4", "#e4e1da", roughness=0.28)      # 4K Metal029
    p["enamel_yellow"] = kit("enamel-metal", "#eceae4", BRAND_YELLOW, roughness=0.34)
    p["enamel_red"] = kit("enamel-metal", "#eceae4", BRAND_RED, roughness=0.30)
    p["enamel_green"] = kit("enamel-metal", "#eceae4", "#1b6e38", roughness=0.32)
    p["enamel_orange"] = kit("enamel-metal", "#eceae4", "#c85b1b", roughness=0.36)
    p["enamel_charcoal"] = kit("enamel-metal", "#eceae4", "#272c31", roughness=0.38)
    p["molded_rubber"] = kit("molded-rubber", "#232528", roughness=0.84)               # 4K Rubber004
    # Real-world deeply soaked commercial navy-cobalt microfiber wash cloth matching `01_Auto_wash_interior.jpg`
    # (smooth vertical soak gradient & wet bristle sheen runs in `cc0.wgsl` `CC0_L_FABRIC030`).
    p["cloth_blue"] = kit("wash-cloth", "#d4d8dc", "#0f3064", roughness=0.42)          # 4K Fabric030 deep soaked royal cobalt
    p["cloth_yellow"] = kit("wash-cloth", "#d4d8dc", "#0c2856", roughness=0.44)        # 4K Fabric030 layered wet sapphire felt
    p["cloth_blue_wet"] = kit("wash-cloth", "#d4d8dc", "#0a2046", roughness=0.24)      # plush soaked navy inner core & splash zone
    p["cloth_yellow_wet"] = kit("wash-cloth", "#d4d8dc", "#081b3c", roughness=0.26)    # plush deep soaked sapphire core
    p["corrugated"] = kit("corrugated-metal", "#9aa0a4")
    p["red"] = kit("signal-red", "#a32820")
    p["sign_dark"] = kit("signage", "#1f2a33")
    p["cast_iron"] = kit("painted-steel", "#2b3236", "#2c2f33", roughness=0.62)        # weathered cast-iron UST rings
    p["mulch_bark"] = kit("forecourt-asphalt", "#4c5056", "#2a1e15", roughness=0.95)   # dark bark mulch soil bed
    p["counter_wood"] = kit("wood-siding", "#a9a292", "#755237", roughness=0.58)       # warm slatted wood checkout front

    # --- glass: non-kit, dark low-diffuse + Fresnel (per #8 & #10) ------------
    p["glass"] = glass("glass-station-clear", (0.04, 0.07, 0.09), alpha=0.16, roughness=0.025)
    p["glass_register"] = glass("glass-station-register", (0.03, 0.05, 0.06), alpha=0.08, roughness=0.02)
    p["glass_cooler"] = glass("glass-station-cooler", (0.035, 0.06, 0.075), alpha=0.13, roughness=0.02)
    p["glass_acrylic"] = glass("glass-station-acrylic", (0.05, 0.07, 0.08), alpha=0.12, roughness=0.03)
    p["glass_frosted"] = glass("glass-station-frosted", (0.28, 0.31, 0.33), alpha=0.68, roughness=0.45)
    p["glass_dark"] = glass("glass-station-dark", (0.03, 0.05, 0.07), alpha=0.22, roughness=0.03)

    # --- light emitters and screens (calibrated per #8 & #10: no night blowout)
    p["led_downlight"] = emitter("gas-led-downlight", (1.0, 0.98, 0.95), (0.98, 0.96, 0.92), 6.2, roughness=0.18)
    p["led_troffer"] = emitter("gas-led-troffer", (1.0, 0.96, 0.89), (1.0, 0.90, 0.76), 5.2, roughness=0.20)
    p["led_cooler"] = emitter("gas-led-cooler", (0.86, 0.95, 1.0), (0.74, 0.90, 1.0), 4.6, roughness=0.18)
    p["led_wash"] = emitter("gas-led-wash", (0.28, 0.78, 1.00), (0.20, 0.72, 1.00), 2.40, roughness=0.22)
    p["led_arch_foam"] = emitter("gas-led-arch-foam", (0.96, 0.28, 0.72), (0.96, 0.20, 0.68), 2.50, roughness=0.22)
    p["led_arch_rinse"] = emitter("gas-led-arch-rinse", (0.24, 0.92, 0.62), (0.18, 0.90, 0.56), 2.40, roughness=0.22)
    p["led_open"] = emitter("gas-led-open", (0.18, 0.80, 0.36), (0.18, 0.88, 0.36), 2.1, roughness=0.24)
    p["led_cyan"] = emitter("gas-led-cyan", (0.08, 0.42, 0.50), (0.14, 0.88, 1.0), 2.8, roughness=0.20)
    p["led_neon_open"] = emitter("gas-led-neon-open", (0.90, 0.14, 0.12), (1.0, 0.16, 0.10), 3.2, roughness=0.18)
    p["led_neon_blue"] = emitter("gas-led-neon-blue", (0.12, 0.42, 0.92), (0.16, 0.52, 1.0), 3.0, roughness=0.18)
    p["led_pylon_backlit"] = emitter("gas-led-pylon-backlit", (0.95, 0.94, 0.90), (0.94, 0.91, 0.84), 1.55, roughness=0.22)
    p["led_pylon_red"] = emitter("gas-led-pylon-red", (0.76, 0.08, 0.09), (0.94, 0.14, 0.12), 1.75, roughness=0.22)
    p["led_pylon_yellow"] = emitter("gas-led-pylon-yellow", (0.92, 0.68, 0.12), (1.0, 0.74, 0.16), 1.65, roughness=0.22)
    p["led_carwash_strip"] = emitter("gas-led-carwash-strip", (0.14, 0.66, 0.88), (0.20, 0.84, 1.0), 2.8, roughness=0.22)
    p["sign_letters"] = emitter("gas-sign-letters", (0.98, 0.96, 0.90), (0.96, 0.88, 0.74), 1.95, roughness=0.28)
    # Coastal UV-aged backlit acrylic channel-letter faces (warm cream acrylic + visibly dimmed aging amber module)
    p["sign_letters_aged"] = emitter("gas-sign-letters-aged", (0.95, 0.89, 0.73), (0.95, 0.84, 0.60), 1.85, roughness=0.26)
    p["sign_letters_dim"] = emitter("gas-sign-letters-dim", (0.76, 0.64, 0.42), (0.82, 0.56, 0.26), 0.52, roughness=0.38)
    # High-spectral-purity AlInGaP red (635 nm) & InGaN emerald green (525 nm) 7-segment LEDs
    # calibrated so digits glow unmistakably crimson & emerald under overcast daylight, sun, and night
    # (matching `01_Shell_gas_station_in_San_Francisco.jpg` instead of clipping secondary channels to white).
    p["led_price"] = emitter("gas-led-price", (0.42, 0.015, 0.012), (1.0, 0.014, 0.010), 1.65, roughness=0.26)
    p["led_price_green"] = emitter("gas-led-price-green", (0.015, 0.36, 0.04), (0.015, 0.96, 0.065), 1.55, roughness=0.26)
    p["led_price_dim"] = factor("gas-led-price-off", (0.04, 0.02, 0.02), roughness=0.38)
    p["screen"] = emitter("gas-screen", (0.10, 0.22, 0.34), (0.28, 0.62, 0.96), 1.2, roughness=0.18)
    p["screen_pay"] = emitter("gas-screen-pay", (0.08, 0.12, 0.10), (0.30, 0.88, 0.50), 1.1, roughness=0.18)
    p["lcd_backlight"] = emitter("gas-lcd-backlight", (0.76, 0.82, 0.78), (0.64, 0.74, 0.68), 1.15, roughness=0.16)
    p["lcd_label_bg"] = factor("gas-lcd-label-bg", (0.72, 0.78, 0.80), roughness=0.35)
    p["lcd_seg_on"] = factor("gas-lcd-seg-on", (0.015, 0.018, 0.022), roughness=0.32)
    p["lcd_seg_off"] = factor("gas-lcd-seg-off", (0.60, 0.66, 0.63), roughness=0.28)
    p["led_green"] = emitter("gas-led-status", (0.05, 0.20, 0.08), (0.20, 0.95, 0.38), 2.4, roughness=0.25)
    p["led_amber"] = emitter("gas-led-amber", (0.28, 0.16, 0.02), (1.0, 0.66, 0.12), 2.8, roughness=0.25)

    # --- UV0 graphic, decal, display & interior materials (`gas-uv-*`) --------
    # Forecourt / shop / pylon sheets (`tex_station.py`)
    p["uv_shop_posters"] = uv_mat("gas-uv-shop-posters", roughness=0.26, backlit=False)
    p["uv_shop_posters_lit"] = uv_mat("gas-uv-shop-posters-lit", roughness=0.20, backlit=True, emissive_strength=0.82)
    p["uv_shop_retail"] = uv_mat("gas-uv-shop-retail", roughness=0.40, backlit=False)
    p["uv_ev_air"] = uv_mat("gas-uv-ev-air", roughness=0.28, backlit=False)
    p["uv_forecourt_wear"] = uv_mat("gas-uv-forecourt-wear", roughness=0.68, alpha=0.99, backlit=False)
    p["uv_station_aging"] = uv_mat("gas-uv-station-aging", roughness=0.55, alpha=0.99, backlit=False)
    p["uv_props_litter"] = uv_mat("gas-uv-props-litter", roughness=0.38, backlit=False, double_sided=True)
    p["uv_props_service"] = uv_mat("gas-uv-props-service", roughness=0.52, backlit=False, double_sided=True)
    p["uv_pylon"] = uv_mat("gas-uv-pylon", roughness=0.26, backlit=True, emissive_strength=0.46)
    # Dispenser hero sheets (`tex_dispenser.py`, per #10)
    p["uv_pump_lcd"] = uv_mat("gas-uv-pump-lcd", roughness=0.14, backlit=True, emissive_strength=1.05)
    p["uv_pump_crind"] = uv_mat("gas-uv-pump-crind", roughness=0.14, backlit=True, emissive_strength=1.05)
    p["uv_pump_decals"] = uv_mat("gas-uv-pump-decals", roughness=0.35, backlit=False)
    p["uv_pump_valance"] = uv_mat("gas-uv-pump-valance", roughness=0.22, backlit=False)
    # Car-wash hero sheets (`tex_carwash.py` — native 4K BC7/BC5 weathered signage & wet floor!)
    p["uv_wash_menu"] = uv_mat("gas-uv-wash-menu", roughness=0.26, backlit=True, emissive_strength=0.40)
    p["uv_wash_kiosk"] = uv_mat("gas-uv-wash-kiosk", roughness=0.20, backlit=True, emissive_strength=0.56)
    p["uv_wash_signs"] = uv_mat("gas-uv-wash-signs", roughness=0.36, backlit=False)
    p["uv_wash_floor"] = uv_mat("gas-uv-wash-floor", roughness=0.14, alpha=0.99, backlit=False)
    p["uv_wash_fascia"] = uv_mat("gas-uv-wash-fascia", roughness=0.32, backlit=False)

    # --- plain factor materials & interior retail finishes --------------------
    p["rubber"] = kit("molded-rubber", "#232528", roughness=0.84)
    p["stainless"] = kit("brushed-stainless", "#c6cbcf", roughness=0.26)
    p["chrome"] = factor("gas-chrome", (0.80, 0.81, 0.83), roughness=0.10, metallic=1.0)
    p["brass"] = factor("gas-brass", (0.76, 0.58, 0.24), roughness=0.22, metallic=0.95)
    p["hose_green"] = factor("gas-hose-green", hex_to_linear("#1a6d36"), roughness=0.72)
    p["hose_yellow"] = factor("gas-hose-yellow", hex_to_linear("#e6b618"), roughness=0.48)
    p["plastic_dark"] = kit("painted-steel", "#2b3236")
    p["plastic_grey"] = kit("painted-steel-mid", "#6e7478")
    p["solar_cell"] = kit("solar-panel", "#0d1830")
    # Clean modern convenience-store interior finishes (warm light terrazzo floor,
    # acoustic drop ceiling, satin shelving & bright cooler cavity).
    p["floor_tile"] = kit("cast-stone", "#c9bfae", "#c0b9ac", roughness=0.34)
    p["ceiling"] = factor("gas-ceiling-acoustic", (0.78, 0.76, 0.72), roughness=0.88)
    p["ceiling_grid"] = factor("gas-ceiling-grid", (0.58, 0.59, 0.60), roughness=0.44, metallic=0.35)
    p["int_wall_cream"] = factor("gas-int-wall-cream", (0.74, 0.69, 0.60), roughness=0.82)
    p["int_wall_accent"] = factor("gas-int-wall-accent", hex_to_linear("#b87532"), roughness=0.78)
    p["shelf"] = factor("gas-shelf-ivory", (0.70, 0.69, 0.66), roughness=0.42, metallic=0.12)
    p["shelf_dark"] = factor("gas-shelf-charcoal", (0.14, 0.15, 0.17), roughness=0.45, metallic=0.25)
    p["counter"] = factor("gas-counter-slate", (0.20, 0.22, 0.24), roughness=0.38, metallic=0.10)
    p["counter_top"] = factor("gas-counter-quartz", (0.68, 0.66, 0.62), roughness=0.24)
    p["cooler_white"] = factor("gas-cooler-interior", (0.86, 0.89, 0.91), roughness=0.34)
    p["text_dark"] = factor("gas-text-dark", (0.04, 0.045, 0.05), roughness=0.55)
    p["text_white"] = factor("gas-text-white", (0.92, 0.92, 0.90), roughness=0.5)
    p["text_amber"] = factor("gas-text-amber", hex_to_linear(BRAND_YELLOW), roughness=0.5)
    p["caulk_dark"] = factor("gas-caulk-dark", (0.045, 0.048, 0.052), roughness=0.92)
    p["grate"] = factor("gas-drain-grate", (0.10, 0.105, 0.11), roughness=0.60, metallic=0.80)
    p["paint_white_line"] = factor("gas-paint-white", (0.86, 0.86, 0.83), roughness=0.70)
    p["paint_blue"] = factor("gas-paint-blue", hex_to_linear("#1f5fa8"), roughness=0.65)
    p["paint_yellow"] = factor("gas-paint-yellow", hex_to_linear(SAFETY_YELLOW), roughness=0.62)
    p["paint_green_ev"] = factor("gas-paint-ev-green", hex_to_linear("#1e8a48"), roughness=0.66)

    # --- lived-in aging, trash, windblown leaves & service-clutter finishes ---
    p["litter_paper"] = factor("gas-litter-paper", hex_to_linear("#ddd8cb"), roughness=0.92, double_sided=True)
    p["litter_kraft"] = factor("gas-litter-kraft", hex_to_linear("#8b6a47"), roughness=0.90, double_sided=True)
    p["litter_trash_bag"] = factor("gas-litter-trash-bag", hex_to_linear("#16191c"), roughness=0.34, double_sided=True)
    p["litter_leaf_amber"] = factor("gas-litter-leaf-amber", hex_to_linear("#8f5c26"), roughness=0.76, double_sided=True)
    p["litter_leaf_brown"] = factor("gas-litter-leaf-brown", hex_to_linear("#523720"), roughness=0.80, double_sided=True)
    p["litter_leaf_ochre"] = factor("gas-litter-leaf-ochre", hex_to_linear("#a67b33"), roughness=0.74, double_sided=True)
    p["litter_cone_orange"] = factor("gas-litter-cone-orange", hex_to_linear("#d94e16"), roughness=0.40)
    p["litter_filter_tan"] = factor("gas-litter-filter-tan", hex_to_linear("#b88652"), roughness=0.88)
    p["scuff_rubber"] = factor("gas-scuff-rubber", hex_to_linear("#191b1d"), roughness=0.72)
    p["rust_dark"] = factor("gas-rust-dark", hex_to_linear("#4a2818"), roughness=0.86)
    p["crate_blue"] = factor("gas-crate-blue", hex_to_linear("#1c4a82"), roughness=0.50)
    p["washer_cyan"] = factor("gas-washer-cyan", hex_to_linear("#2ea4cc"), roughness=0.26)
    p["asphalt_patch"] = factor("gas-asphalt-patch", hex_to_linear("#26292f"), roughness=0.68)

    # --- sunlit California coastal shrub foliage & woody branches (double-sided)
    p["wood_branch"] = factor("gas-wood-branch", hex_to_linear("#4a3423"), roughness=0.92)
    p["hedge_core"] = factor("gas-hedge-core", hex_to_linear("#193014"), roughness=0.92)
    p["hedge_deep"] = factor("gas-hedge-deep", hex_to_linear("#23441b"), roughness=0.84, double_sided=True)
    p["hedge_dark"] = factor("gas-hedge-dark", hex_to_linear("#315b23"), roughness=0.78, double_sided=True)
    p["hedge"] = factor("gas-hedge", hex_to_linear("#43712b"), roughness=0.72, double_sided=True)
    p["hedge_olive"] = factor("gas-hedge-olive", hex_to_linear("#558030"), roughness=0.68, double_sided=True)
    p["hedge_sage"] = factor("gas-hedge-sage", hex_to_linear("#5f893f"), roughness=0.70, double_sided=True)
    p["hedge_light"] = factor("gas-hedge-light", hex_to_linear("#709b38"), roughness=0.64, double_sided=True)
    p["hedge_sun"] = factor("gas-hedge-sun", hex_to_linear("#88b244"), roughness=0.60, double_sided=True)

    # --- packaged goods & beverages behind the glass --------------------------
    for key, name, hx, rough in (
        ("pkg_red", "gas-pkg-red", "c82b24", 0.34),
        ("pkg_gold", "gas-pkg-gold", "e6b428", 0.32),
        ("pkg_blue", "gas-pkg-blue", "2362b8", 0.34),
        ("pkg_green", "gas-pkg-green", "288242", 0.34),
        ("pkg_white", "gas-pkg-white", "f1efe8", 0.38),
        ("pkg_orange", "gas-pkg-orange", "e86a1e", 0.34),
        ("pkg_teal", "gas-pkg-teal", "1e888e", 0.34),
        ("pkg_brown", "gas-pkg-brown", "5a3822", 0.42),
        ("pkg_purple", "gas-pkg-purple", "6a3094", 0.34),
        ("pkg_pink", "gas-pkg-pink", "d84c78", 0.32),
        ("pkg_lime", "gas-pkg-lime", "72b426", 0.30),
        ("pkg_black", "gas-pkg-black", "181b1e", 0.30),
        ("pkg_silver", "gas-pkg-silver", "b6bcc2", 0.24),
        ("pkg_amber", "gas-pkg-amber", "b6681c", 0.28),
    ):
        p[key] = factor(name, hex_to_linear(hx), roughness=rough, metallic=0.35 if key == "pkg_silver" else 0.0)

    return p


def palette_report() -> list[dict[str, Any]]:
    """Name, kind and tint of every material, for the provenance file."""
    out = []
    for role, mat in palette().items():
        name = mat.name
        base = name.split("@")[0]
        out.append(
            {
                "role": role,
                "material": name,
                "kit": base in _KIT_NAMES,
                "uv0": name.startswith("gas-uv-"),
                "tint": name.split("@")[1] if "@" in name else None,
            }
        )
    return out


_KIT_NAMES = {
    "painted-white", "painted-block", "painted-steel", "painted-steel-light", "painted-steel-mid",
    "anodized-aluminium", "concrete-precast", "deck-concrete", "painted-concrete", "membrane-roof",
    "corrugated-metal", "signal-red", "signage", "glazed-tile", "solar-panel",
    "brushed-stainless", "diamond-plate", "enamel-metal", "molded-rubber", "wash-cloth",
    "forecourt-asphalt", "wet-concrete", "wet-wash-tile", "cast-stone", "wood-siding",
}
