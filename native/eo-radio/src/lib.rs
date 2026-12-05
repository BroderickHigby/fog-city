//! Bay FM, ported from the browser game: the station schedule, the song
//! clock, the DJ and the city guide. Pure: no audio device, no clock of its
//! own. Every function takes the time it should answer for.
//!
//! * [`program`]: the stations (data in `data/bay-fm.json`). Each runs a fixed
//!   loop on the game clock (song, DJ break, song, ...), so the same time
//!   always gives the same song and offset, and tuning back joins a song
//!   where it now is.
//! * [`guide`]: which city guide line is due (a place the car is inside and
//!   has not heard, or a general line after a long quiet stretch).
//! * [`budget`]: one budget for every spoken line (90 s apart, never two
//!   station lines in a row, none on foot).
//! * [`host`]: the DJ on air: when a line may start inside a song, its
//!   caption, and the music's duck under it and back to full.
//! * [`tone`]: the car-radio colour for a recorded host voice (numbers only;
//!   no recordings ship yet).
//!
//! eo-audio `radio.rs` plays the program; eo-app `bayfm.rs` runs the host and
//! draws the now-playing card.

pub mod budget;
pub mod guide;
pub mod host;
pub mod program;
pub mod tone;

pub use budget::VoiceBudget;
pub use guide::{CityGuide, GuideScript, Place};
pub use host::{Caption, Drive, Duck, Music, RadioHost};
pub use program::{OnAir, Program, Slot, Station, Track};
