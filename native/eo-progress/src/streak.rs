//! The streak and the daily record. A day counts when the player finishes the
//! daily run at least once on that San Francisco day. Consecutive days raise
//! the streak; a missed day sets it to 0; two finishes on one day count once.
//! A clock that moves back adds no day. Bad saved data resets safely.

use crate::daily::Day;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// A streak reward: money into the bank, and a horn for the longer streaks.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Reward {
    pub days: u32,
    pub cents: i64,
    /// A horn id granted (none: money only).
    pub horn: Option<&'static str>,
    pub name: &'static str,
}

pub const REWARDS: [Reward; 4] = [
    Reward { days: 3, cents: 10_000, horn: None, name: "3-day bonus" },
    Reward { days: 7, cents: 25_000, horn: Some("foghorn"), name: "7-day bonus and the Foghorn" },
    Reward { days: 14, cents: 50_000, horn: None, name: "14-day bonus" },
    Reward { days: 30, cents: 100_000, horn: Some("cable-bell"), name: "30-day bonus and the Cable car bell" },
];
const HISTORY_DAYS: usize = 60;

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct DayRecord {
    /// The best daily total of the day (cents).
    pub best: i64,
    pub finishes: u32,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Streak {
    /// "YYYY-MM-DD" to the day's record.
    pub days: BTreeMap<String, DayRecord>,
    pub last_day: Option<String>,
    pub streak: u32,
    pub longest: u32,
    pub streak_from: Option<String>,
    /// Rewards paid: "<days>@<streak start>".
    pub claimed: Vec<String>,
}

/// What one finish did.
#[derive(Clone, Debug, PartialEq)]
pub struct Finish {
    pub day: Day,
    pub best: i64,
    pub is_best: bool,
    /// A new day for the streak.
    pub counted: bool,
    pub streak: u32,
    /// The rewards the streak reached now (each once per streak).
    pub rewards: Vec<Reward>,
}

impl Streak {
    /// Drops what does not read (bad day keys, a streak without a last day).
    pub fn validate(mut self) -> Self {
        self.days.retain(|k, v| Day::parse(k).is_some() && v.best >= 0);
        if self.last_day.as_deref().and_then(Day::parse).is_none() {
            self.last_day = None;
            self.streak = 0;
        }
        if self.streak_from.as_deref().and_then(Day::parse).is_none() {
            self.streak_from = None;
        }
        self.longest = self.longest.max(self.streak);
        let n = self.claimed.len();
        if n > 50 {
            self.claimed.drain(..n - 50);
        }
        self
    }

    fn last(&self) -> Option<Day> {
        self.last_day.as_deref().and_then(Day::parse)
    }

    /// The streak as of `today`: the stored one if the last finish was today or yesterday, else 0.
    pub fn on(&self, today: Day) -> u32 {
        match self.last() {
            Some(l) if l == today || l.add(1) == today => self.streak,
            _ => 0,
        }
    }

    /// Played today.
    pub fn played(&self, today: Day) -> bool {
        self.days.contains_key(&today.to_string())
    }

    /// A finished daily run on `day` with `total` cents.
    pub fn record_finish(&mut self, day: Day, total: i64) -> Finish {
        let last = self.last();
        // (a clock moved back: the finish counts on the last day, it adds no day)
        let day = match last {
            Some(l) if day < l => l,
            _ => day,
        };
        let key = day.to_string();
        let before = self.days.get(&key).copied();
        let is_best = before.is_none_or(|b| total > b.best);
        let rec = DayRecord { best: if is_best { total } else { before.map_or(total, |b| b.best) }, finishes: before.map_or(0, |b| b.finishes) + 1 };
        self.days.insert(key.clone(), rec);
        let mut counted = false;
        if last != Some(day) {
            counted = true;
            let continues = last.is_some_and(|l| l.add(1) == day);
            self.streak = if continues { self.streak + 1 } else { 1 };
            if !continues {
                self.streak_from = Some(key.clone());
            }
            self.last_day = Some(key);
            self.longest = self.longest.max(self.streak);
        }
        let mut rewards = vec![];
        let from = self.streak_from.clone().unwrap_or_default();
        for r in REWARDS {
            let k = format!("{}@{from}", r.days);
            if self.streak >= r.days && !self.claimed.contains(&k) {
                rewards.push(r);
                self.claimed.push(k);
            }
        }
        while self.days.len() > HISTORY_DAYS {
            let first = self.days.keys().next().cloned();
            if let Some(f) = first {
                self.days.remove(&f);
            }
        }
        Finish { day, best: rec.best, is_best, counted, streak: self.streak, rewards }
    }

    /// The last `n` days up to `today`, oldest first: (day, played, best).
    pub fn history(&self, today: Day, n: i32) -> Vec<(Day, bool, Option<i64>)> {
        (0..n)
            .rev()
            .map(|i| {
                let d = today.add(-i);
                let v = self.days.get(&d.to_string());
                (d, v.is_some(), v.map(|v| v.best))
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn day(s: &str) -> Day {
        Day::parse(s).unwrap()
    }

    fn play(mut s: Streak, d: Day) -> Streak {
        s.record_finish(d, 5000);
        s
    }

    #[test]
    fn consecutive_days_raise_the_streak() {
        let mut s = Streak::default();
        for i in 0..4 {
            s = play(s, day("2026-11-27").add(i));
        }
        assert_eq!(s.streak, 4);
        assert_eq!(s.on(day("2026-11-30")), 4);
        assert_eq!(s.on(day("2026-12-01")), 4, "still alive the next day before the run");
        assert_eq!(s.longest, 4);
    }

    #[test]
    fn a_missed_day_sets_the_streak_to_0_and_the_next_finish_starts_at_1() {
        let mut s = play(play(Streak::default(), day("2026-11-27")), day("2026-11-28"));
        assert_eq!(s.on(day("2026-11-30")), 0);
        s = play(s, day("2026-11-30"));
        assert_eq!(s.streak, 1);
        assert_eq!(s.longest, 2);
    }

    #[test]
    fn two_finishes_on_one_day_count_once_the_best_of_the_day_counts() {
        let mut s = Streak::default();
        let d = day("2026-11-30");
        assert!(s.record_finish(d, 4000).counted);
        let r = s.record_finish(d, 9000);
        assert!(!r.counted && r.is_best);
        assert!(!s.record_finish(d, 6000).is_best);
        assert_eq!(s.streak, 1);
        assert_eq!(s.days["2026-11-30"], DayRecord { best: 9000, finishes: 3 });
    }

    #[test]
    fn a_clock_moved_back_adds_no_day() {
        let mut s = play(play(Streak::default(), day("2026-11-29")), day("2026-11-30"));
        let r = s.record_finish(day("2026-11-25"), 7000);
        assert!(!r.counted);
        assert_eq!(s.streak, 2);
        assert!(!s.days.contains_key("2026-11-25"));
        assert_eq!(s.days["2026-11-30"].best, 7000, "it counts on the last day");
    }

    #[test]
    fn a_corrupt_store_resets_safely() {
        let mut bad = Streak { streak: 5, last_day: Some("bad".into()), ..Default::default() };
        bad.days.insert("2026-11-30".into(), DayRecord { best: 500, finishes: 1 });
        bad.days.insert("bad".into(), DayRecord { best: 1, finishes: 1 });
        bad.days.insert("2026-11-29".into(), DayRecord { best: -4, finishes: 1 });
        let v = bad.validate();
        assert_eq!(v.days.keys().collect::<Vec<_>>(), vec!["2026-11-30"]);
        assert_eq!(v.streak, 0);
        let round = play(Streak::default(), day("2026-11-30"));
        let text = serde_json::to_string(&round).unwrap();
        assert_eq!(serde_json::from_str::<Streak>(&text).unwrap().validate(), round);
        // (a shape it cannot read: the default, as the profile reads it)
        assert!(serde_json::from_str::<Streak>("{\"days\":[1]}").is_err());
    }

    #[test]
    fn rewards_at_day_3_7_14_and_30_each_once_per_streak() {
        let mut s = Streak::default();
        let mut got = vec![];
        for i in 0..30 {
            got.extend(s.record_finish(day("2026-11-01").add(i), 100).rewards.iter().map(|r| r.days));
        }
        assert_eq!(got, vec![3, 7, 14, 30]);
        assert!(s.record_finish(day("2026-11-30"), 999).rewards.is_empty(), "a second finish on day 30 pays nothing more");
        assert_eq!(REWARDS.iter().filter_map(|r| r.horn).collect::<Vec<_>>(), vec!["foghorn", "cable-bell"]);
        assert!(REWARDS.iter().filter_map(|r| r.horn).all(|h| crate::catalog::item_of(crate::catalog::Kind::Horn, h).is_some()));
    }

    #[test]
    fn the_history_row() {
        let mut s = Streak::default();
        s.record_finish(day("2026-11-28"), 300);
        s.record_finish(day("2026-11-30"), 800);
        let row = s.history(day("2026-11-30"), 30);
        assert_eq!(row.len(), 30);
        assert_eq!(row[27..].iter().map(|r| r.1).collect::<Vec<_>>(), vec![true, false, true]);
        assert_eq!(row[29].2, Some(800));
    }
}
