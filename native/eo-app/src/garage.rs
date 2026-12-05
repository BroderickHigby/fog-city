//! Progress (`--progress`, or `--fog-city`; `--no-progress` off): money kept between drives,
//! the garage, upgrades, horns and the daily run. Stub: the progress lane fills it.

use crate::modes::GameMode;
use eo_progress as _;

pub fn build(cli: &[String], _world: &crate::World) -> Option<Box<dyn GameMode>> {
    if !crate::modes::enabled(cli, "progress") {
        return None;
    }
    None
}
