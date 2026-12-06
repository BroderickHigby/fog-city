//! The postcard gate: eight fixed views of San Francisco's landmarks, taken
//! offscreen at the hyper tier with `--shots` (fixed hour, date, sky, weather,
//! water and cloud clocks, and the traffic's seeded warm-up), checked against
//! stored baselines and limits. `native/scripts/city-evals.sh` runs it after
//! the city survey; `--update-baselines` there regenerates the baselines.
//!
//! The run is switched on by the environment (the script sets it), so the
//! shots run needs no switch of its own: `EO_POSTCARD_GATE=<gate.json>` turns
//! the gate on, `EO_POSTCARD_UPDATE=1` writes the baselines instead of
//! comparing them. Four evals come out, one line each:
//!
//! * `postcard_images`: each still, box-filtered down to the baseline's size,
//!   against its baseline: the mean SSIM of the luma (8 px windows, 4 px
//!   apart), the lowest mean SSIM of a 4 x 4 grid of tiles (a change in one
//!   part of the frame, such as one landmark), and the mean absolute
//!   difference of the RGB channels (8-bit levels; a change of colour or
//!   exposure). A view that fails writes `<name>.diff.png` beside its still:
//!   baseline, new, difference times four, left to right.
//! * `postcard_geometry`: the city's triangles and objects (indirect draw
//!   commands) drawn for each view, read from the renderer's cull counters
//!   on one frame after the still, against the baseline's count plus the
//!   gate's margin.
//! * `load_time`: process start to the first postcard's view settled (the
//!   world loaded, the renderer built, every tile, model, kit pack and prop
//!   that view wants resident, the traffic placed) and drawn.
//! * `memory`: over the eight-stop tour (the views in their file order,
//!   across the city), the peak resident memory, the peak physical footprint
//!   (on macOS it also holds the GPU's private allocations on unified
//!   memory) and the peak GPU memory the renderer allocated (its buffers and
//!   textures, the props and the agents).
//!
//! These are regression signals. They say a frame changed, not that it got
//! better or worse; they cannot approve a quality bar (Docs/VISUAL_QUALITY_GATE.md).

use super::shots::Io;
use super::write_png;
use anyhow::{Context, Result, anyhow};
use eo_render::camera::Camera;
use eo_render::wgpu;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::Instant;

/// The gate file (its presence turns the gate on).
pub const ENV_GATE: &str = "EO_POSTCARD_GATE";
/// `1`: write the baselines from this run instead of comparing.
pub const ENV_UPDATE: &str = "EO_POSTCARD_UPDATE";
/// SSIM's window and its step (pixels of the baseline-sized image).
const WIN: usize = 8;
const STEP: usize = 4;

static PROCESS_START: OnceLock<Instant> = OnceLock::new();
static FIXED_TAA_FRAMES: OnceLock<usize> = OnceLock::new();

/// With the gate on, the converging frames every still is written after.
/// The image a frame shows depends on its frame index (the TAA jitter and the
/// frame-seeded noise run on a 16384-frame phase), and the convergence rule's
/// stop (72, 88, 128 frames...) moved with the frame-to-frame noise, which a
/// loaded machine raised: two runs of one build wrote different frames, and a
/// tower's glass reflection changed between them. A fixed count writes the
/// same frame index every run.
pub fn fixed_taa_frames() -> Option<usize> {
    FIXED_TAA_FRAMES.get().copied()
}

/// The bench's process start (the load time is counted from it).
pub fn mark_start(t: Instant) {
    let _ = PROCESS_START.set(t);
}

/// Milliseconds since the process started (None before `mark_start`).
pub fn since_start_ms() -> Option<f64> {
    PROCESS_START.get().map(|t| t.elapsed().as_secs_f64() * 1e3)
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ImageRule {
    /// The baselines' size: the still box-filtered down to it.
    pub width: u32,
    pub height: u32,
    pub min_ssim: f64,
    pub min_tile_ssim: f64,
    pub max_mean_delta: f64,
    /// Every postcard is written after exactly this many converging frames
    /// (`fixed_taa_frames`); None: the shots' own convergence rule decides.
    #[serde(default)]
    pub taa_frames: Option<usize>,
    #[serde(default)]
    pub why: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct GeometryRule {
    /// A view fails over its baseline count times (1 + margin).
    pub margin: f64,
    #[serde(default)]
    pub why: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct LoadRule {
    pub limit_ms: f64,
    #[serde(default)]
    pub measured_ms: Vec<f64>,
    #[serde(default)]
    pub why: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct MemoryRule {
    pub limit_peak_resident_bytes: u64,
    pub limit_peak_footprint_bytes: u64,
    pub limit_gpu_bytes: u64,
    #[serde(default)]
    pub measured: Value,
    #[serde(default)]
    pub why: String,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct ViewBase {
    /// The baseline PNG, beside the gate file.
    pub png: String,
    pub sha256: String,
    pub triangles: u64,
    pub objects: u64,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct Baselines {
    /// How the baselines were made: build, command line, size, quality.
    #[serde(default)]
    pub recorded: Value,
    /// The optional people assets were drawn (they change the stills).
    #[serde(default)]
    pub people_drawable: bool,
    #[serde(default)]
    pub adapter: String,
    #[serde(default)]
    pub views: BTreeMap<String, ViewBase>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct GateFile {
    #[serde(default)]
    pub note: String,
    #[serde(default)]
    pub regenerate: String,
    pub image: ImageRule,
    pub geometry: GeometryRule,
    pub load: LoadRule,
    pub memory: MemoryRule,
    #[serde(default)]
    pub baselines: Baselines,
}

/// One view as this run drew it.
struct Sample {
    name: String,
    png: PathBuf,
    triangles: u64,
    objects: u64,
    settled: bool,
    settled_at_ms: Option<f64>,
}

/// The gate over one shots run.
pub struct Gate {
    path: PathBuf,
    file: GateFile,
    update: bool,
    samples: Vec<Sample>,
    peak_footprint: u64,
    peak_gpu: u64,
}

impl Gate {
    /// The gate when `EO_POSTCARD_GATE` names a gate file.
    pub fn from_env() -> Result<Option<Gate>> {
        let Some(path) = std::env::var_os(ENV_GATE).filter(|p| !p.is_empty()) else { return Ok(None) };
        let path = PathBuf::from(path);
        let file: GateFile = serde_json::from_slice(&std::fs::read(&path).with_context(|| format!("the postcard gate file {}", path.display()))?)
            .with_context(|| format!("the postcard gate file {}", path.display()))?;
        let update = std::env::var(ENV_UPDATE).is_ok_and(|v| v == "1");
        if let Some(n) = file.image.taa_frames {
            let _ = FIXED_TAA_FRAMES.set(n);
        }
        Ok(Some(Gate { path, file, update, samples: vec![], peak_footprint: 0, peak_gpu: 0 }))
    }

    /// After a shot is written: its counters, and the tour's memory so far.
    pub fn sample(&mut self, io: &Io, cam: &Camera, name: &str, png: &Path, manifest: &Value) -> Result<()> {
        let w = counters(io, cam)?;
        let word = |k: usize| u64::from(w[k]);
        let class = eo_render::CLASS_WORD as usize;
        let objects = word(0) + word(1) + word(10) + (0..6).map(|k| word(class + k)).sum::<u64>();
        let triangles = word(2);
        self.peak_footprint = self.peak_footprint.max(super::process_memory().2);
        self.peak_gpu = self.peak_gpu.max(gpu_bytes(io));
        let settled = manifest["settle"]["settled"] == json!(true);
        let settled_at_ms = manifest["settled_at_process_ms"].as_f64();
        println!("postcard {name}: {triangles} triangles, {objects} objects drawn; settled {settled}");
        self.samples.push(Sample { name: name.into(), png: png.to_path_buf(), triangles, objects, settled, settled_at_ms });
        Ok(())
    }

    /// The verdicts (or the new baselines), one line each; true when every eval passed.
    pub fn finish(mut self, io: &Io, dir: &Path) -> Result<bool> {
        let (_, peak_resident, _) = super::process_memory();
        let base_dir = self.path.parent().map(Path::to_path_buf).unwrap_or_default();
        let people = io.agents.lib.as_ref().is_some_and(|l| !l.meta.people_models.is_empty());
        let adapter = io.ctx.info.name.clone();
        let mut lines = vec![];
        let mut ok = true;
        let mut report = serde_json::Map::new();
        if self.update {
            self.write_baselines(io, &base_dir, people, &adapter)?;
            lines.push(format!("EVAL postcard_images: UPDATED ({} baselines written to {})", self.samples.len(), base_dir.display()));
            lines.push(format!("EVAL postcard_geometry: UPDATED ({} views' counts recorded in {})", self.samples.len(), self.path.display()));
        } else {
            let (l, pass, r) = self.judge_images(&base_dir, dir, people)?;
            lines.extend(l);
            ok &= pass;
            report.insert("images".into(), r);
            let (l, pass, r) = self.judge_geometry();
            lines.extend(l);
            ok &= pass;
            report.insert("geometry".into(), r);
        }
        let (l, pass, r) = self.judge_load(io);
        lines.push(l);
        ok &= pass;
        report.insert("load".into(), r);
        let (l, pass, r) = self.judge_memory(peak_resident);
        lines.push(l);
        ok &= pass;
        report.insert("memory".into(), r);
        report.insert("evals".into(), json!(lines.iter().filter(|l| l.starts_with("EVAL ")).collect::<Vec<_>>()));
        std::fs::write(dir.join("postcard-gate.json"), serde_json::to_string_pretty(&Value::Object(report))? + "\n")?;
        for l in &lines {
            println!("{l}");
        }
        Ok(ok)
    }

    fn write_baselines(&mut self, io: &Io, base_dir: &Path, people: bool, adapter: &str) -> Result<()> {
        let (bw, bh) = (self.file.image.width, self.file.image.height);
        let mut views = BTreeMap::new();
        for s in &self.samples {
            let (w, h, rgba) = read_png(&s.png)?;
            let small = downscale(&rgba, w, h, bw, bh);
            let file = format!("{}.png", s.name);
            let path = base_dir.join(&file);
            write_png(&path, bw, bh, &small)?;
            let sha256 = eo_assets::glb::sha256_hex(&std::fs::read(&path)?);
            views.insert(s.name.clone(), ViewBase { png: file, sha256, triangles: s.triangles, objects: s.objects });
        }
        let recorded = json!({
            "build": super::shots::build_json(&io.world.paths.repo_root),
            "command_line": std::env::args().collect::<Vec<_>>(),
            "width": io.color.width(), "height": io.color.height(), "quality": io.args.quality.name(),
        });
        self.file.baselines = Baselines { recorded, people_drawable: people, adapter: adapter.into(), views };
        std::fs::write(&self.path, serde_json::to_string_pretty(&self.file)? + "\n")?;
        Ok(())
    }

    fn judge_images(&self, base_dir: &Path, dir: &Path, people: bool) -> Result<(Vec<String>, bool, Value)> {
        let r = &self.file.image;
        let b = &self.file.baselines;
        let mut lines = vec![];
        let mut fails = vec![];
        let mut out = vec![];
        let assets_differ = b.people_drawable != people;
        for s in &self.samples {
            let mut why = vec![];
            let mut m = json!({ "view": s.name });
            match b.views.get(&s.name) {
                None => why.push("no baseline for this view".to_string()),
                Some(v) => {
                    let path = base_dir.join(&v.png);
                    match std::fs::read(&path) {
                        Err(e) => why.push(format!("baseline {} unreadable: {e}", path.display())),
                        Ok(bytes) if eo_assets::glb::sha256_hex(&bytes) != v.sha256 => why.push(format!("baseline {} does not match its recorded SHA-256", path.display())),
                        Ok(_) => {
                            let (bw, bh, base) = read_png(&path)?;
                            let (w, h, rgba) = read_png(&s.png)?;
                            let new = downscale(&rgba, w, h, bw, bh);
                            let c = compare(&base, &new, bw as usize, bh as usize);
                            m = json!({ "view": s.name, "ssim": c.ssim, "min_tile_ssim": c.min_tile, "mean_delta": c.mean_delta });
                            if c.ssim < r.min_ssim {
                                why.push(format!("SSIM {:.4} < {}", c.ssim, r.min_ssim));
                            }
                            if c.min_tile < r.min_tile_ssim {
                                why.push(format!("tile SSIM {:.4} < {}", c.min_tile, r.min_tile_ssim));
                            }
                            if c.mean_delta > r.max_mean_delta {
                                why.push(format!("mean delta {:.2} > {}", c.mean_delta, r.max_mean_delta));
                            }
                            let verdict = if why.is_empty() { "PASS" } else { "FAIL" };
                            lines.push(format!("  postcard {}: {verdict} SSIM {:.4}, tile SSIM {:.4}, mean delta {:.2}", s.name, c.ssim, c.min_tile, c.mean_delta));
                            if !why.is_empty() {
                                let diff = dir.join(format!("{}.diff.png", s.name));
                                let (dw, dh, img) = side_by_side(&base, &new, bw as usize, bh as usize);
                                write_png(&diff, dw, dh, &img)?;
                                lines.push(format!("  postcard {}: diff {}", s.name, diff.display()));
                                m["diff"] = json!(diff.display().to_string());
                            }
                        }
                    }
                }
            }
            if !why.is_empty() {
                if b.views.get(&s.name).is_none_or(|_| m.get("ssim").is_none()) {
                    lines.push(format!("  postcard {}: FAIL {}", s.name, why.join("; ")));
                }
                fails.push(format!("{} ({})", s.name, why.join("; ")));
            }
            m["why"] = json!(why);
            out.push(m);
        }
        let missing: Vec<&String> = b.views.keys().filter(|k| !self.samples.iter().any(|s| &s.name == *k)).collect();
        let pass = fails.is_empty() && !self.samples.is_empty();
        let mut note = String::new();
        if assets_differ {
            note = format!("; the optional people assets are {} but were {} for the baselines (python3 scripts/setup-assets.py, or regenerate)", if people { "drawn" } else { "absent" }, if b.people_drawable { "drawn" } else { "absent" });
        }
        if !missing.is_empty() {
            note.push_str(&format!("; not shot this run: {}", missing.iter().map(|s| s.as_str()).collect::<Vec<_>>().join(", ")));
        }
        let head = format!(
            "EVAL postcard_images: {} ({} of {} views differ{note}; threshold: SSIM >= {}, every 4 x 4 tile's SSIM >= {}, mean RGB delta <= {} levels, at {} x {})",
            if pass { "PASS" } else { "FAIL" }, fails.len(), self.samples.len(), r.min_ssim, r.min_tile_ssim, r.max_mean_delta, r.width, r.height
        );
        lines.insert(0, head);
        Ok((lines, pass, json!({ "views": out, "failed": fails })))
    }

    fn judge_geometry(&self) -> (Vec<String>, bool, Value) {
        let margin = self.file.geometry.margin;
        let mut lines = vec![];
        let mut fails = vec![];
        let mut out = vec![];
        for s in &self.samples {
            let Some(v) = self.file.baselines.views.get(&s.name) else {
                fails.push(format!("{} (no baseline count)", s.name));
                continue;
            };
            let tri_limit = limit(v.triangles, margin);
            let obj_limit = limit(v.objects, margin);
            let mut why = vec![];
            if s.triangles > tri_limit {
                why.push(format!("{} triangles > {tri_limit}", s.triangles));
            }
            if s.objects > obj_limit {
                why.push(format!("{} objects > {obj_limit}", s.objects));
            }
            lines.push(format!(
                "  postcard {}: {} triangles {} (baseline {}, limit {tri_limit}), objects {} (baseline {}, limit {obj_limit})",
                s.name, if why.is_empty() { "PASS" } else { "FAIL" }, s.triangles, v.triangles, s.objects, v.objects
            ));
            if !why.is_empty() {
                fails.push(format!("{} ({})", s.name, why.join("; ")));
            }
            out.push(json!({ "view": s.name, "triangles": s.triangles, "triangle_limit": tri_limit, "objects": s.objects, "object_limit": obj_limit, "why": why }));
        }
        let pass = fails.is_empty() && !self.samples.is_empty();
        lines.insert(0, format!(
            "EVAL postcard_geometry: {} ({} of {} views over; threshold: the city's triangles and objects drawn per view <= the baseline's x {:.2})",
            if pass { "PASS" } else { "FAIL" }, fails.len(), self.samples.len(), 1.0 + margin
        ));
        (lines, pass, json!({ "views": out, "failed": fails }))
    }

    fn judge_load(&self, io: &Io) -> (String, bool, Value) {
        let limit_ms = self.file.load.limit_ms;
        let cooked = io.models.kit.as_ref().map_or(0, |k| k.stats.packs_cooked) + io.models.stats.cooked;
        let first = self.samples.first();
        let at = first.and_then(|s| s.settled_at_ms);
        let settled = first.is_some_and(|s| s.settled);
        let (verdict, pass, what) = match at {
            None => ("FAIL", false, "the first view's settle time was not recorded".to_string()),
            Some(_) if !settled => ("FAIL", false, format!("the first view ({}) did not settle", first.map_or("", |s| s.name.as_str()))),
            Some(ms) if cooked > 0 && ms > limit_ms => ("SKIP", true, format!("{:.1} s, but the cache was cold ({cooked} kit packs or models cooked this run): run again for a timing", ms / 1e3)),
            Some(ms) if ms > limit_ms => ("FAIL", false, format!("{:.1} s to the first postcard ({}) settled", ms / 1e3, first.map_or("", |s| s.name.as_str()))),
            Some(ms) => ("PASS", true, format!("{:.1} s to the first postcard ({}) settled", ms / 1e3, first.map_or("", |s| s.name.as_str()))),
        };
        (
            format!("EVAL load_time: {verdict} ({what}; threshold: process start to the first postcard view settled and drawn <= {:.1} s)", limit_ms / 1e3),
            pass,
            json!({ "first_view_settled_ms": at, "settled": settled, "cooked_this_run": cooked, "limit_ms": limit_ms, "verdict": verdict }),
        )
    }

    fn judge_memory(&self, peak_resident: u64) -> (String, bool, Value) {
        let m = &self.file.memory;
        let gb = |b: u64| b as f64 / 1e9;
        let mut why = vec![];
        let read = peak_resident > 0 && self.peak_footprint > 0;
        if peak_resident > m.limit_peak_resident_bytes {
            why.push(format!("peak resident {:.2} GB > {:.2}", gb(peak_resident), gb(m.limit_peak_resident_bytes)));
        }
        if self.peak_footprint > m.limit_peak_footprint_bytes {
            why.push(format!("peak footprint {:.2} GB > {:.2}", gb(self.peak_footprint), gb(m.limit_peak_footprint_bytes)));
        }
        if self.peak_gpu > m.limit_gpu_bytes {
            why.push(format!("renderer GPU memory {:.2} GB > {:.2}", gb(self.peak_gpu), gb(m.limit_gpu_bytes)));
        }
        let verdict = if !why.is_empty() { "FAIL" } else if !read { "SKIP" } else { "PASS" };
        let what = if why.is_empty() {
            format!("peak resident {:.2} GB, peak footprint {:.2} GB, renderer GPU memory {:.2} GB over the {}-stop tour{}", gb(peak_resident), gb(self.peak_footprint), gb(self.peak_gpu), self.samples.len(), if read { "" } else { "; process memory is not read on this OS" })
        } else {
            why.join("; ")
        };
        (
            format!(
                "EVAL memory: {verdict} ({what}; threshold: peak resident <= {:.2} GB, peak footprint <= {:.2} GB, renderer GPU memory <= {:.2} GB)",
                gb(m.limit_peak_resident_bytes), gb(m.limit_peak_footprint_bytes), gb(m.limit_gpu_bytes)
            ),
            why.is_empty(),
            json!({ "peak_resident_bytes": peak_resident, "peak_footprint_bytes": self.peak_footprint, "peak_renderer_gpu_bytes": self.peak_gpu, "verdict": verdict }),
        )
    }
}

/// A baseline count plus the margin, rounded up.
fn limit(base: u64, margin: f64) -> u64 {
    (base as f64 * (1.0 + margin)).ceil() as u64
}

/// The GPU memory the renderer allocated: its own buffers and textures, the props' and the agents'.
fn gpu_bytes(io: &Io) -> u64 {
    io.renderer.bytes.total() + io.renderer.props.get().map_or(0, |p| p.bytes) + io.renderer.agents.get().map_or(0, |a| a.bytes)
}

/// One more frame at `cam`, its cull counters read back (eo-render `COUNTER_WORDS`).
fn counters(io: &Io, cam: &Camera) -> Result<Vec<u32>> {
    let size = (eo_render::COUNTER_WORDS * 4) as u64;
    let buf = io.ctx.device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("postcard-counters"),
        size,
        usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });
    io.renderer.update(&io.ctx.queue, cam);
    let mut enc = io.ctx.device.create_command_encoder(&Default::default());
    io.renderer.encode(&mut enc, io.attach, io.resolve, &io.targets.depth, None);
    enc.copy_buffer_to_buffer(io.renderer.counter_buffer(), 0, &buf, 0, size);
    eo_render::pace::submit(&io.ctx.queue, [enc.finish()]);
    let w = eo_render::scene::cast_u32(&eo_render::read_mapped(io.ctx, &buf)?);
    anyhow::ensure!(w.len() >= eo_render::COUNTER_WORDS, "the counter readback is short");
    Ok(w)
}

/// A PNG as tightly packed RGBA8.
fn read_png(path: &Path) -> Result<(u32, u32, Vec<u8>)> {
    let file = std::fs::File::open(path).with_context(|| format!("open {}", path.display()))?;
    let mut dec = png::Decoder::new(std::io::BufReader::new(file));
    dec.set_transformations(png::Transformations::EXPAND);
    let mut reader = dec.read_info()?;
    let mut buf = vec![0; reader.output_buffer_size().ok_or_else(|| anyhow!("{}: no size", path.display()))?];
    let info = reader.next_frame(&mut buf)?;
    let ch = info.color_type.samples();
    let (w, h) = (info.width, info.height);
    let mut rgba = Vec::with_capacity((w * h * 4) as usize);
    for px in buf[..(w * h) as usize * ch].chunks_exact(ch) {
        match ch {
            1 | 2 => rgba.extend_from_slice(&[px[0], px[0], px[0], 255]),
            _ => rgba.extend_from_slice(&[px[0], px[1], px[2], if ch == 4 { px[3] } else { 255 }]),
        }
    }
    Ok((w, h, rgba))
}

/// RGBA8 box-filtered from `w` x `h` down to `ow` x `oh` (each output pixel the mean of its source rectangle).
pub fn downscale(rgba: &[u8], w: u32, h: u32, ow: u32, oh: u32) -> Vec<u8> {
    let (w, h, ow, oh) = (w as usize, h as usize, ow as usize, oh as usize);
    let mut out = vec![255u8; ow * oh * 4];
    for oy in 0..oh {
        let (y0, y1) = (oy * h / oh, ((oy + 1) * h / oh).max(oy * h / oh + 1));
        for ox in 0..ow {
            let (x0, x1) = (ox * w / ow, ((ox + 1) * w / ow).max(ox * w / ow + 1));
            let mut sum = [0u64; 3];
            for y in y0..y1 {
                for x in x0..x1 {
                    let i = (y * w + x) * 4;
                    for c in 0..3 {
                        sum[c] += u64::from(rgba[i + c]);
                    }
                }
            }
            let n = ((y1 - y0) * (x1 - x0)) as u64;
            let o = (oy * ow + ox) * 4;
            for c in 0..3 {
                out[o + c] = ((sum[c] + n / 2) / n) as u8;
            }
        }
    }
    out
}

/// How two same-sized RGBA8 images differ.
#[derive(Clone, Copy, Debug)]
pub struct Comparison {
    /// Mean SSIM of the luma over every window.
    pub ssim: f64,
    /// The lowest mean SSIM of the 4 x 4 grid's tiles.
    pub min_tile: f64,
    /// Mean absolute difference of the RGB channels (8-bit levels).
    pub mean_delta: f64,
}

fn luma(rgba: &[u8]) -> Vec<f64> {
    rgba.chunks_exact(4).map(|p| 0.299 * f64::from(p[0]) + 0.587 * f64::from(p[1]) + 0.114 * f64::from(p[2])).collect()
}

pub fn compare(a: &[u8], b: &[u8], w: usize, h: usize) -> Comparison {
    let (la, lb) = (luma(a), luma(b));
    let (c1, c2) = ((0.01f64 * 255.0).powi(2), (0.03f64 * 255.0).powi(2));
    let mut tiles = [(0.0f64, 0usize); 16];
    let (mut sum, mut n) = (0.0, 0usize);
    let mut y = 0;
    while y + WIN <= h {
        let mut x = 0;
        while x + WIN <= w {
            let (mut ma, mut mb) = (0.0, 0.0);
            for j in 0..WIN {
                for i in 0..WIN {
                    let k = (y + j) * w + x + i;
                    ma += la[k];
                    mb += lb[k];
                }
            }
            let nn = (WIN * WIN) as f64;
            ma /= nn;
            mb /= nn;
            let (mut va, mut vb, mut cov) = (0.0, 0.0, 0.0);
            for j in 0..WIN {
                for i in 0..WIN {
                    let k = (y + j) * w + x + i;
                    let (da, db) = (la[k] - ma, lb[k] - mb);
                    va += da * da;
                    vb += db * db;
                    cov += da * db;
                }
            }
            va /= nn - 1.0;
            vb /= nn - 1.0;
            cov /= nn - 1.0;
            let s = ((2.0 * ma * mb + c1) * (2.0 * cov + c2)) / ((ma * ma + mb * mb + c1) * (va + vb + c2));
            sum += s;
            n += 1;
            let t = (((y + WIN / 2) * 4 / h).min(3)) * 4 + ((x + WIN / 2) * 4 / w).min(3);
            tiles[t].0 += s;
            tiles[t].1 += 1;
            x += STEP;
        }
        y += STEP;
    }
    let min_tile = tiles.iter().filter(|t| t.1 > 0).map(|t| t.0 / t.1 as f64).fold(1.0f64, f64::min);
    let mut d = 0u64;
    for (pa, pb) in a.chunks_exact(4).zip(b.chunks_exact(4)) {
        for c in 0..3 {
            d += u64::from(pa[c].abs_diff(pb[c]));
        }
    }
    Comparison { ssim: if n > 0 { sum / n as f64 } else { 1.0 }, min_tile, mean_delta: d as f64 / (w * h * 3).max(1) as f64 }
}

/// Baseline, new and their difference (times four, in red over the new frame darkened), side by side at twice the size.
pub fn side_by_side(base: &[u8], new: &[u8], w: usize, h: usize) -> (u32, u32, Vec<u8>) {
    let (sw, sh) = (w * 2, h * 2);
    let ow = sw * 3;
    let mut img = vec![255u8; ow * sh * 4];
    for y in 0..sh {
        for x in 0..sw {
            let i = ((y / 2) * w + x / 2) * 4;
            let d: u32 = (0..3).map(|c| u32::from(base[i + c].abs_diff(new[i + c]))).max().unwrap_or(0);
            let heat = (d * 4).min(255) as u8;
            let dim = |v: u8| (u32::from(v) / 4) as u8;
            let diff = [heat.max(dim(new[i])), dim(new[i + 1]), dim(new[i + 2])];
            for (panel, px) in [[base[i], base[i + 1], base[i + 2]], [new[i], new[i + 1], new[i + 2]], diff].iter().enumerate() {
                let o = (y * ow + panel * sw + x) * 4;
                img[o..o + 3].copy_from_slice(px);
            }
        }
    }
    (ow as u32, sh as u32, img)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn noise(w: usize, h: usize, seed: u32) -> Vec<u8> {
        let mut s = seed;
        let mut v = Vec::with_capacity(w * h * 4);
        for _ in 0..w * h {
            s = s.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            let g = (s >> 24) as u8;
            v.extend_from_slice(&[g, g / 2, 255 - g, 255]);
        }
        v
    }

    #[test]
    fn identical_images_compare_as_one() {
        let a = noise(64, 36, 1);
        let c = compare(&a, &a, 64, 36);
        assert!((c.ssim - 1.0).abs() < 1e-12 && (c.min_tile - 1.0).abs() < 1e-12 && c.mean_delta == 0.0, "{c:?}");
    }

    #[test]
    fn a_changed_corner_fails_its_tile_not_the_mean() {
        let (w, h) = (64, 36);
        let a = noise(w, h, 1);
        let mut b = a.clone();
        // the top-left tile (16 x 9) replaced by other noise
        let other = noise(w, h, 7);
        for y in 0..9 {
            for x in 0..16 {
                let i = (y * w + x) * 4;
                b[i..i + 4].copy_from_slice(&other[i..i + 4]);
            }
        }
        let c = compare(&a, &b, w, h);
        assert!(c.min_tile < 0.5, "{c:?}");
        assert!(c.ssim > c.min_tile + 0.2, "{c:?}");
    }

    #[test]
    fn a_shifted_image_loses_ssim() {
        let (w, h) = (64, 36);
        let a = noise(w, h, 3);
        let mut b = a.clone();
        b.rotate_left(4 * 3); // three pixels to the left
        assert!(compare(&a, &b, w, h).ssim < 0.5);
    }

    #[test]
    fn downscale_averages_each_block() {
        // 4 x 2 -> 2 x 1: each output pixel the mean of a 2 x 2 block.
        let px = |v: u8| [v, v, v, 255];
        let src: Vec<u8> = [px(0), px(10), px(100), px(200), px(20), px(30), px(100), px(0)].concat();
        let out = downscale(&src, 4, 2, 2, 1);
        assert_eq!(&out[0..4], &[15, 15, 15, 255]);
        assert_eq!(&out[4..8], &[100, 100, 100, 255]);
    }

    #[test]
    fn side_by_side_is_three_panels_at_twice_the_size() {
        let a = noise(8, 4, 1);
        let (w, h, img) = side_by_side(&a, &a, 8, 4);
        assert_eq!((w, h), (48, 8));
        assert_eq!(img.len(), 48 * 8 * 4);
    }

    #[test]
    fn a_limit_is_the_baseline_plus_its_margin_rounded_up() {
        assert_eq!(limit(1000, 0.25), 1250);
        assert_eq!(limit(3, 0.1), 4);
    }

    #[test]
    fn the_tracked_gate_file_parses_and_names_every_postcard() {
        let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("data/postcards");
        let gate: GateFile = serde_json::from_slice(&std::fs::read(dir.join("gate.json")).unwrap()).unwrap();
        let shots = super::super::shots::load_specs(&dir.join("postcards.shots.json")).unwrap();
        assert_eq!(shots.len(), 8);
        for s in &shots {
            assert!(s.hour.is_some() && s.weather.is_some() && s.sky.is_some() && s.day.is_some(), "{}: a postcard fixes its hour, date, sky and weather", s.name);
            let v = gate.baselines.views.get(&s.name).unwrap_or_else(|| panic!("{}: no baseline", s.name));
            let png = std::fs::read(dir.join(&v.png)).unwrap();
            assert_eq!(eo_assets::glb::sha256_hex(&png), v.sha256, "{}: the baseline does not match its digest", s.name);
            assert!(v.triangles > 0 && v.objects > 0, "{}", s.name);
        }
        assert!(gate.image.min_ssim < 1.0 && gate.image.min_tile_ssim <= gate.image.min_ssim && gate.load.limit_ms > 0.0);
        // a fixed frame count on the shots' step (8) between their least and most frames (48, 320)
        assert!(gate.image.taa_frames.is_some_and(|n| n % 8 == 0 && (48..=320).contains(&n)), "the gate writes every still at a fixed frame");
    }
}
