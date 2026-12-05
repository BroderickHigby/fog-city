//! One budget for every spoken line: at most one line every 90 seconds,
//! never two in a row from the same group (a place fact may follow a place
//! fact, since each place plays once), and no line at all on foot.

/// Seconds between two spoken lines.
pub const VOICE_GAP_SECONDS: f64 = 90.0;
/// Groups that may follow themselves.
pub const REPEATABLE_GROUPS: &[&str] = &["place"];

#[derive(Clone, Debug)]
pub struct VoiceBudget {
    gap: f64,
    /// None: the open budget (everything may speak).
    last_at: Option<f64>,
    last_group: Option<&'static str>,
    on_foot: bool,
    open: bool,
    pub spoken: u32,
}

impl Default for VoiceBudget {
    fn default() -> Self {
        Self::new(VOICE_GAP_SECONDS)
    }
}

impl VoiceBudget {
    pub fn new(gap: f64) -> Self {
        VoiceBudget { gap, last_at: None, last_group: None, on_foot: false, open: false, spoken: 0 }
    }

    /// A budget that allows everything (the host's default when given none).
    pub fn open() -> Self {
        VoiceBudget { open: true, ..Self::new(0.0) }
    }

    pub fn may(&self, group: &str, now: f64) -> bool {
        if self.open {
            return true;
        }
        if self.on_foot {
            return false;
        }
        if self.last_group == Some(group) && !REPEATABLE_GROUPS.contains(&group) {
            return false;
        }
        self.last_at.is_none_or(|t| now - t >= self.gap)
    }

    pub fn spoke(&mut self, group: &'static str, now: f64) {
        self.last_at = Some(now);
        self.last_group = Some(group);
        self.spoken += 1;
    }

    pub fn set_on_foot(&mut self, on_foot: bool) {
        self.on_foot = on_foot;
    }

    pub fn on_foot(&self) -> bool {
        self.on_foot && !self.open
    }

    pub fn last_group(&self) -> Option<&'static str> {
        self.last_group
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_spoken_line_per_90_seconds_never_two_in_a_row_from_one_group_none_on_foot() {
        let mut b = VoiceBudget::default();
        assert_eq!(VOICE_GAP_SECONDS, 90.0);
        assert!(b.may("station", 0.0));
        b.spoke("station", 0.0);
        assert!(!b.may("art", 89.0), "inside the gap");
        assert!(b.may("art", 90.0));
        assert!(!b.may("station", 90.0), "same group as the last line");
        b.spoke("art", 90.0);
        assert!(b.may("station", 400.0));
        b.set_on_foot(true);
        assert!(!b.may("station", 400.0) && !b.may("street", 400.0), "no voice on foot");
        b.set_on_foot(false);
        assert!(b.may("street", 400.0));
        b.spoke("place", 400.0);
        assert!(b.may("place", 500.0), "a place fact may follow a place fact (each place plays once)");
    }

    #[test]
    fn the_open_budget_allows_everything() {
        let mut b = VoiceBudget::open();
        b.set_on_foot(true);
        b.spoke("station", 0.0);
        assert!(b.may("station", 0.0));
        assert!(!b.on_foot());
    }
}
