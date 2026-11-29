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

/// `--arbor` and `--leaf-pbr` are the play look's (on in `--play` and in a `--play-look` shot,
/// off in every other run unless given); each `--no-` form turns its feature off there, the last
/// form on the line wins, and the frame's digest follows them.
#[test]
fn play_look_turns_the_arbor_switches_on() {
    let (p, g) = play(&[]);
    assert!(p.props2.arbor && p.props2.leaf_pbr, "--play draws the arbor trees and the leaf pipeline");
    let m = main_parse(&["--play-look"]);
    assert!(m.props2.arbor && m.props2.leaf_pbr, "a --play-look shot too");
    assert_same_frame(&p, &g, &m, "the play look");
    let plain = main_parse(&[]);
    assert!(!plain.props2.arbor && !plain.props2.leaf_pbr, "off outside the play look");
    let off = main_parse(&["--play-look", "--no-arbor", "--no-leaf-pbr"]);
    assert!(!off.props2.arbor && !off.props2.leaf_pbr, "the kill switches");
    assert!(!main_parse(&["--play-look", "--no-leaf-pbr"]).props2.leaf_pbr && main_parse(&["--play-look", "--no-leaf-pbr"]).props2.arbor, "one without the other");
    assert!(main_parse(&["--play-look", "--no-arbor", "--arbor"]).props2.arbor, "the last wins");
    let (q, h) = play(&["--no-arbor", "--no-leaf-pbr"]);
    assert_same_frame(&q, &h, &off, "--play --no-arbor --no-leaf-pbr");
    let digest = crate::bench::shots::look_digest;
    assert_ne!(digest(&m), digest(&off), "the digest follows them");
    // everything else in the play look stays as it was
    let mut back = off.clone();
    back.props2.arbor = true;
    back.props2.leaf_pbr = true;
    assert_eq!(digest(&back), digest(&m));
}
