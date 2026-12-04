//! The kerbside regulation stacks carry SFMTA inventory faces (eo-props `overhead::set_sign_legends`,
//! eo-app `--no-sign-legends`): every stack of `STACK_LEGENDS` gets its faces at their own sizes,
//! stacked at the CA MUTCD 2A.15 mounting heights; off, the JS plates as before.
//! One test: it flips the process-wide switch.

use eo_props::overhead::{OverheadJs, STACK_LEGENDS, set_sign_legends};
use eo_props::sign_atlas::face_plate;

const INCH_M: f64 = 0.0254;

#[test]
fn stacks_carry_their_faces_at_mounting_height_and_the_switch_restores_the_js_plates() {
    let paths = eo_data::DataPaths::discover().expect("repo data");
    let ca = eo_data::CaStandards::load(&paths).unwrap();
    let min = ca.metric_key("sign-mounting-height-urban", "min").unwrap();
    let secondary = ca.metric_key("sign-mounting-height-urban", "secondarySignMin").unwrap();

    set_sign_legends(false);
    let js = OverheadJs::load().unwrap();
    set_sign_legends(true);
    let on = OverheadJs::load().unwrap();

    assert!(js.sign_variants.iter().flat_map(|v| v.plates.iter()).all(|p| p.legend.is_none()), "off: no plate has a face");
    assert_eq!(js.sign_variants.len(), on.sign_variants.len());
    for (id, faces) in STACK_LEGENDS {
        let v = on.sign_variants.iter().find(|v| v.id == id).unwrap_or_else(|| panic!("{id}: not in the export"));
        let old = js.sign_variants.iter().find(|v| v.id == id).unwrap();
        assert_eq!(v.plates.len(), faces.len(), "{id}");
        for (k, (p, face)) in v.plates.iter().zip(faces.iter()).enumerate() {
            assert_eq!(p.legend.as_deref(), Some(*face), "{id} plate {k}");
            let fp = face_plate(face).unwrap_or_else(|| panic!("{face}: no plate"));
            assert!((p.w - fp.size_in[0] * INCH_M).abs() < 1e-9 && (p.h - fp.size_in[1] * INCH_M).abs() < 1e-9, "{id} {face}: {} x {} m", p.w, p.h);
            let a = fp.art_in_cell;
            assert!(a.iter().all(|v| (0.0..=1.0).contains(v)) && a[0] + a[2] <= 1.0 + 1e-9 && a[1] + a[3] <= 1.0 + 1e-9, "{face}: art {a:?} outside its cell");
            if k > 0 {
                // the JS stack's gap between these two plates, kept.
                let (above, o_above, o) = (&v.plates[k - 1], &old.plates[k - 1], &old.plates[k]);
                let gap = above.y - above.h / 2.0 - (p.y + p.h / 2.0);
                let js_gap = o_above.y - o_above.h / 2.0 - (o.y + o.h / 2.0);
                assert!(js_gap > 0.0 && (gap - js_gap).abs() < 1e-9, "{id}: plates {} and {k} {gap:.3} m apart, the JS {js_gap:.3} m", k - 1);
            }
        }
        let top = &v.plates[0];
        let low = v.plates.last().unwrap();
        assert!(top.y - top.h / 2.0 >= min - 1e-9, "{id}: top plate's bottom {} under {min}", top.y - top.h / 2.0);
        assert!(low.y - low.h / 2.0 >= secondary - 1e-9, "{id}: lowest plate's bottom {} under {secondary}", low.y - low.h / 2.0);
        if old.post_height_m > 0.0 {
            assert!(v.post_height_m >= top.y + top.h / 2.0, "{id}: the post ends under its top plate");
        } else {
            assert_eq!(v.post_height_m, 0.0, "{id}: a pole-strapped stack stands no post");
        }
        eprintln!("{id}: {} plates, bottom {:.3} m, top {:.3} m, post {:.3} m (JS: bottom {:.3}, top {:.3})", v.plates.len(), low.y - low.h / 2.0, top.y + top.h / 2.0, v.post_height_m, old.plates.last().map(|p| p.y - p.h / 2.0).unwrap_or(0.0), old.plates[0].y + old.plates[0].h / 2.0);
    }
    // the stacks it does not list (printed faces, fences, banners) are the JS's.
    for (v, o) in on.sign_variants.iter().zip(js.sign_variants.iter()) {
        if STACK_LEGENDS.iter().any(|(id, _)| *id == v.id) {
            continue;
        }
        assert_eq!(format!("{v:?}"), format!("{o:?}"), "{}: changed", v.id);
    }
}

/// Every stack face has its SignPlate model (tow-away's printed from the game's own drawing),
/// every wear variant; with even legend strokes the six re-printed faces are the v2 builds,
/// off the v1 set as before.
#[test]
fn stack_faces_draw_their_weathered_models() {
    use eo_props::sign_atlas::art;
    let paths = eo_data::DataPaths::discover().expect("repo data");
    let js = eo_props::JsProps::load().unwrap();
    let reprinted = ["timeParking", "streetCleaning", "permitParking", "noParking", "noDoubleParking", "disabledParking"];
    for even in [true, false] {
        art::set_even_strokes(even);
        let m = eo_props::sign_models::load(&paths.repo_root, &js.signs.faces).unwrap();
        for face in STACK_LEGENDS.iter().flat_map(|(_, f)| f.iter()) {
            let fp = face_plate(face).unwrap();
            assert_eq!(js.signs.faces[fp.index as usize], *face, "{face}: inventory index");
            let sm = m.faces.iter().find(|f| f.face == *face).unwrap_or_else(|| panic!("{face}: no model"));
            assert_eq!(sm.variants.len(), eo_props::sign_models::WEAR.len(), "{face}: every wear");
            let v2 = sm.variants.iter().flat_map(|v| v.lods.iter()).take(2).all(|l| l.path.contains("-v2"));
            assert_eq!(v2, even && reprinted.contains(face), "{face} even {even}: {}", sm.lods[0].path);
        }
    }
    art::set_even_strokes(true);
}
