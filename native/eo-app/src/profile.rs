//! The Fog City profile: one local save file for what lasts between drives
//! (money, best laps, upgrades). Each feature keeps its own section under a
//! key; a section is any serde value, read with a default when it is absent.
//! A feature with big data (ghost runs) keeps its own files in [`Profile::dir`].
//!
//! Where it lives: `--fog-save-dir DIR`, else `EO_SAVE_DIR`, else
//! `~/Library/Application Support/earthonline-fog-city`. `--no-fog-save`
//! keeps it in memory only. The headless evals use a fresh folder of their own,
//! so they never touch the player's file.
//!
//! The file is written at most every [`FLUSH_S`] seconds while something changed,
//! and on drop; each write goes to a temporary file that is then renamed, so a
//! crash never leaves half a file.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use serde::Serialize;
use serde::de::DeserializeOwned;

/// Seconds between writes while the profile changes.
pub const FLUSH_S: f64 = 5.0;
const FILE: &str = "profile.json";
const VERSION: u32 = 1;

#[derive(serde::Serialize, serde::Deserialize, Default, Debug, Clone, PartialEq)]
struct Data {
    version: u32,
    #[serde(default)]
    sections: BTreeMap<String, serde_json::Value>,
}

#[derive(Debug)]
pub struct Profile {
    dir: Option<PathBuf>,
    data: Data,
    dirty: bool,
    saved_at: Instant,
}

impl Profile {
    /// A profile that is never written.
    pub fn in_memory() -> Self {
        Profile { dir: None, data: Data { version: VERSION, ..Default::default() }, dirty: false, saved_at: Instant::now() }
    }

    /// The profile in `dir` (made if missing). A file that does not parse is
    /// kept aside as `profile.json.bad` and the profile starts empty.
    pub fn open(dir: impl Into<PathBuf>) -> Self {
        let dir = dir.into();
        let _ = std::fs::create_dir_all(&dir);
        let path = dir.join(FILE);
        let data = match std::fs::read(&path) {
            Ok(bytes) => serde_json::from_slice::<Data>(&bytes).unwrap_or_else(|e| {
                eprintln!("profile: {} does not parse ({e}); starting empty", path.display());
                let _ = std::fs::rename(&path, dir.join(format!("{FILE}.bad")));
                Data { version: VERSION, ..Default::default() }
            }),
            Err(_) => Data { version: VERSION, ..Default::default() },
        };
        Profile { dir: Some(dir), data, dirty: false, saved_at: Instant::now() }
    }

    /// The profile the command line asks for (see the module notes).
    pub fn from_cli(cli: &[String]) -> Self {
        if cli.iter().any(|a| a == "--no-fog-save") {
            return Self::in_memory();
        }
        if let Some(d) = crate::modes::value(cli, "fog-save-dir") {
            return Self::open(d);
        }
        if let Some(d) = std::env::var_os("EO_SAVE_DIR") {
            return Self::open(PathBuf::from(d));
        }
        match std::env::var_os("HOME") {
            Some(h) => Self::open(PathBuf::from(h).join("Library/Application Support/earthonline-fog-city")),
            None => Self::in_memory(),
        }
    }

    /// The folder for a feature's own files (none in memory).
    pub fn dir(&self) -> Option<&Path> {
        self.dir.as_deref()
    }

    /// A section, or its default when absent or of another shape.
    pub fn get<T: DeserializeOwned + Default>(&self, key: &str) -> T {
        self.data.sections.get(key).and_then(|v| serde_json::from_value(v.clone()).ok()).unwrap_or_default()
    }

    /// Replaces a section; the file is written on the next flush.
    pub fn put<T: Serialize>(&mut self, key: &str, v: &T) {
        if let Ok(v) = serde_json::to_value(v)
            && self.data.sections.get(key) != Some(&v)
        {
            self.data.sections.insert(key.to_string(), v);
            self.dirty = true;
        }
    }

    /// Writes the file now if something changed.
    pub fn flush(&mut self) {
        self.saved_at = Instant::now();
        if !self.dirty {
            return;
        }
        self.dirty = false;
        let Some(dir) = &self.dir else { return };
        let tmp = dir.join(format!("{FILE}.tmp"));
        let ok = serde_json::to_vec_pretty(&self.data).ok().and_then(|b| std::fs::write(&tmp, b).ok()).and_then(|_| std::fs::rename(&tmp, dir.join(FILE)).ok());
        if ok.is_none() {
            eprintln!("profile: could not write {}", dir.join(FILE).display());
        }
    }

    /// Once a frame: writes when something changed and [`FLUSH_S`] passed.
    pub fn tick(&mut self) {
        if self.dirty && self.saved_at.elapsed() >= Duration::from_secs_f64(FLUSH_S) {
            self.flush();
        }
    }
}

impl Drop for Profile {
    fn drop(&mut self) {
        self.flush();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[derive(serde::Serialize, serde::Deserialize, Default, Debug, PartialEq)]
    struct Bank {
        cents: i64,
    }

    #[test]
    fn a_section_survives_a_reopen_and_absent_reads_default() {
        let dir = std::env::temp_dir().join(format!("eo-profile-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        {
            let mut p = Profile::open(&dir);
            assert_eq!(p.get::<Bank>("bank"), Bank::default());
            p.put("bank", &Bank { cents: 1500 });
        }
        let p = Profile::open(&dir);
        assert_eq!(p.get::<Bank>("bank"), Bank { cents: 1500 });
        assert_eq!(p.get::<Vec<u32>>("missing"), Vec::<u32>::new());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_bad_file_is_kept_aside() {
        let dir = std::env::temp_dir().join(format!("eo-profile-bad-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join(FILE), b"{not json").unwrap();
        let p = Profile::open(&dir);
        assert_eq!(p.get::<Bank>("bank"), Bank::default());
        assert!(dir.join(format!("{FILE}.bad")).exists());
        drop(p);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
