//! The Bay FM lane (`--bay-fm`). A stub until the lane lands: no mode.

pub fn build(cli: &[String], _world: &crate::World) -> Option<Box<dyn crate::modes::GameMode>> {
    let _ = crate::modes::enabled(cli, "bay-fm");
    None
}
