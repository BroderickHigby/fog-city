//! The switch census (plan steps EN12 and QA12): which command-line names
//! eo-app's parsers take, and which the play look turns on.
//!
//! `eo-app --switch-census IN.txt OUT.json` reads one candidate name per line
//! (written by `native/tools/switch_registry.py` from a scan of the sources)
//! and asks each parser about each name without opening a window:
//!
//! - `main`: the capture and bench parser (`parse_args_from`) with the name alone;
//! - `main_play_look`: the same parser with `--play-look` before it (some
//!   names are taken only with the play look);
//! - `play`: play's own parser (`--play`);
//! - `net`: the online parser (`--connect local`);
//! - `ui`: the interface's parser (`--ui`, stored settings not read).
//!
//! A verdict is `accepted`, `unknown` (the parser's "unknown argument"
//! error), or `error` (taken, but it wanted a value or failed a later check;
//! the message is kept). The output also lists the play look's switch pairs
//! and whether each is on when neither form is given.
//!
//! `--switch-report` (off unless given) prints one `switch report:` line at
//! start: the switches given, and how many of them the tracked registry
//! (`native/tools/registry/switches.json`) holds. A capture with it on shows
//! the registry was reached.

use anyhow::{Context, Result};
use serde_json::{Value, json};

/// The registry file the build carries, as `switch_registry.py` wrote it.
const REGISTRY_JSON: &str = include_str!("../../tools/registry/switches.json");

/// A parser's answer about one name.
pub fn verdict(r: Result<()>) -> Value {
    match r {
        Ok(()) => json!({"verdict": "accepted"}),
        Err(e) => {
            let msg = format!("{e:#}");
            if msg.contains("unknown argument") {
                json!({"verdict": "unknown"})
            } else {
                json!({"verdict": "error", "message": msg})
            }
        }
    }
}

/// Names a parser must never be asked about: they end the process.
fn skipped(name: &str) -> bool {
    matches!(name, "--help" | "-h" | "--version" | "--list-test-clips")
}

/// The census of `names` over every parser, and the play look's defaults.
pub fn census(names: &[String]) -> Value {
    let mut rows = Vec::new();
    for name in names {
        if skipped(name) {
            rows.push(json!({"name": name, "skipped": "ends the process"}));
            continue;
        }
        let main = verdict(crate::census_parse_main(&[name.clone()]));
        let main_pl = verdict(crate::census_parse_main(&["--play-look".to_string(), name.clone()]));
        let play = verdict(crate::play::census_parse(name));
        let net = verdict(crate::net::census_parse(name));
        let ui = verdict(crate::ui::census_parse(name));
        rows.push(json!({"name": name, "main": main, "main_play_look": main_pl, "play": play, "net": net, "ui": ui}));
    }
    let play_look: Vec<Value> = crate::play::play_look_default_table()
        .into_iter()
        .map(|(on, off, d)| json!({"on": on, "off": off, "on_in_play_look": d}))
        .collect();
    json!({"names": rows, "play_look_defaults": play_look})
}

/// `--switch-census IN OUT`: the census of the names in IN, written to OUT.
pub fn run(args: &[String]) -> Result<()> {
    let i = args.iter().position(|a| a == "--switch-census").context("--switch-census IN OUT")?;
    let input = args.get(i + 1).context("--switch-census IN OUT: no IN")?;
    let output = args.get(i + 2).context("--switch-census IN OUT: no OUT")?;
    let text = std::fs::read_to_string(input).with_context(|| format!("read {input}"))?;
    let names: Vec<String> = text.lines().map(str::trim).filter(|l| l.starts_with('-')).map(String::from).collect();
    let out = census(&names);
    std::fs::write(output, serde_json::to_string_pretty(&out)?).with_context(|| format!("write {output}"))?;
    eprintln!("switch census: {} names asked; written to {output}", names.len());
    Ok(())
}

/// The registry's switch names (every form it lists).
pub fn registry_names() -> Vec<String> {
    let v: Value = serde_json::from_str(REGISTRY_JSON).unwrap_or(Value::Null);
    let mut names = Vec::new();
    if let Some(feats) = v.get("switches").and_then(Value::as_array) {
        for f in feats {
            for key in ["on", "off"] {
                if let Some(n) = f.get(key).and_then(Value::as_str) {
                    names.push(n.to_string());
                }
            }
        }
    }
    names.sort();
    names.dedup();
    names
}

/// The `switch report:` line for the given command line (the program name left out).
pub fn report_line(raw: &[String]) -> String {
    let reg = registry_names();
    let given: Vec<&String> = raw.iter().filter(|a| a.starts_with("--") && *a != "--switch-report").collect();
    let missing: Vec<&str> = given.iter().filter(|a| reg.binary_search(a).is_err()).map(|a| a.as_str()).collect();
    format!(
        "switch report: registry {} names; given {}; registered {}; unregistered {}{}",
        reg.len(),
        given.len(),
        given.len() - missing.len(),
        missing.len(),
        if missing.is_empty() { String::new() } else { format!(" [{}]", missing.join(" ")) },
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn switch_census_knows_a_real_switch_and_refuses_a_made_up_one() {
        let out = census(&["--play-look".to_string(), "--qa-planted-no-such-switch".to_string()]);
        let rows = out["names"].as_array().unwrap();
        assert_eq!(rows[0]["main"]["verdict"], "accepted", "{out}");
        assert_eq!(rows[1]["main"]["verdict"], "unknown", "{out}");
        assert_eq!(rows[1]["play"]["verdict"], "unknown", "{out}");
        assert!(!out["play_look_defaults"].as_array().unwrap().is_empty());
    }

    #[test]
    fn switch_census_registry_holds_the_play_look() {
        let reg = registry_names();
        assert!(reg.len() > 100, "{} names", reg.len());
        assert!(reg.binary_search(&"--play-look".to_string()).is_ok());
        let line = report_line(&["--play-look".to_string(), "--qa-planted-no-such-switch".to_string()]);
        assert!(line.contains("registered 1; unregistered 1"), "{line}");
    }
}
