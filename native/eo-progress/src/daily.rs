//! The daily run: the day and its seed. Every player shares one day, the
//! calendar day in San Francisco, and the same day gives the same challenge:
//! 3 fares, then a race on the day's course. Pure: the caller passes the time
//! (Unix milliseconds), so tests inject the date.

/// Bump when the challenge rules change.
pub const DATA_VERSION: &str = "daily-1";
/// Fares in a daily run before its race counts.
pub const DAILY_FARES: u32 = 3;
const DAY_MS: i64 = 86_400_000;
const HOUR_MS: i64 = 3_600_000;

/// A calendar day: days since 1970-01-01.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct Day(pub i32);

/// Days since 1970-01-01 of a civil date.
fn days_from_civil(y: i64, m: u32, d: u32) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let mp = (m as i64 + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d as i64 - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

/// The civil date of days since 1970-01-01.
fn civil_from_days(z: i64) -> (i64, u32, u32) {
    let z = z + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    (if m <= 2 { yoe + era * 400 + 1 } else { yoe + era * 400 }, m, d)
}

impl Day {
    pub fn from_ymd(y: i64, m: u32, d: u32) -> Day {
        Day(days_from_civil(y, m, d) as i32)
    }

    /// "2026-11-30", or none when it is not a real day.
    pub fn parse(s: &str) -> Option<Day> {
        let b = s.as_bytes();
        if b.len() != 10 || b[4] != b'-' || b[7] != b'-' || !s.chars().enumerate().all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit()) {
            return None;
        }
        let (y, m, d) = (s[0..4].parse().ok()?, s[5..7].parse().ok()?, s[8..10].parse().ok()?);
        let day = Day::from_ymd(y, m, d);
        (day.ymd() == (y, m, d)).then_some(day)
    }

    pub fn ymd(self) -> (i64, u32, u32) {
        civil_from_days(self.0 as i64)
    }

    pub fn add(self, n: i32) -> Day {
        Day(self.0 + n)
    }

    /// Day of the week, 0 Sunday.
    fn weekday(self) -> i32 {
        (self.0 + 4).rem_euclid(7)
    }

    /// The UTC instant (ms) of this day's 00:00 UTC.
    fn utc_ms(self) -> i64 {
        self.0 as i64 * DAY_MS
    }
}

impl std::fmt::Display for Day {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let (y, m, d) = self.ymd();
        write!(f, "{y:04}-{m:02}-{d:02}")
    }
}

/// The `n`th Sunday (1-based) of month `m` of year `y`.
fn nth_sunday(y: i64, m: u32, n: i32) -> Day {
    let first = Day::from_ymd(y, m, 1);
    first.add((7 - first.weekday()) % 7 + 7 * (n - 1))
}

/// Pacific daylight time at UTC instant `ms`: from 02:00 PST on the second
/// Sunday of March (10:00 UTC) to 02:00 PDT on the first Sunday of November
/// (09:00 UTC).
fn pacific_dst(ms: i64) -> bool {
    let (y, ..) = Day(ms.div_euclid(DAY_MS) as i32).ymd();
    let start = nth_sunday(y, 3, 2).utc_ms() + 10 * HOUR_MS;
    let end = nth_sunday(y, 11, 1).utc_ms() + 9 * HOUR_MS;
    (start..end).contains(&ms)
}

/// The San Francisco calendar day of an instant (Unix ms).
pub fn sf_day(ms: i64) -> Day {
    let offset = if pacific_dst(ms) { -7 } else { -8 } * HOUR_MS;
    Day((ms + offset).div_euclid(DAY_MS) as i32)
}

/// The instant (Unix ms) the San Francisco day ends: the next midnight there.
pub fn day_ends(day: Day) -> i64 {
    let next = day.add(1);
    let pdt = next.utc_ms() + 7 * HOUR_MS;
    if sf_day(pdt) == next { pdt } else { next.utc_ms() + 8 * HOUR_MS }
}

/// FNV-1a with a final mix: a 32-bit hash of a string (UTF-16 units, as Fog City's).
pub fn hash32(text: &str) -> u32 {
    let mut h: u32 = 0x811c_9dc5;
    for u in text.encode_utf16() {
        h ^= u as u32;
        h = h.wrapping_mul(0x0100_0193);
    }
    h ^= h >> 16;
    h = h.wrapping_mul(0x85eb_ca6b);
    h ^= h >> 13;
    h = h.wrapping_mul(0xc2b2_ae35);
    h ^= h >> 16;
    h
}

/// mulberry32: a small seeded generator, numbers in [0, 1).
pub struct Seeded(u32);

impl Seeded {
    pub fn new(seed: u32) -> Self {
        Seeded(seed)
    }

    pub fn next_f64(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x6d2b_79f5);
        let mut t = self.0;
        t = (t ^ (t >> 15)).wrapping_mul(t | 1);
        t ^= t.wrapping_add((t ^ (t >> 7)).wrapping_mul(t | 61));
        (t ^ (t >> 14)) as f64 / 4_294_967_296.0
    }
}

pub fn day_seed(day: Day) -> u32 {
    hash32(&format!("fog-city-daily:{day}:{DATA_VERSION}"))
}

/// The day's challenge: `fares` fares, then a race on `course`.
#[derive(Clone, Debug, PartialEq)]
pub struct Challenge {
    pub day: Day,
    pub seed: u32,
    pub fares: u32,
    /// The course id, from the list the caller passed.
    pub course: String,
}

/// The challenge of `day`: the course drawn from `courses` (sorted first, so
/// the caller's order does not matter). None with no course.
pub fn challenge(day: Day, courses: &[&str]) -> Option<Challenge> {
    let mut list: Vec<&str> = courses.to_vec();
    list.sort_unstable();
    list.dedup();
    if list.is_empty() {
        return None;
    }
    let seed = day_seed(day);
    let mut rand = Seeded::new(seed);
    let course = list[(rand.next_f64() * list.len() as f64) as usize];
    Some(Challenge { day, seed, fares: DAILY_FARES, course: course.to_string() })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn utc(y: i64, m: u32, d: u32, h: i64, min: i64) -> i64 {
        Day::from_ymd(y, m, d).utc_ms() + h * HOUR_MS + min * 60_000
    }

    #[test]
    fn the_day_is_the_san_francisco_calendar_day_at_23_59_and_00_01_there() {
        // 2026-11-30 is standard time (UTC-8): 23:59 PST is 07:59 UTC the next day
        assert_eq!(sf_day(utc(2026, 12, 1, 7, 59)).to_string(), "2026-11-30");
        assert_eq!(sf_day(utc(2026, 12, 1, 8, 1)).to_string(), "2026-12-01");
        // 2026-07-04 is daylight time (UTC-7)
        assert_eq!(sf_day(utc(2026, 7, 5, 6, 59)).to_string(), "2026-07-04");
        assert_eq!(sf_day(utc(2026, 7, 5, 7, 1)).to_string(), "2026-07-05");
    }

    #[test]
    fn the_day_key_holds_on_both_daylight_saving_change_days() {
        assert_eq!(sf_day(utc(2026, 3, 8, 8, 1)).to_string(), "2026-03-08");
        assert_eq!(sf_day(utc(2026, 3, 8, 7, 59)).to_string(), "2026-03-07");
        assert_eq!(sf_day(utc(2026, 3, 9, 6, 59)).to_string(), "2026-03-08");
        assert_eq!(sf_day(utc(2026, 3, 9, 7, 1)).to_string(), "2026-03-09");
        assert_eq!(day_ends(Day::parse("2026-03-08").unwrap()), utc(2026, 3, 9, 7, 0));
        assert_eq!(sf_day(utc(2026, 11, 1, 7, 1)).to_string(), "2026-11-01");
        assert_eq!(sf_day(utc(2026, 11, 2, 7, 59)).to_string(), "2026-11-01");
        assert_eq!(sf_day(utc(2026, 11, 2, 8, 1)).to_string(), "2026-11-02");
        assert_eq!(day_ends(Day::parse("2026-11-01").unwrap()), utc(2026, 11, 2, 8, 0));
        assert_eq!(day_ends(Day::parse("2026-07-04").unwrap()), utc(2026, 7, 5, 7, 0));
    }

    #[test]
    fn the_hash_and_the_generator_match_fog_city() {
        // (the values Fog City's daily.mjs gives)
        assert_eq!(hash32("fog-city-daily:2026-11-30:daily-1"), 566_598_013);
        assert_eq!(hash32(""), 2_872_998_923);
        assert_eq!(hash32("abc"), 482_950_588);
        let mut r = Seeded::new(12345);
        for want in [0.9797282677609473, 0.3067522644996643, 0.484205421525985] {
            assert_eq!(r.next_f64(), want);
        }
    }

    #[test]
    fn the_same_day_gives_the_same_challenge_in_any_course_order() {
        let day = Day::parse("2026-12-05").unwrap();
        let a = challenge(day, &["opening", "hills", "alamo"]).unwrap();
        let b = challenge(day, &["alamo", "opening", "hills"]).unwrap();
        assert_eq!(a, b);
        assert_eq!(a.fares, 3);
        assert!(challenge(day, &[]).is_none());
    }

    #[test]
    fn thirty_different_days_use_every_course() {
        let courses = ["opening", "hills", "alamo"];
        let from = Day::parse("2026-12-01").unwrap();
        let picks: std::collections::BTreeSet<String> = (0..30).map(|i| challenge(from.add(i), &courses).unwrap().course).collect();
        assert_eq!(picks.len(), 3);
    }

    #[test]
    fn day_keys_parse_and_print_and_reject_impossible_days() {
        for s in ["2026-02-28", "2024-02-29", "1970-01-01", "2026-12-31"] {
            assert_eq!(Day::parse(s).unwrap().to_string(), s);
        }
        assert_eq!(Day::parse("1970-01-01"), Some(Day(0)));
        for s in ["2026-02-30", "x", "2026-13-01", "2026-1-01", ""] {
            assert!(Day::parse(s).is_none(), "{s}");
        }
        assert_eq!(Day::parse("2026-12-31").unwrap().add(1).to_string(), "2027-01-01");
    }
}
