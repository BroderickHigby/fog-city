//! Live races: the messages a racing client and the server send each other
//! on the reliable channel (`conn.rs`), beside the emote and fast-travel
//! ones (`proto::msg`).
//!
//! They are optional and need no protocol version: a server without live
//! races drops a kind it does not know (as it drops any), and a client
//! without them never reads them (`proto::read_roster` and
//! `TravelReply::read` refuse other kinds). Their kinds are 20 to 25, kept
//! clear of `proto::msg`'s.
//!
//!   C -> S  JOIN    { course id }      join (or open) the server's one race
//!   C -> S  START   {}                 start the countdown now (two racers or more)
//!   C -> S  LEAVE   {}                 leave it (in a race: a forfeit)
//!   S -> C  STATE   { phase, course, ticks, racers }   on each change and 4 times a second
//!   S -> C  REFUSED { reason }         a join refused
//!   S -> C  RESULT  { course, racers with place, time and stake change }  once, at the end
//!
//! A racer's time counts its own inputs from the Go (the server's
//! `last_seq` at the Go tick to the input that crossed the line), so a
//! slower link does not cost race time: one input is one fixed step.

use crate::bits::{ByteReader, PutLe, Truncated};

pub mod msg {
    pub const JOIN: u8 = 20;
    pub const START: u8 = 21;
    pub const LEAVE: u8 = 22;
    pub const STATE: u8 = 23;
    pub const REFUSED: u8 = 24;
    pub const RESULT: u8 = 25;
}

/// The most racers in one race (the grid's eight slots).
pub const MAX_RACERS: usize = 8;
/// The fewest racers a countdown starts with.
pub const MIN_RACERS: usize = 2;

/// Where the server's race is.
#[repr(u8)]
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum Phase {
    /// Racers join; the countdown starts on START or `LOBBY_S` after the last join.
    #[default]
    Lobby = 0,
    /// On the grid, brakes on, until `go_tick`.
    Countdown = 1,
    Racing = 2,
    /// The result stands until the race is cleared for the next one.
    Done = 3,
}

impl Phase {
    pub fn from_u8(v: u8) -> Self {
        match v {
            1 => Phase::Countdown,
            2 => Phase::Racing,
            3 => Phase::Done,
            _ => Phase::Lobby,
        }
    }
}

/// Why a join was refused.
#[repr(u8)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Refusal {
    /// A race is already under way (no late joins).
    Running = 1,
    /// Every grid slot is taken.
    Full = 2,
    /// Not driving a car.
    OnFoot = 3,
    /// This server runs no live races (`--live-race` off) or has no such course.
    Off = 4,
}

impl Refusal {
    pub fn from_u8(v: u8) -> Self {
        match v {
            1 => Refusal::Running,
            2 => Refusal::Full,
            3 => Refusal::OnFoot,
            _ => Refusal::Off,
        }
    }

    pub fn text(self) -> &'static str {
        match self {
            Refusal::Running => "a race is under way: wait for the next one",
            Refusal::Full => "the grid is full",
            Refusal::OnFoot => "get in your car first",
            Refusal::Off => "this server runs no live races",
        }
    }
}

/// One racer as the state reports it.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct RacerState {
    pub player_id: u32,
    pub slot: u8,
    /// Counted metres along the course line.
    pub best_m: f32,
    /// Fixed steps from the Go to the line (0: not finished).
    pub finish_steps: u32,
    pub left: bool,
}

/// The server's race, as clients see it.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct RaceState {
    pub phase: Phase,
    pub course: String,
    /// The server tick the Go falls on (0 before a countdown).
    pub go_tick: u32,
    /// The server tick this state was taken at.
    pub tick: u32,
    pub racers: Vec<RacerState>,
}

/// One racer in the result.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Placing {
    pub player_id: u32,
    /// 1 for the winner; 0: did not finish (left, or out of time).
    pub place: u8,
    pub steps: u32,
    pub delta_cents: i64,
}

impl Placing {
    pub fn seconds(&self) -> f64 {
        self.steps as f64 / crate::proto::TICK_HZ as f64
    }
}

/// The race's end, the same for every racer.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct RaceResult {
    pub course: String,
    pub placings: Vec<Placing>,
}

fn put_str(m: &mut Vec<u8>, s: &str) {
    let b = &s.as_bytes()[..s.len().min(32)];
    m.put_u8(b.len() as u8);
    m.extend_from_slice(b);
}

fn get_str(r: &mut ByteReader) -> Result<String, Truncated> {
    let n = r.u8()? as usize;
    Ok(String::from_utf8_lossy(r.take(n)?).into_owned())
}

/// The body of a message of kind `kind`, or None for another kind.
fn body(m: &[u8], kind: u8) -> Option<ByteReader<'_>> {
    let (&k, rest) = m.split_first()?;
    (k == kind).then(|| ByteReader::new(rest))
}

pub fn join(course: &str) -> Vec<u8> {
    let mut m = vec![msg::JOIN];
    put_str(&mut m, course);
    m
}

pub fn read_join(m: &[u8]) -> Option<String> {
    get_str(&mut body(m, msg::JOIN)?).ok()
}

pub fn refused(r: Refusal) -> Vec<u8> {
    vec![msg::REFUSED, r as u8]
}

pub fn read_refused(m: &[u8]) -> Option<Refusal> {
    Some(Refusal::from_u8(body(m, msg::REFUSED)?.u8().ok()?))
}

impl RaceState {
    pub fn write(&self) -> Vec<u8> {
        let mut m = vec![msg::STATE, self.phase as u8];
        put_str(&mut m, &self.course);
        m.put_u32(self.go_tick);
        m.put_u32(self.tick);
        m.put_u8(self.racers.len().min(MAX_RACERS) as u8);
        for r in self.racers.iter().take(MAX_RACERS) {
            m.put_u32(r.player_id);
            m.put_u8(r.slot);
            m.put_u8(r.left as u8);
            m.put_f32(r.best_m);
            m.put_u32(r.finish_steps);
        }
        m
    }

    pub fn read(m: &[u8]) -> Option<Self> {
        let mut r = body(m, msg::STATE)?;
        let mut f = || -> Result<Self, Truncated> {
            let phase = Phase::from_u8(r.u8()?);
            let course = get_str(&mut r)?;
            let (go_tick, tick) = (r.u32()?, r.u32()?);
            let n = (r.u8()? as usize).min(MAX_RACERS);
            let mut racers = Vec::with_capacity(n);
            for _ in 0..n {
                racers.push(RacerState { player_id: r.u32()?, slot: r.u8()?, left: r.u8()? != 0, best_m: r.f32()?, finish_steps: r.u32()? });
            }
            Ok(RaceState { phase, course, go_tick, tick, racers })
        };
        f().ok()
    }
}

impl RaceResult {
    pub fn write(&self) -> Vec<u8> {
        let mut m = vec![msg::RESULT];
        put_str(&mut m, &self.course);
        m.put_u8(self.placings.len().min(MAX_RACERS) as u8);
        for p in self.placings.iter().take(MAX_RACERS) {
            m.put_u32(p.player_id);
            m.put_u8(p.place);
            m.put_u32(p.steps);
            m.put_u64(p.delta_cents as u64);
        }
        m
    }

    pub fn read(m: &[u8]) -> Option<Self> {
        let mut r = body(m, msg::RESULT)?;
        let mut f = || -> Result<Self, Truncated> {
            let course = get_str(&mut r)?;
            let n = (r.u8()? as usize).min(MAX_RACERS);
            let mut placings = Vec::with_capacity(n);
            for _ in 0..n {
                placings.push(Placing { player_id: r.u32()?, place: r.u8()?, steps: r.u32()?, delta_cents: r.u64()? as i64 });
            }
            Ok(RaceResult { course, placings })
        };
        f().ok()
    }

    /// The winner (place 1), if anyone finished.
    pub fn winner(&self) -> Option<&Placing> {
        self.placings.iter().find(|p| p.place == 1)
    }

    pub fn of(&self, player_id: u32) -> Option<&Placing> {
        self.placings.iter().find(|p| p.player_id == player_id)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn messages_round_trip() {
        assert_eq!(read_join(&join("opening")).as_deref(), Some("opening"));
        assert_eq!(read_refused(&refused(Refusal::Running)), Some(Refusal::Running));
        let s = RaceState {
            phase: Phase::Racing,
            course: "north".into(),
            go_tick: 1234,
            tick: 1300,
            racers: vec![RacerState { player_id: 7, slot: 0, best_m: 88.5, finish_steps: 0, left: false }, RacerState { player_id: 9, slot: 1, best_m: 10.0, finish_steps: 0, left: true }],
        };
        assert_eq!(RaceState::read(&s.write()), Some(s));
        let res = RaceResult {
            course: "opening".into(),
            placings: vec![Placing { player_id: 9, place: 1, steps: 4000, delta_cents: 100_000 }, Placing { player_id: 7, place: 0, steps: 0, delta_cents: -100_000 }],
        };
        let back = RaceResult::read(&res.write()).unwrap();
        assert_eq!(back, res);
        assert_eq!(back.winner().map(|p| p.player_id), Some(9));
        assert!((back.of(9).unwrap().seconds() - 4000.0 / 60.0).abs() < 1e-9);
    }

    #[test]
    fn one_kind_never_reads_as_another() {
        // the old readers refuse the race kinds: an old client ignores them
        for m in [join("opening"), refused(Refusal::Full), RaceState::default().write(), RaceResult::default().write()] {
            assert!(crate::proto::read_roster(&m).is_none());
            assert!(crate::proto::TravelReply::read(&m).is_none());
        }
        assert!(RaceState::read(&RaceResult::default().write()).is_none());
        assert!(read_join(&[msg::START]).is_none());
        // the race kinds are clear of the older ones
        for k in [msg::JOIN, msg::START, msg::LEAVE, msg::STATE, msg::REFUSED, msg::RESULT] {
            assert!(![crate::proto::msg::PLAYER_JOINED, crate::proto::msg::PLAYER_LEFT, crate::proto::msg::NOTICE, crate::proto::msg::EMOTE, crate::proto::msg::TRAVEL, crate::proto::msg::TRAVEL_REPLY].contains(&k));
        }
    }

    #[test]
    fn a_truncated_state_is_refused() {
        let s = RaceState { racers: vec![RacerState::default(); 3], ..Default::default() }.write();
        assert!(RaceState::read(&s[..s.len() - 1]).is_none());
    }
}
