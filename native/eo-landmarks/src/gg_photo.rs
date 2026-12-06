//! The photo pass on the Golden Gate and the Marina shore in front of it
//! (the seventh pass; `--no-gg-photo` turns every part off, as do the earlier
//! passes' roll-ups for the bridge's parts):
//!
//! | Part | Switch | What |
//! | --- | --- | --- |
//! | handropes | `--no-gg-handropes` | the main cables' handropes on their stanchions (golden_gate/handropes.rs) |
//! | marina docks | `--no-marina-docks` | the Marina Small Craft Harbor's mapped floats and berths over its water, where the water mask left them on strips of land (floating_docks.rs `marina_water`) |
//!
//! Each part read once from the process's arguments; a test pins them.

use std::sync::OnceLock;

/// The switch names (the roll-up first); eo-app accepts them from this list.
pub const SWITCHES: &[&str] = &["--no-gg-photo", "--no-gg-handropes", "--no-marina-docks"];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Photo {
    pub handropes: bool,
    pub marina_docks: bool,
}

impl Photo {
    pub const ALL: Self = Self { handropes: true, marina_docks: true };
    pub const OFF: Self = Self { handropes: false, marina_docks: false };

    pub fn from_args<S: AsRef<str>>(args: &[S]) -> Self {
        let has = |f: &str| args.iter().any(|a| a.as_ref() == f);
        // The bridge's earlier roll-ups turn its part off too (they restore an earlier pass).
        let bridge_off = ["--no-gg-photo", "--no-bridges2", "--no-bridges3", "--no-bridges4", "--no-bridges5", "--no-gg3-bridge", "--no-gg3", "--no-gg-aging"].iter().any(|f| has(f));
        Self { handropes: !(bridge_off || has("--no-gg-handropes")), marina_docks: !(has("--no-gg-photo") || has("--no-marina-docks")) }
    }
}

static PHOTO: OnceLock<Photo> = OnceLock::new();

/// The process's photo-pass parts: pinned by `pin`, else read once from its arguments.
pub fn get() -> Photo {
    *PHOTO.get_or_init(|| Photo::from_args(&std::env::args().collect::<Vec<_>>()))
}

/// Pin the parts before anything reads them (a test, a tool); false when the process already reads others.
pub fn pin(p: Photo) -> bool {
    *PHOTO.get_or_init(|| p) == p
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_switches_turn_their_parts_off() {
        let none: [&str; 0] = [];
        assert_eq!(Photo::from_args(&none), Photo::ALL);
        assert_eq!(Photo::from_args(&["--no-gg-photo"]), Photo::OFF);
        assert_eq!(Photo::from_args(&["--no-gg-handropes"]), Photo { handropes: false, ..Photo::ALL });
        assert_eq!(Photo::from_args(&["--no-marina-docks"]), Photo { marina_docks: false, ..Photo::ALL });
        assert_eq!(Photo::from_args(&["--no-gg-aging"]), Photo { handropes: false, ..Photo::ALL });
    }
}
