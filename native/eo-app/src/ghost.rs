//! Ghost races (`--ghosts`, or `--fog-city`; `--no-ghosts` off): the best run on each course is
//! saved and driven beside the player. Stub: the ghosts lane fills it.

use crate::modes::GameMode;

pub fn build(cli: &[String], _world: &crate::World) -> Option<Box<dyn GameMode>> {
    if !crate::modes::enabled(cli, "ghosts") {
        return None;
    }
    None
}
