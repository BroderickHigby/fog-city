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

/// An opt-in camera bit given on the line survives the play look's camera defaults
/// (`--camera-hue` was cleared by them: the hue curve never drew in a play-look shot).
#[test]
fn play_look_keeps_opt_in_camera_bits() {
    let hue = eo_render::cine_post::CAM_BIT_HUE;
    assert_eq!(play(&[]).0.look.sky.cam_bits & hue, 0, "off unless asked");
    assert_ne!(play(&["--camera-hue"]).0.look.sky.cam_bits & hue, 0, "--play --camera-hue");
    assert_ne!(main_parse(&["--play-look", "--camera-hue"]).look.sky.cam_bits & hue, 0, "--shots --play-look --camera-hue");
    assert_eq!(main_parse(&["--play-look", "--camera-hue", "--no-camera-hue"]).look.sky.cam_bits & hue, 0, "the last wins");
    // the play look's own bits are untouched by it
    assert_eq!(main_parse(&["--play-look", "--camera-hue"]).look.sky.cam_bits & !hue, play(&[]).0.look.sky.cam_bits);
    // (`--photo-meter`) likewise
    let meter = eo_render::cine_post::CAM_BIT_METER;
    assert_eq!(play(&[]).0.look.sky.cam_bits & meter, 0, "off unless asked");
    assert_ne!(play(&["--photo-meter"]).0.look.sky.cam_bits & meter, 0, "--play --photo-meter");
    assert_ne!(main_parse(&["--play-look", "--photo-meter", "--camera-hue"]).look.sky.cam_bits & (meter | hue), 0);
    assert_eq!(main_parse(&["--play-look", "--photo-meter", "--camera-hue"]).look.sky.cam_bits & !(meter | hue), play(&[]).0.look.sky.cam_bits);
    assert_eq!(main_parse(&["--play-look", "--photo-meter", "--no-photo-meter"]).look.sky.cam_bits & meter, 0, "the last wins");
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

/// The sky track's switches (`--fair-cumulus`, `--haze-medium`, `--sky-ground-light`): on in the play
/// look, each `--no-` turns its own feature off and nothing else, and off
/// outside the play look unless asked.
#[test]
fn play_look_draws_the_sky_tracks_features() {
    let (on, _) = play(&[]);
    assert!(on.look.sky.fair_cumulus && on.look.sky.haze_medium && on.look.sky.sky_ground_light, "the play look draws them");
    let m = main_parse(&["--play-look"]);
    assert!(m.look.sky.fair_cumulus && m.look.sky.haze_medium && m.look.sky.sky_ground_light);
    for (flag, get) in [
        ("--no-fair-cumulus", (|a: &Args| a.look.sky.fair_cumulus) as fn(&Args) -> bool),
        ("--no-haze-medium", |a: &Args| a.look.sky.haze_medium),
        ("--no-sky-ground-light", |a: &Args| a.look.sky.sky_ground_light),
    ] {
        let off = main_parse(&["--play-look", flag]);
        assert!(!get(&off), "{flag}");
        let (p_off, _) = play(&[flag]);
        assert!(!get(&p_off), "--play {flag}");
        // only its own field moves
        let mut back = off.look.clone();
        back.sky.fair_cumulus = true;
        back.sky.haze_medium = true;
        back.sky.sky_ground_light = true;
        assert_eq!(format!("{back:?}"), format!("{:?}", m.look), "{flag} changes only its feature");
    }
    let plain = main_parse(&["--shots", "cards.json", "--out", "caps"]);
    assert!(!plain.look.sky.fair_cumulus && !plain.look.sky.haze_medium && !plain.look.sky.sky_ground_light, "off without the play look");
    let asked = main_parse(&["--shots", "cards.json", "--out", "caps", "--fair-cumulus", "--haze-medium", "--sky-ground-light"]);
    assert!(asked.look.sky.fair_cumulus && asked.look.sky.haze_medium && asked.look.sky.sky_ground_light, "asked for without the play look");
}
