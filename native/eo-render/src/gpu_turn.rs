//! GPU turns between processes, so benches can run side by side.
//!
//! Two benches drawing at once add 1.1 to 1.9 ms to each other's GPU frame (measured
//! 2026-12-08), so a machine shared by several sessions used to run them one whole run at a
//! time: a play-look bench held the GPU for 407 s, of which about 350 s was loading on the CPU,
//! and an A/B waited an hour in line. With `EO_GPU_GATE=<program>` (the local run wrapper sets
//! it on a performance run) processes take turns instead: `<program>` returns when it is this
//! process's turn, `<program> --release` hands the turn back. A process opening the GPU takes a
//! turn ([`crate::GpuContext::new`]); the bench defers that, loads, takes its turn for the
//! first frame and passes it on between paths ([`pass`]), after its work on the GPU has
//! finished, so no two turns overlap on the GPU. Unset: nothing changes.

use anyhow::{anyhow, Result};
use std::ffi::OsString;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Instant;

static DEFERRED: AtomicBool = AtomicBool::new(false);
static WAIT_MS: AtomicU64 = AtomicU64::new(0);
static HELD: Mutex<bool> = Mutex::new(false);

fn program() -> Option<OsString> {
    std::env::var_os("EO_GPU_GATE").filter(|p| !p.is_empty())
}

/// Opening the GPU takes no turn: the caller takes its turns itself ([`take`], [`pass`]).
pub fn defer() {
    DEFERRED.store(true, Ordering::Relaxed);
}

/// Called by `GpuContext::new` before it asks for an adapter.
pub(crate) fn on_open() -> Result<()> {
    if DEFERRED.load(Ordering::Relaxed) { Ok(()) } else { take() }
}

/// Wait for this process's turn on the GPU (at once without `EO_GPU_GATE`, or when held).
pub fn take() -> Result<()> {
    let mut held = HELD.lock().unwrap_or_else(|e| e.into_inner());
    if *held {
        return Ok(());
    }
    let Some(p) = program() else { return Ok(()) };
    // native/tools/bench_ab.py reads this line.
    eprintln!("gpu gate: asking for the GPU slot");
    let waited = run(&p, None)?;
    WAIT_MS.fetch_add((waited * 1e3) as u64, Ordering::Relaxed);
    eprintln!("gpu gate: {waited:.1} s waiting for the GPU slot");
    *held = true;
    Ok(())
}

/// Let the GPU finish this process's work, then hand the turn back.
pub fn release(device: &wgpu::Device) -> Result<()> {
    let mut held = HELD.lock().unwrap_or_else(|e| e.into_inner());
    let Some(p) = program().filter(|_| *held) else { return Ok(()) };
    device.poll(wgpu::PollType::wait_indefinitely()).map_err(|e| anyhow!("{e}"))?;
    run(&p, Some("--release"))?;
    *held = false;
    Ok(())
}

/// Between two pieces of measured work: let another process have a turn, then take the next.
pub fn pass(device: &wgpu::Device) -> Result<()> {
    release(device)?;
    take()
}

/// Milliseconds this process has waited for turns (0 without `EO_GPU_GATE`).
pub fn wait_ms() -> f64 {
    WAIT_MS.load(Ordering::Relaxed) as f64
}

/// Run the turn program; seconds it took.
fn run(program: &OsString, arg: Option<&str>) -> Result<f64> {
    let t = Instant::now();
    let mut c = std::process::Command::new(program);
    c.args(arg);
    let status = c.status().map_err(|e| anyhow!("EO_GPU_GATE {program:?}: {e}"))?;
    anyhow::ensure!(status.success(), "EO_GPU_GATE {program:?} {} failed ({status})", arg.unwrap_or("(take a turn)"));
    Ok(t.elapsed().as_secs_f64())
}

#[cfg(test)]
mod tests {
    use super::run;

    #[test]
    fn a_program_that_exits_0_gives_the_turn() {
        assert!(run(&"/usr/bin/true".into(), None).is_ok());
        assert!(run(&"/usr/bin/true".into(), Some("--release")).is_ok());
    }

    #[test]
    fn a_program_that_fails_or_is_missing_stops_the_run() {
        assert!(run(&"/usr/bin/false".into(), None).unwrap_err().to_string().contains("failed"));
        assert!(run(&"/nonexistent/gate".into(), None).is_err());
    }
}
