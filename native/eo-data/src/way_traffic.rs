//! Each drivable way's direction of travel and lanes per direction, from a
//! pinned OpenStreetMap snapshot: `data/sf-way-traffic.json.gz`, built by
//! `scripts/world-data/build-sf-way-traffic.py` (provenance and rules in
//! `data/sf-way-traffic.NOTICE.txt` and the builder's header).
//!
//! The packed city (`sf-city.json.gz`) and the drawn streets (eo-street
//! `street-city.json.gz`) came from an exporter that is no longer in the
//! repository, and both carry the same 292 ways in the wrong direction
//! against the snapshot (one-way streets packed two-way, two-way streets
//! packed one-way, one-way streets packed against their direction). The
//! simulation (`SimSource::load`, eo-sim `native::load`) and the drawn streets
//! (eo-street `StreetCity::load`) read direction and lanes from this table
//! instead, unless `--no-osm-way-tags` turns it off (`set_enabled(false)`),
//! which restores the packed files' own values exactly.

use std::collections::HashMap;
use std::io::Read;
use std::sync::OnceLock;
use std::sync::atomic::{AtomicBool, Ordering};

use anyhow::{Context, Result, bail};
use serde::Deserialize;

use crate::sim_source::Oneway;

static ENABLED: AtomicBool = AtomicBool::new(true);

/// `--no-osm-way-tags` sets this off before the city loads.
pub fn set_enabled(on: bool) {
    ENABLED.store(on, Ordering::Relaxed);
}

pub fn enabled() -> bool {
    ENABLED.load(Ordering::Relaxed)
}

/// One way's direction and lanes, in the packed file's point order.
#[derive(Clone, Debug, Deserialize, PartialEq, Eq)]
pub struct WayRow {
    pub id: String,
    /// `along` or `against` the points (one-way), or `both`.
    pub dir: String,
    /// The OSM `lanes` tag.
    pub lanes: Option<u32>,
    /// Through lanes along the points the simulation drives: the drawn
    /// layout's (after the direction corrections), else `lanes:forward`; None
    /// where neither says.
    pub f: Option<u32>,
    /// Through lanes against the points, likewise.
    pub b: Option<u32>,
    /// `lanes:both_ways` (a shared turn lane, not a through lane).
    pub bw: Option<u32>,
}

impl WayRow {
    pub fn oneway(&self) -> Oneway {
        match self.dir.as_str() {
            "along" => Oneway::Forward,
            "against" => Oneway::Reverse,
            _ => Oneway::Both,
        }
    }

    /// A two-way way's through lanes along and against the points, when the
    /// row gives both (each at least one).
    pub fn split(&self) -> Option<(u32, u32)> {
        match (self.oneway(), self.f, self.b) {
            (Oneway::Both, Some(f), Some(b)) if f > 0 && b > 0 => Some((f, b)),
            _ => None,
        }
    }

    /// The through lanes the simulation counts in place of the packed
    /// `lanes`: a one-way way's count in its direction or a two-way way's
    /// split's sum; None (the packed value stands) when the row has neither.
    /// Never the OSM `lanes` tag alone: the snapshot can postdate the drawn
    /// streets, and traffic drives the lanes they paint.
    pub fn through_lanes(&self) -> Option<u32> {
        match (self.oneway(), self.f, self.b) {
            (Oneway::Forward, Some(f), _) if f > 0 => Some(f),
            (Oneway::Reverse, _, Some(b)) if b > 0 => Some(b),
            _ => self.split().map(|(f, b)| f + b),
        }
    }
}

/// A drawn street segment of a way whose direction the table changes: its
/// corrected `ow` in its own point order and each layout lane's direction
/// and role, by the segment's unique key.
#[derive(Clone, Debug, Deserialize, PartialEq, Eq)]
pub struct SegmentRow {
    pub k: String,
    /// `increasing`, `decreasing` or `both`.
    pub ow: String,
    pub ll: Vec<(i8, String)>,
}

#[derive(Debug, Deserialize)]
pub struct WayTraffic {
    pub version: u32,
    pub ways: Vec<WayRow>,
    pub segments: Vec<SegmentRow>,
    #[serde(skip)]
    by_way: HashMap<String, usize>,
    #[serde(skip)]
    by_segment: HashMap<String, usize>,
}

impl WayTraffic {
    /// Parse and check a table: version 1, ways in ascending numeric id order
    /// and unique, known directions, segment keys sorted and unique, segment
    /// directions known.
    pub fn parse_gz(bytes: &[u8]) -> Result<Self> {
        let mut text = Vec::new();
        flate2::read::GzDecoder::new(bytes).read_to_end(&mut text).context("sf-way-traffic.json.gz: gunzip")?;
        let mut table: WayTraffic = serde_json::from_slice(&text).context("sf-way-traffic.json.gz: parse")?;
        if table.version != 1 {
            bail!("sf-way-traffic.json.gz: unsupported version {}", table.version);
        }
        let mut last = 0u64;
        for row in &table.ways {
            let id: u64 = row.id.parse().with_context(|| format!("sf-way-traffic.json.gz: way id {}", row.id))?;
            if id <= last {
                bail!("sf-way-traffic.json.gz: way {} out of order or repeated", row.id);
            }
            last = id;
            if !matches!(row.dir.as_str(), "along" | "against" | "both") {
                bail!("sf-way-traffic.json.gz: way {} has direction {:?}", row.id, row.dir);
            }
        }
        for pair in table.segments.windows(2) {
            if pair[0].k >= pair[1].k {
                bail!("sf-way-traffic.json.gz: segment {} out of order or repeated", pair[1].k);
            }
        }
        for row in &table.segments {
            if !matches!(row.ow.as_str(), "increasing" | "decreasing" | "both") {
                bail!("sf-way-traffic.json.gz: segment {} has direction {:?}", row.k, row.ow);
            }
        }
        table.by_way = table.ways.iter().enumerate().map(|(i, r)| (r.id.clone(), i)).collect();
        table.by_segment = table.segments.iter().enumerate().map(|(i, r)| (r.k.clone(), i)).collect();
        Ok(table)
    }

    /// The table shipped in this crate, parsed once.
    pub fn embedded() -> Result<&'static WayTraffic> {
        static TABLE: OnceLock<std::result::Result<WayTraffic, String>> = OnceLock::new();
        TABLE
            .get_or_init(|| Self::parse_gz(include_bytes!("../data/sf-way-traffic.json.gz")).map_err(|e| format!("{e:#}")))
            .as_ref()
            .map_err(|e| anyhow::anyhow!("{e}"))
    }

    /// The table, unless `--no-osm-way-tags` turned it off; a table that
    /// fails to load is reported once and the packed values stand.
    pub fn active() -> Option<&'static WayTraffic> {
        if !enabled() {
            return None;
        }
        match Self::embedded() {
            Ok(table) => Some(table),
            Err(e) => {
                static WARNED: std::sync::Once = std::sync::Once::new();
                WARNED.call_once(|| eprintln!("eo-data: sf-way-traffic.json.gz unusable ({e:#}); keeping the packed road directions"));
                None
            }
        }
    }

    pub fn way(&self, id: &str) -> Option<&WayRow> {
        self.by_way.get(id).map(|&i| &self.ways[i])
    }

    pub fn segment(&self, key: &str) -> Option<&SegmentRow> {
        self.by_segment.get(key).map(|&i| &self.segments[i])
    }

    /// Every two-way way's through lanes along and against its points.
    pub fn splits(&self) -> HashMap<String, (u32, u32)> {
        self.ways.iter().filter_map(|r| r.split().map(|s| (r.id.clone(), s))).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn table() -> &'static WayTraffic {
        WayTraffic::embedded().expect("the embedded table loads")
    }

    #[test]
    fn the_embedded_table_loads_and_covers_the_city() {
        let t = table();
        assert_eq!(t.version, 1);
        assert_eq!(t.ways.len(), 22_201);
        assert_eq!(t.segments.len(), 515);
        let one_way = t.ways.iter().filter(|r| r.dir != "both").count();
        assert_eq!(one_way, 7_825);
    }

    /// Rows checked against the OSM API on 2026-11-30 (Geneva, 7th Avenue,
    /// Juan Bautista Circle, Zoe Street) or read from the pinned snapshot
    /// (Vandewater, Appleton).
    #[test]
    fn rows_match_the_map_where_checked() {
        let t = table();
        // Geneva Avenue between Prague and the main way: no oneway tag,
        // lanes:forward=2, lanes:backward=3 (packed one-way against).
        let geneva = t.way("417389716").unwrap();
        assert_eq!((geneva.oneway(), geneva.split(), geneva.through_lanes()), (Oneway::Both, Some((2, 3)), Some(5)));
        // Geneva Avenue proper: 2 + 2 and a both-ways turn lane.
        let main = t.way("8918118").unwrap();
        assert_eq!((main.split(), main.bw, main.through_lanes()), (Some((2, 2)), Some(1), Some(4)));
        // 7th Avenue: lanes=3, one each way and a both-ways turn lane.
        let seventh = t.way("133856371").unwrap();
        assert_eq!((seventh.split(), seventh.through_lanes()), (Some((1, 1)), Some(2)));
        // Juan Bautista Circle (roundabout pieces) and Zoe Street: oneway=yes
        // along the points (packed against).
        for id in ["225808834", "440851938", "619535721", "619535722", "26770063"] {
            assert_eq!(t.way(id).unwrap().oneway(), Oneway::Forward, "way {id}");
        }
        // Vandewater Street: oneway=yes in its version of 2026-05-20 (packed two-way).
        assert_eq!(t.way("8914958").unwrap().oneway(), Oneway::Forward);
        // Appleton Street: no oneway tag (packed one-way along).
        assert_eq!(t.way("8916061").unwrap().oneway(), Oneway::Both);
        // Folsom Street: lanes=2 in the 2026-11-29 snapshot, three lanes
        // drawn; traffic keeps the drawn three.
        let folsom = t.way("419633751").unwrap();
        assert_eq!((folsom.lanes, folsom.through_lanes()), (Some(2), Some(3)));
    }

    #[test]
    fn drawn_segments_follow_their_rows() {
        let t = table();
        // The Geneva connector was drawn five lanes one-way; now two-way,
        // its lanes split by lateral position.
        let seg = t.segment("sf-street-417389716:0").unwrap();
        assert_eq!(seg.ow, "both");
        let dirs: Vec<i8> = seg.ll.iter().filter(|l| l.1 == "through").map(|l| l.0).collect();
        assert_eq!(dirs.iter().filter(|&&d| d != 0).count(), 5);
        assert!(dirs.contains(&1) && dirs.contains(&-1));
        // Every segment row belongs to a way the table changes.
        for row in &t.segments {
            let way = row.k.strip_prefix("sf-street-").and_then(|k| k.split(':').next()).unwrap();
            assert!(t.way(way).is_some(), "segment {} has no way row", row.k);
        }
    }

    #[test]
    fn a_table_out_of_order_is_refused() {
        let text = br#"{"version":1,"ways":[{"id":"2","dir":"both","lanes":null,"f":null,"b":null,"bw":null},{"id":"1","dir":"both","lanes":null,"f":null,"b":null,"bw":null}],"segments":[]}"#;
        let mut gz = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
        std::io::Write::write_all(&mut gz, text).unwrap();
        assert!(WayTraffic::parse_gz(&gz.finish().unwrap()).is_err());
    }
}
