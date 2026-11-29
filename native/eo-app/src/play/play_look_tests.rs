//! `--play-look`: the frame `--play` draws, for `--shots`, `--scene-cards`,
//! `--clip` and `--bench` (main.rs `parse_args_from`) and for `--play --bench`.

use super::*;

fn raw(flags: &[&str]) -> Vec<String> {
    flags.iter().map(|s| (*s).to_string()).collect()
}

fn play(flags: &[&str]) -> (Args, PlayGlobals) {
    let (a, _, g) = parse_full(&raw(&[&["--play"], flags].concat())).unwrap();
    (a, g)
}

fn main_parse(flags: &[&str]) -> Args {
    crate::parse_args_from(&raw(flags)).unwrap()
}

/// Every part of `Args` that decides the frame (the manifest's `look_digest`),
/// with the look, the props and the globals spelled out for a readable failure.
fn assert_same_frame(p: &Args, g: &PlayGlobals, m: &Args, case: &str) {
    assert_eq!(format!("{:?}", p.look), format!("{:?}", m.look), "{case}: look");
    assert_eq!(format!("{:?}", p.props2), format!("{:?}", m.props2), "{case}: props2");
    assert_eq!(p.play_globals.as_ref(), Some(g), "{case}: --play keeps its globals in Args");
    assert_eq!(m.play_globals.as_ref(), Some(g), "{case}: globals");
    assert_eq!(
        crate::bench::shots::look_digest(p),
        crate::bench::shots::look_digest(m),
        "{case}: every drawn switch (Args minus the run's size, output, timing and hour)"
    );
}

#[test]
fn play_look_in_shots_equals_interactive_play() {
    for extra in [
        &[][..],
        &["--no-foliage-light"][..],
        &["--no-crowd", "--no-cine-camera"][..],
        &["--no-yard-detail", "--no-tree-species", "--no-camera-print"][..],
        &["--quality", "hyper"][..],
    ] {
        let (p, g) = play(extra);
        let m = main_parse(&[&["--play-look"], extra].concat());
        assert_same_frame(&p, &g, &m, &format!("{extra:?}"));
        // a shots run's own switches do not change the frame
        let shots = main_parse(&[&["--shots", "cards.json", "--out", "caps", "--width", "1280", "--height", "720", "--play-look"], extra].concat());
        assert_same_frame(&p, &g, &shots, &format!("--shots {extra:?}"));
    }
}

#[test]
fn play_look_keeps_each_kill_switch() {
    let (on, _) = play(&[]);
    assert!(on.look.screen_gi && on.look.sky.cine_camera && on.look.nature != 0, "the play look has the features to switch off");
    let off = main_parse(&["--play-look", "--no-screen-gi", "--no-cine-camera", "--no-foliage-light"]);
    assert!(!off.look.screen_gi && !off.look.sky.cine_camera);
    assert_eq!(off.look.nature & eo_render::look::NATURE_FOLIAGE, 0);
    assert_eq!(off.look.nature | eo_render::look::NATURE_FOLIAGE, on.look.nature, "only the switched-off bit changes");
}

/// The play look draws the hue-preserving curve and the stills camera's day key
/// (the photo-library round's measured look, the owner's default since 2026-11-29),
/// each with its kill switch; outside the play look they stay opt-in.
#[test]
fn play_look_draws_hue_and_photo_meter() {
    let hue = eo_render::cine_post::CAM_BIT_HUE;
    let meter = eo_render::cine_post::CAM_BIT_METER;
    let bits = |a: &Args| a.look.sky.cam_bits;
    assert_eq!(bits(&play(&[]).0) & (hue | meter), hue | meter, "on in --play");
    assert_eq!(bits(&main_parse(&["--play-look"])) & (hue | meter), hue | meter, "on in --play-look shots");
    assert_eq!(bits(&main_parse(&["--play-look", "--no-camera-hue"])) & (hue | meter), meter, "--no-camera-hue");
    assert_eq!(bits(&main_parse(&["--play-look", "--no-photo-meter"])) & (hue | meter), hue, "--no-photo-meter");
    assert_eq!(bits(&play(&["--no-camera-hue", "--no-photo-meter"]).0) & (hue | meter), 0, "both off");
    // only their bits move
    assert_eq!(bits(&main_parse(&["--play-look", "--no-camera-hue", "--no-photo-meter"])), bits(&play(&[]).0) & !(hue | meter));
    // outside the play look, opt-in as before
    assert_eq!(bits(&main_parse(&[])) & (hue | meter), 0);
}

#[test]
fn play_look_applies_to_play_bench() {
    let (p, g) = play(&[]);
    let (b, _, bg) = parse_full(&raw(&["--play", "--bench", "--play-look"])).unwrap();
    assert_same_frame(&p, &g, &b, "--play --bench --play-look");
    assert_eq!(bg, g);
    // without it the walk/drive bench is timed as before: no play look
    let (plain, _, _) = parse_full(&raw(&["--play", "--bench"])).unwrap();
    assert!(plain.play_globals.is_none());
    assert!(!plain.look.screen_gi && plain.look.nature == 0, "--play --bench alone keeps its old defaults");
}

#[test]
fn shots_without_play_look_unchanged() {
    let shots = main_parse(&["--shots", "cards.json", "--out", "caps"]);
    let none = main_parse(&[]);
    assert!(shots.play_globals.is_none());
    assert_eq!(format!("{:?}", shots.look), format!("{:?}", none.look), "no play look unless asked");
    assert_eq!(crate::bench::shots::look_digest(&shots), crate::bench::shots::look_digest(&none));
    // the play look's switches main.rs has no arm for stay unknown without it
    assert!(
        play_look_switches().iter().any(|n| crate::parse_args_from(&raw(&[n])).is_err()),
        "some play-look switch is accepted only with --play-look"
    );
}

#[test]
fn every_play_look_switch_parses_with_play_look() {
    let names = play_look_switches();
    assert!(names.len() > 100, "the defaults read {} switches", names.len());
    for name in names {
        assert!(crate::parse_args_from(&raw(&["--play-look", name])).is_ok(), "main.rs refuses {name} with --play-look");
        assert!(parse_full(&raw(&["--play", name])).is_ok(), "--play refuses {name}");
    }
}

/// The ground plants (eo-props `ground_plants`) are on in the play look, every part, as
/// the owner asked (2026-11-29: default in the game); each `--no-<part>` turns its part off
/// and `--no-ground-plants` all of them, in `--play`, `--shots --play-look` and
/// `--play --bench --play-look` alike. Without the play look they stay off unless asked for, and
/// `--connect` takes them as the line gives them.
#[test]
fn the_play_look_plants_the_ground_and_keeps_each_kill_switch() {
    use eo_props::ground_plants::{ALL, BASIN, CRACK, IVY, KERB};
    let all = ALL;
    for (line, want) in [
        (&[][..], all),
        (&["--no-basin-plants"][..], all & !BASIN),
        (&["--no-kerb-plantings", "--no-wall-ivy"][..], all & !(KERB | IVY)),
        (&["--no-crack-weeds"][..], all & !CRACK),
        (&["--no-ground-plants"][..], 0),
        (&["--no-basin-plants", "--basin-plants"][..], all),
    ] {
        assert_eq!(play(line).0.props2.ground_plants, want, "--play {line:?}");
        assert_eq!(play(&[&["--bench", "--play-look"], line].concat()).0.props2.ground_plants, want, "--play --bench --play-look {line:?}");
        assert_eq!(main_parse(&[&["--play-look"], line].concat()).props2.ground_plants, want, "--play-look {line:?}");
        let shots = main_parse(&[&["--shots", "cards.json", "--out", "caps", "--play-look"], line].concat());
        assert_eq!(shots.props2.ground_plants, want, "--shots --play-look {line:?}");
    }
    // without the play look: off, unless the line asks.
    assert_eq!(play(&["--bench"]).0.props2.ground_plants, 0, "--play --bench keeps its old defaults");
    assert_eq!(main_parse(&["--shots", "cards.json", "--out", "caps"]).props2.ground_plants, 0);
    assert_eq!(main_parse(&["--shots", "cards.json", "--out", "caps", "--kerb-plantings"]).props2.ground_plants, KERB);
    assert_eq!(main_parse(&["--ground-plants", "--no-crack-weeds"]).props2.ground_plants, all & !CRACK);
    assert!(crate::net::parse_connect_for_test(&raw(&["--connect", "local", "--wall-ivy"])).is_ok(), "--connect accepts them");
    // the switches are the play look's (main accepts them with --play-look).
    for f in ["--basin-plants", "--no-basin-plants", "--no-ground-plants", "--no-wall-ivy"] {
        assert!(play_look_switches().iter().any(|s| s == f), "{f}");
    }
}
