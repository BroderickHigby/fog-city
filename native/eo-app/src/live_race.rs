//! Live races (`--live-race`): racing other players on a server. Filled in
//! by the live races lane; off unless `--live-race` is given.

use crate::modes::GameMode;

pub fn build(_cli: &[String], _world: &crate::World) -> Option<Box<dyn GameMode>> {
    None
}
