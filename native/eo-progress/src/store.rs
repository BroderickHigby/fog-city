//! The progress save (the profile's "progress" section): the bank, what the
//! player owns, the chosen horn, the daily run and the streak.
//!  - The bank adds every fare's pay and every race's stake change. It can go
//!    below zero: a lost $1,000 stake reads "$1,000 down".
//!  - Loading checks every field: unknown ids are dropped, the stock horn is
//!    always owned, the chosen horn must be owned.
//!  - `grant` is the one door for items not bought (a streak reward) and is
//!    idempotent.

use crate::catalog::{HORNS, Kind, item_of};
use crate::daily::{Challenge, DAILY_FARES, Day};
use crate::streak::{Finish, Streak};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub const VERSION: u32 = 1;

/// Money from the game modes (the app maps its mode events onto these).
#[derive(Clone, Debug, PartialEq)]
pub enum Money<'a> {
    /// A fare paid (fare and tip, cents).
    Fare { cents: i64 },
    /// A race finished on course `course`: the player's whole payout (cents),
    /// the stake, the purse and the air time.
    Race { course: &'a str, delta_cents: i64 },
}

/// One attempt at today's daily run: 3 fares, then a race on the day's course.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Run {
    /// "YYYY-MM-DD".
    pub day: String,
    pub fares: u32,
    /// The fares' pay (cents): the daily total. Never the stake.
    pub fares_cents: i64,
    pub raced: bool,
}

impl Run {
    pub fn done(&self) -> bool {
        self.fares >= DAILY_FARES && self.raced
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Progress {
    pub version: u32,
    pub bank_cents: i64,
    pub horns: Vec<String>,
    pub upgrades: Vec<String>,
    /// The chosen horn.
    pub horn: String,
    /// "<kind>:<id>" to where it came from ("shop", "streak").
    pub grants: BTreeMap<String, String>,
    pub run: Run,
    pub streak: Streak,
}

impl Default for Progress {
    fn default() -> Self {
        Progress {
            version: VERSION,
            bank_cents: 0,
            horns: HORNS.iter().filter(|h| h.stock).map(|h| h.id.to_string()).collect(),
            upgrades: vec![],
            horn: "stock".into(),
            grants: BTreeMap::new(),
            run: Run::default(),
            streak: Streak::default(),
        }
    }
}

fn kind_key(kind: Kind) -> &'static str {
    match kind {
        Kind::Horn => "horn",
        Kind::Upgrade => "upgrade",
    }
}

impl Progress {
    /// A checked copy of a loaded save.
    pub fn validate(self) -> Self {
        let mut out = Progress { version: VERSION, bank_cents: self.bank_cents, ..Default::default() };
        for id in &self.horns {
            if item_of(Kind::Horn, id).is_some() && !out.horns.contains(id) {
                out.horns.push(id.clone());
            }
        }
        for id in &self.upgrades {
            if item_of(Kind::Upgrade, id).is_some() && !out.upgrades.contains(id) {
                out.upgrades.push(id.clone());
            }
        }
        if out.horns.contains(&self.horn) {
            out.horn = self.horn;
        }
        for (key, source) in self.grants {
            let ok = match key.split_once(':') {
                Some(("horn", id)) => out.horns.iter().any(|h| h == id),
                Some(("upgrade", id)) => out.upgrades.iter().any(|u| u == id),
                _ => false,
            };
            if ok {
                out.grants.insert(key, source.chars().take(40).collect());
            }
        }
        if Day::parse(&self.run.day).is_some() {
            out.run = self.run;
        }
        out.streak = self.streak.validate();
        out
    }

    fn list(&self, kind: Kind) -> &Vec<String> {
        match kind {
            Kind::Horn => &self.horns,
            Kind::Upgrade => &self.upgrades,
        }
    }

    pub fn owns(&self, kind: Kind, id: &str) -> bool {
        self.list(kind).iter().any(|o| o == id)
    }

    /// Give an item: true when it is new. A second grant changes nothing.
    pub fn grant(&mut self, kind: Kind, id: &str, source: &str) -> bool {
        if item_of(kind, id).is_none() || self.owns(kind, id) {
            return false;
        }
        match kind {
            Kind::Horn => self.horns.push(id.to_string()),
            Kind::Upgrade => self.upgrades.push(id.to_string()),
        }
        self.grants.insert(format!("{}:{id}", kind_key(kind)), source.chars().take(40).collect());
        true
    }

    /// Choose an owned horn.
    pub fn choose_horn(&mut self, id: &str) -> bool {
        if !self.owns(Kind::Horn, id) {
            return false;
        }
        self.horn = id.to_string();
        true
    }

    /// The bank takes a fare's pay or a race's stake change, and the daily run
    /// counts it (`today`, and the day's `challenge`). Returns the daily
    /// finish when this completed today's run; its rewards are paid already.
    pub fn take(&mut self, money: &Money, today: Day, challenge: Option<&Challenge>) -> Option<Finish> {
        let key = today.to_string();
        if self.run.day != key {
            self.run = Run { day: key, ..Default::default() };
        }
        let was_done = self.run.done();
        match *money {
            Money::Fare { cents } => {
                self.bank_cents += cents;
                if self.run.fares < DAILY_FARES {
                    self.run.fares += 1;
                    self.run.fares_cents += cents;
                }
            }
            Money::Race { course, delta_cents } => {
                self.bank_cents += delta_cents;
                // (the race counts only after the fares, and only on the day's course)
                if self.run.fares >= DAILY_FARES && challenge.is_some_and(|c| c.course == course) {
                    self.run.raced = true;
                }
            }
        }
        if was_done || !self.run.done() {
            return None;
        }
        let f = self.streak.record_finish(today, self.run.fares_cents);
        for r in &f.rewards {
            self.bank_cents += r.cents;
            if let Some(h) = r.horn {
                self.grant(Kind::Horn, h, "streak");
            }
        }
        Some(f)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn day(s: &str) -> Day {
        Day::parse(s).unwrap()
    }

    #[test]
    fn the_default_the_stock_horn_owned_and_chosen_no_upgrades_an_empty_bank() {
        let d = Progress::default();
        assert_eq!(d.horns, vec!["stock"]);
        assert!(d.upgrades.is_empty());
        assert_eq!(d.horn, "stock");
        assert_eq!(d.bank_cents, 0);
        assert_eq!(d.version, VERSION);
    }

    #[test]
    fn a_round_trip_through_storage_keeps_grants_choices_bank_and_streak() {
        let mut a = Progress::default();
        assert!(a.grant(Kind::Horn, "foghorn", "shop"));
        assert!(a.choose_horn("foghorn"));
        a.bank_cents = -100_000;
        a.streak.record_finish(day("2026-11-30"), 4000);
        let text = serde_json::to_string(&a).unwrap();
        let b = serde_json::from_str::<Progress>(&text).unwrap().validate();
        assert_eq!(b, a);
        assert_eq!(b.grants["horn:foghorn"], "shop");
        // (fields it does not know, or a missing field: the rest still reads)
        let c: Progress = serde_json::from_str("{\"bank_cents\": 250, \"wings\": true}").unwrap();
        assert_eq!(c.validate().bank_cents, 250);
    }

    #[test]
    fn unknown_ids_and_bad_fields_are_dropped_chosen_must_be_owned() {
        let raw = Progress {
            horns: vec!["stock".into(), "air-raid".into(), "foghorn".into(), "foghorn".into()],
            upgrades: vec!["warp-drive".into(), "brakes".into()],
            horn: "air-raid".into(),
            grants: [("horn:air-raid".to_string(), "x".to_string()), ("horn:foghorn".into(), "shop".into()), ("district:mission".into(), "x".into())].into(),
            run: Run { day: "never".into(), fares: 2, ..Default::default() },
            ..Default::default()
        };
        let d = raw.validate();
        assert_eq!(d.horns, vec!["stock", "foghorn"]);
        assert_eq!(d.upgrades, vec!["brakes"]);
        assert_eq!(d.horn, "stock");
        assert_eq!(d.grants.keys().collect::<Vec<_>>(), vec!["horn:foghorn"]);
        assert_eq!(d.run, Run::default());
        let mut lost = Progress { horns: vec![], ..Default::default() }.validate();
        assert_eq!(lost.horns, vec!["stock"], "the stock horn is always owned");
        assert!(!lost.choose_horn("fanfare"));
    }

    #[test]
    fn the_grant_is_idempotent_one_item_once_the_first_source_kept() {
        let mut s = Progress::default();
        assert!(s.grant(Kind::Upgrade, "brakes", "streak"));
        assert!(!s.grant(Kind::Upgrade, "brakes", "streak"));
        assert!(!s.grant(Kind::Upgrade, "brakes", "shop"));
        assert_eq!(s.upgrades.iter().filter(|u| *u == "brakes").count(), 1);
        assert_eq!(s.grants["upgrade:brakes"], "streak");
        assert!(!s.grant(Kind::Horn, "not-a-horn", "x"));
        assert!(!s.grant(Kind::Horn, "stock", "x"));
    }

    #[test]
    fn fares_and_races_add_to_the_bank_and_a_lost_stake_goes_below_zero() {
        let mut p = Progress::default();
        let today = day("2026-12-05");
        p.take(&Money::Fare { cents: 2_350 }, today, None);
        p.take(&Money::Race { course: "opening", delta_cents: -100_000 }, today, None);
        assert_eq!(p.bank_cents, 2_350 - 100_000);
        assert_eq!(crate::catalog::bank_text(p.bank_cents), "$977 down");
        p.take(&Money::Race { course: "opening", delta_cents: 100_000 }, today, None);
        assert_eq!(p.bank_cents, 2_350);
    }

    #[test]
    fn the_daily_total_is_the_3_fares_and_the_stake_is_not_in_it() {
        let today = day("2026-11-30");
        let ch = crate::daily::challenge(today, &["hills"]).unwrap();
        let mut p = Progress::default();
        // (the race before the fares does not count)
        assert!(p.take(&Money::Race { course: "hills", delta_cents: 100_000 }, today, Some(&ch)).is_none());
        for c in [1_900, 2_000, 2_100] {
            assert!(p.take(&Money::Fare { cents: c }, today, Some(&ch)).is_none());
        }
        // (a fourth fare goes to the bank, not the daily total; a race on another course does not count)
        p.take(&Money::Fare { cents: 5_000 }, today, Some(&ch));
        assert!(p.take(&Money::Race { course: "alamo", delta_cents: -100_000 }, today, Some(&ch)).is_none());
        let f = p.take(&Money::Race { course: "hills", delta_cents: 100_000 }, today, Some(&ch)).expect("the run is done");
        assert_eq!(f.best, 6_000, "the fares only, never the stake");
        assert_eq!(f.streak, 1);
        assert!(f.counted);
        assert!(p.take(&Money::Race { course: "hills", delta_cents: 100_000 }, today, Some(&ch)).is_none(), "done once a day");
        assert_eq!(p.bank_cents, 100_000 + 6_000 + 5_000 - 100_000 + 100_000 + 100_000);
    }

    #[test]
    fn a_new_day_starts_a_new_run_and_the_streak_pays_its_rewards_into_the_bank() {
        let mut p = Progress::default();
        let from = day("2026-11-01");
        for i in 0..7 {
            let today = from.add(i);
            let ch = crate::daily::challenge(today, &["hills"]).unwrap();
            for _ in 0..3 {
                p.take(&Money::Fare { cents: 1_000 }, today, Some(&ch));
            }
            let f = p.take(&Money::Race { course: "hills", delta_cents: 0 }, today, Some(&ch)).unwrap();
            assert_eq!(f.streak, i as u32 + 1);
        }
        assert_eq!(p.bank_cents, 7 * 3_000 + 10_000 + 25_000);
        assert!(p.owns(Kind::Horn, "foghorn"));
        assert_eq!(p.grants["horn:foghorn"], "streak");
    }
}
