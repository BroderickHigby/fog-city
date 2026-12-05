//! Race traffic (`--race-traffic`, or `--fog-city`; `--no-race-traffic` off): city cars yield to
//! the horn and clear the race's way. Stub: the traffic lane fills it.

use crate::modes::GameMode;

pub fn build(cli: &[String], _world: &crate::World) -> Option<Box<dyn GameMode>> {
    if !crate::modes::enabled(cli, "race-traffic") {
        return None;
    }
    None
}
