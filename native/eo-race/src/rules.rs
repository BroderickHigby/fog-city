//! The race itself (the browser game's `race/state.mjs`): the challenge, the
//! three-honk start, the race, its result and the $1,000 stake, as a pure
//! reducer. One step per tick; the host acts on the events that come back.
//! No randomness: which line a rival says comes from the race count.

use crate::HZ;

const fn secs(s: u32) -> u32 {
    s * HZ
}

/// The stake, cents.
pub const STAKE_CENTS: i64 = 100_000;

pub struct Timing {
    pub narrate_after: u32,
    pub notice: u32,
    pub offer: u32,
    pub cooldown: u32,
    pub fare_line: u32,
    pub fade: u32,
    pub count_in: u32,
    pub honk_gap: u32,
    /// Seconds each honk sounds; the third is long.
    pub honks: [f64; 3],
    pub banner: u32,
    pub result: u32,
    pub lead_hold: u32,
    pub line_gap: u32,
    pub limit: u32,
}

pub const TIMING: Timing = Timing {
    narrate_after: 150,
    notice: secs(45),
    offer: secs(8),
    cooldown: secs(20),
    fare_line: secs(30),
    fade: 24,
    count_in: 60,
    honk_gap: 60,
    honks: [0.3, 0.3, 0.6],
    banner: secs(3),
    result: secs(10),
    lead_hold: secs(2),
    line_gap: secs(8),
    limit: secs(12 * 60),
};

/// Go: the third honk ends.
pub const GO_TICK: u32 = TIMING.count_in + 2 * TIMING.honk_gap + 36;

pub const STAKE_CARD: &str = "Race Dax: win $1,000, lose $1,000. Honk again (H) to accept.";

pub mod lines {
    pub const NARRATOR: &[&str] = &["Bay FM traffic. A hot pink Spider wants a race. Honk if you dare."];
    pub const CHALLENGE: &[&str] = &[
        "Was that a honk or a cry for help? Want to race?",
        "Want to race? A thousand bucks. You can keep the meter running.",
        "You, me, the finish line. I'm pre-revenue, so I need this.",
        "Nice car. Does it come in fast? One thousand says no.",
        "A honk! Finally, some inbound interest. Want to race?",
    ];
    pub const DAX_OFFERS: &[&str] = &["Loser pays a grand. Honk if you're funded."];
    pub const DECLINE: &[&str] = &["Thought so.", "Smart. Protect your downside.", "No? Fine. I'll go disrupt someone else."];
    pub const COUNTDOWN: &[&str] = &[
        "Three honks. Then you learn about acceleration.",
        "On the third honk. Try to keep up with the pitch.",
        "Three honks. The last one is long. Like my runway, I hope.",
        "Eyes up. Go on my third honk.",
    ];
    pub const HE_LEADS: &[&str] = &[
        "This view of you in my mirror? Ten out of ten.",
        "I'm not ahead. I'm early. Like every great founder.",
        "Don't worry. Second place is a learning opportunity.",
        "You're a fast follower. Emphasis on follower.",
        "First-mover advantage. Look it up later. You have time.",
    ];
    pub const YOU_LEAD: &[&str] = &[
        "I'm not behind. I'm in stealth mode.",
        "Fine. I'm letting you lead. It's called servant leadership.",
        "Okay, that pass was rude. I respect it. I hate it.",
        "Enjoy the lead. It's a beta. It has bugs.",
        "Okay, who gave you a growth plan?",
    ];
    pub const HE_WINS: &[&str] = &[
        "You're a thousand down. I'd call it tuition.",
        "And that's the exit. One thousand, please. I accept all forms of regret.",
        "A grand in the hole. Honk when you want to make it two.",
        "That's a thousand. You can earn it back, one fare at a time.",
    ];
    pub const YOU_WIN: &[&str] = &[
        "That didn't count. My tires were cold. My heart was cold.",
        "A thousand dollars. Fine. Do you take equity?",
        "I let you win. It's a retention strategy.",
        "One thousand. I'm wiring it. Allow three to five business years.",
    ];
    pub const FORFEIT: &[&str] = &["Leaving early? I'll take that as a thousand."];
    pub const CANCEL: &[&str] = &["Race off. Nobody saw that."];
    pub const MENU_OFFER: &[&str] = &["This is Dax. Pink Spider, extremely bored. Want to race?"];
}

fn pick(list: &'static [&'static str], n: i64) -> &'static str {
    list[n.rem_euclid(list.len() as i64) as usize]
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Phase {
    Idle,
    Offered,
    Grid,
    Countdown,
    Racing,
    Banner,
    Result,
}

/// Why no race may start now.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Blocked {
    /// On foot.
    Foot,
    /// In a boat, on a bicycle, in photo or fly mode.
    Mode,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Who {
    Player,
    Rival,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum How {
    Line,
    Time,
    Forfeit,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum OfferBy {
    Honk,
    Rival,
    Button,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Event {
    Caption { who: &'static str, text: &'static str },
    Notice,
    Offer(OfferBy),
    Withdrawn,
    Declined,
    /// The race was accepted: the host puts the cars on the grid.
    Accept { race_id: u32, rematch: bool },
    /// The grid's fade is dark: the host moves the cars now.
    Grid,
    Honk { n: u8, seconds: f64 },
    Go,
    Lead(Who),
    Finish { winner: Who, how: How, delta_cents: i64, seconds: f64 },
    Result,
    Cancelled,
    Restart,
    End,
}

#[derive(Clone, Debug, PartialEq)]
pub struct RaceState {
    pub phase: Phase,
    pub t: u32,
    pub tick: u32,
    pub first_input_at: Option<u32>,
    pub narrated: bool,
    pub notice_until: i64,
    pub rival_offered: bool,
    pub cooldown_until: u32,
    pub fare_line_at: i64,
    pub offer_count: u32,
    pub declines: u32,
    pub race_id: u32,
    pub races: u32,
    pub wins: u32,
    pub losses: u32,
    pub start_tick: u32,
    pub leader: Option<Who>,
    pub pending_leader: Option<Who>,
    pub pending_since: u32,
    pub lead_changes: u32,
    pub line_at: i64,
    pub used: Vec<&'static str>,
    pub winner: Option<Who>,
    pub race_ticks: u32,
    pub delta_cents: i64,
    pub how: Option<How>,
}

impl Default for RaceState {
    fn default() -> Self {
        RaceState {
            phase: Phase::Idle,
            t: 0,
            tick: 0,
            first_input_at: None,
            narrated: false,
            notice_until: -1,
            rival_offered: false,
            cooldown_until: 0,
            fare_line_at: i64::MIN / 2,
            offer_count: 0,
            declines: 0,
            race_id: 0,
            races: 0,
            wins: 0,
            losses: 0,
            start_tick: 0,
            leader: None,
            pending_leader: None,
            pending_since: 0,
            lead_changes: 0,
            line_at: i64::MIN / 2,
            used: vec![],
            winner: None,
            race_ticks: 0,
            delta_cents: 0,
            how: None,
        }
    }
}

/// What the reducer reads each tick.
#[derive(Clone, Copy, Debug, Default)]
pub struct Input {
    /// A driving input this tick (starts the narrator's clock).
    pub driving: bool,
    /// The horn went down this tick.
    pub horn: bool,
    pub blocked: Option<Blocked>,
    /// Race metres of the player and of the leading rival.
    pub player: f64,
    pub rival: f64,
    /// Who crossed the line first, once someone has.
    pub finished: Option<Who>,
    /// The countdown waits for the field (true when there is nothing to wait for).
    pub grid_ready: bool,
    /// The player's car is at Dax's: a honk is a challenge at any time.
    pub near_rival: bool,
}

impl RaceState {
    pub fn locked(&self) -> bool {
        matches!(self.phase, Phase::Grid | Phase::Countdown | Phase::Racing | Phase::Banner)
    }
    pub fn brakes_held(&self) -> bool {
        matches!(self.phase, Phase::Grid | Phase::Countdown)
    }
    pub fn racing(&self) -> bool {
        self.phase == Phase::Racing
    }
    pub fn notice_open(&self) -> bool {
        self.phase == Phase::Idle && (self.tick as i64) < self.notice_until && self.tick >= self.cooldown_until
    }

    fn to(&mut self, phase: Phase) {
        self.phase = phase;
        self.t = 0;
    }

    fn race_line(&mut self, events: &mut Vec<Event>, list: &'static [&'static str], n: i64, force: bool) {
        if !force && (self.tick as i64) - self.line_at < TIMING.line_gap as i64 {
            return;
        }
        for k in 0..list.len() as i64 {
            let text = pick(list, n + k);
            if self.used.contains(&text) {
                continue;
            }
            events.push(Event::Caption { who: "Dax", text });
            self.line_at = self.tick as i64;
            self.used.push(text);
            return;
        }
    }

    fn accept(&mut self, events: &mut Vec<Event>, rematch: bool) {
        self.to(Phase::Grid);
        self.race_id += 1;
        self.used.clear();
        self.line_at = i64::MIN / 2;
        self.winner = None;
        self.how = None;
        self.delta_cents = 0;
        self.lead_changes = 0;
        events.push(Event::Accept { race_id: self.race_id, rematch });
    }

    fn finish(&mut self, events: &mut Vec<Event>, winner: Who, how: How) {
        let delta = if winner == Who::Player { STAKE_CENTS } else { -STAKE_CENTS };
        let race_id = self.race_id;
        self.race_ticks = self.tick - self.start_tick;
        self.to(Phase::Banner);
        self.winner = Some(winner);
        self.how = Some(how);
        self.delta_cents = delta;
        self.races += 1;
        if winner == Who::Player {
            self.wins += 1;
        } else {
            self.losses += 1;
        }
        events.push(Event::Finish { winner, how, delta_cents: delta, seconds: self.race_ticks as f64 / HZ as f64 });
        let list = match (how, winner) {
            (How::Forfeit, _) => lines::FORFEIT,
            (_, Who::Player) => lines::YOU_WIN,
            _ => lines::HE_WINS,
        };
        self.race_line(events, list, race_id as i64 - 1, true);
    }

    /// One tick.
    pub fn step(&mut self, input: &Input) -> Vec<Event> {
        let mut events = vec![];
        self.tick += 1;
        self.t += 1;
        if self.first_input_at.is_none() && input.driving && input.blocked.is_none() {
            self.first_input_at = Some(self.tick);
        }
        let tick = self.tick as i64;
        match self.phase {
            Phase::Idle => {
                if !self.narrated && input.blocked.is_none() && self.first_input_at.is_some_and(|f| self.tick - f >= TIMING.narrate_after) {
                    self.narrated = true;
                    self.notice_until = tick + TIMING.notice as i64;
                    events.push(Event::Caption { who: "Bay FM", text: lines::NARRATOR[0] });
                    events.push(Event::Notice);
                }
                if input.horn && (tick < self.notice_until || input.near_rival) {
                    if input.blocked.is_none() && self.tick >= self.cooldown_until {
                        self.to(Phase::Offered);
                        self.offer_count += 1;
                        events.push(Event::Caption { who: "Dax", text: pick(lines::CHALLENGE, self.offer_count as i64 - 1) });
                        events.push(Event::Offer(OfferBy::Honk));
                    }
                } else if self.narrated && !self.rival_offered && self.races == 0 && tick >= self.notice_until && input.blocked.is_none() {
                    // nobody honked in 45 s: Dax makes the offer himself, one time
                    self.to(Phase::Offered);
                    self.rival_offered = true;
                    self.offer_count += 1;
                    events.push(Event::Caption { who: "Dax", text: lines::DAX_OFFERS[0] });
                    events.push(Event::Offer(OfferBy::Rival));
                }
            }
            Phase::Offered => {
                if input.blocked.is_some() {
                    self.to(Phase::Idle);
                    events.push(Event::Withdrawn);
                } else if input.horn && self.t > 1 {
                    self.accept(&mut events, false);
                } else if self.t >= TIMING.offer {
                    self.to(Phase::Idle);
                    self.cooldown_until = self.tick + TIMING.cooldown;
                    self.declines += 1;
                    events.push(Event::Caption { who: "Dax", text: pick(lines::DECLINE, self.declines as i64 - 1) });
                    events.push(Event::Declined);
                }
            }
            Phase::Grid => {
                if self.t == TIMING.fade {
                    events.push(Event::Grid);
                }
                if self.t >= 2 * TIMING.fade && input.grid_ready {
                    self.to(Phase::Countdown);
                    let n = self.race_id as i64 - 1;
                    self.race_line(&mut events, lines::COUNTDOWN, n, true);
                }
            }
            Phase::Countdown => {
                for n in 0..3u32 {
                    if self.t == TIMING.count_in + n * TIMING.honk_gap {
                        events.push(Event::Honk { n: n as u8 + 1, seconds: TIMING.honks[n as usize] });
                    }
                }
                if self.t >= GO_TICK {
                    self.to(Phase::Racing);
                    self.start_tick = self.tick;
                    self.leader = None;
                    self.pending_leader = None;
                    events.push(Event::Go);
                }
            }
            Phase::Racing => {
                let now = if input.player > input.rival + 2.0 {
                    Some(Who::Player)
                } else if input.rival > input.player + 2.0 {
                    Some(Who::Rival)
                } else {
                    self.leader.or(self.pending_leader)
                };
                if now != self.pending_leader {
                    self.pending_leader = now;
                    self.pending_since = self.tick;
                }
                if let Some(who) = now
                    && Some(who) != self.leader
                    && self.tick - self.pending_since >= TIMING.lead_hold
                {
                    let first = self.leader.is_none();
                    self.leader = Some(who);
                    if !first {
                        self.lead_changes += 1;
                        events.push(Event::Lead(who));
                    }
                    let list = if who == Who::Rival { lines::HE_LEADS } else { lines::YOU_LEAD };
                    let n = (self.lead_changes + self.race_id) as i64;
                    self.race_line(&mut events, list, n, false);
                }
                let timed_out = self.tick - self.start_tick >= TIMING.limit;
                if input.finished.is_some() || timed_out {
                    self.finish(&mut events, input.finished.unwrap_or(Who::Rival), if timed_out && input.finished.is_none() { How::Time } else { How::Line });
                }
            }
            Phase::Banner => {
                if self.t >= TIMING.banner {
                    self.to(Phase::Result);
                    events.push(Event::Result);
                }
            }
            Phase::Result => {
                if input.horn && input.blocked.is_none() {
                    self.accept(&mut events, true);
                } else if self.t >= TIMING.result {
                    self.to(Phase::Idle);
                    self.cooldown_until = self.tick + 60;
                    events.push(Event::End);
                }
            }
        }
        events
    }

    /// The start-race key: straight to the grid, no offer card.
    pub fn start_now(&mut self, blocked: Option<Blocked>) -> Vec<Event> {
        let mut events = vec![];
        if !matches!(self.phase, Phase::Idle | Phase::Offered | Phase::Result) || blocked.is_some() {
            return events;
        }
        self.offer_count += 1;
        self.accept(&mut events, self.phase == Phase::Result);
        events
    }

    /// A pause in the countdown: the countdown starts again.
    pub fn restart_countdown(&mut self) -> Vec<Event> {
        if self.phase != Phase::Countdown {
            return vec![];
        }
        self.to(Phase::Countdown);
        vec![Event::Restart]
    }

    /// The race stops from outside (the player left the car, the cancel key).
    /// After Go it is a forfeit and the loss is booked.
    pub fn stop(&mut self) -> Vec<Event> {
        let mut events = vec![];
        match self.phase {
            Phase::Racing => self.finish(&mut events, Who::Rival, How::Forfeit),
            Phase::Offered | Phase::Grid | Phase::Countdown => {
                if self.phase != Phase::Offered {
                    events.push(Event::Caption { who: "Dax", text: lines::CANCEL[0] });
                }
                let offered = self.phase == Phase::Offered;
                events.push(Event::Cancelled);
                if !offered {
                    events.push(Event::End);
                }
                self.to(Phase::Idle);
                self.cooldown_until = self.tick + 60;
            }
            Phase::Banner | Phase::Result => {
                events.push(Event::End);
                self.to(Phase::Idle);
                self.cooldown_until = self.tick + 60;
            }
            Phase::Idle => {}
        }
        events
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(s: &mut RaceState, n: u32, input: Input) -> Vec<Event> {
        let mut all = vec![];
        for _ in 0..n {
            all.extend(s.step(&input));
        }
        all
    }

    #[test]
    fn honk_offer_accept_countdown_go() {
        let mut s = RaceState::default();
        let drive = Input { driving: true, grid_ready: true, ..Default::default() };
        let ev = run(&mut s, TIMING.narrate_after + 2, drive);
        assert!(ev.contains(&Event::Notice), "the narrator offers the race");
        let ev = s.step(&Input { horn: true, ..drive });
        assert!(ev.contains(&Event::Offer(OfferBy::Honk)));
        run(&mut s, 3, drive);
        let ev = s.step(&Input { horn: true, ..drive });
        assert!(matches!(ev[0], Event::Accept { race_id: 1, .. }));
        let ev = run(&mut s, 2 * TIMING.fade + 1, drive);
        assert!(ev.contains(&Event::Grid));
        assert_eq!(s.phase, Phase::Countdown);
        let ev = run(&mut s, GO_TICK, drive);
        let honks = ev.iter().filter(|e| matches!(e, Event::Honk { .. })).count();
        assert_eq!(honks, 3, "three honks");
        assert!(ev.contains(&Event::Go));
        assert!(s.racing());
    }

    #[test]
    fn a_win_pays_and_a_loss_costs_the_stake() {
        let mut s = RaceState::default();
        s.start_now(None);
        run(&mut s, 2 * TIMING.fade + GO_TICK + 2, Input { grid_ready: true, ..Default::default() });
        assert!(s.racing());
        let ev = s.step(&Input { finished: Some(Who::Player), player: 100.0, ..Default::default() });
        assert!(ev.iter().any(|e| matches!(e, Event::Finish { winner: Who::Player, delta_cents: STAKE_CENTS, .. })));
        assert!(ev.iter().any(|e| matches!(e, Event::Caption { who: "Dax", .. })), "Dax taunts even when he loses");
        run(&mut s, TIMING.banner + TIMING.result + 2, Input::default());
        assert_eq!(s.phase, Phase::Idle);
        s.start_now(None);
        run(&mut s, 2 * TIMING.fade + GO_TICK + 2, Input { grid_ready: true, ..Default::default() });
        let ev = s.stop();
        assert!(ev.iter().any(|e| matches!(e, Event::Finish { winner: Who::Rival, how: How::Forfeit, delta_cents: d, .. } if *d == -STAKE_CENTS)));
        assert_eq!((s.wins, s.losses), (1, 1));
    }

    #[test]
    fn the_countdown_waits_for_the_field() {
        let mut s = RaceState::default();
        s.start_now(None);
        run(&mut s, 200, Input { grid_ready: false, ..Default::default() });
        assert_eq!(s.phase, Phase::Grid);
        s.step(&Input { grid_ready: true, ..Default::default() });
        assert_eq!(s.phase, Phase::Countdown);
    }

    #[test]
    fn a_lead_change_counts_after_two_seconds_and_lines_never_repeat() {
        let mut s = RaceState::default();
        s.start_now(None);
        run(&mut s, 2 * TIMING.fade + GO_TICK + 2, Input { grid_ready: true, ..Default::default() });
        let mut said = vec![];
        for k in 0..40 {
            let (p, r) = if k % 2 == 0 { (100.0, 0.0) } else { (0.0, 100.0) };
            for e in run(&mut s, TIMING.lead_hold + TIMING.line_gap, Input { player: p, rival: r, ..Default::default() }) {
                if let Event::Caption { text, .. } = e {
                    assert!(!said.contains(&text), "{text} twice");
                    said.push(text);
                }
            }
        }
        assert!(s.lead_changes > 5);
    }

    #[test]
    fn a_honk_beside_dax_is_a_challenge_without_the_narrator() {
        let mut s = RaceState::default();
        // far from him, before the narrator: nothing
        assert!(s.step(&Input { horn: true, ..Default::default() }).is_empty());
        let ev = s.step(&Input { horn: true, near_rival: true, ..Default::default() });
        assert!(ev.contains(&Event::Offer(OfferBy::Honk)));
        s.step(&Input::default());
        let ev = s.step(&Input { horn: true, near_rival: true, ..Default::default() });
        assert!(matches!(ev[0], Event::Accept { .. }));
    }

    #[test]
    fn on_foot_no_race_starts() {
        let mut s = RaceState::default();
        assert!(s.start_now(Some(Blocked::Foot)).is_empty());
        assert_eq!(s.phase, Phase::Idle);
    }
}
