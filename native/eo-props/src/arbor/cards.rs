//! The leaf-cluster cards' provenance (`public/assets/vegetation/arbor/
//! arbor-cards-v1.provenance.json`, written by
//! `scripts/vegetation/bake-twig-cards.py`): the atlas files and their
//! digests (the renderer checks the bytes it loads against them), and per
//! species its card's size, opaque fraction (the crown search's
//! `leafOpaqueFraction`) and leaf optics (eo-render `--leaf-pbr`).

use super::{TAXA, Taxon, species};
use anyhow::{Context, Result, anyhow};
use serde::Deserialize;
use std::collections::BTreeMap;
use std::sync::OnceLock;

/// (`--leaf-cards2`) The cards v2 are read here (W1-CARDS sets this when it lands): until then
/// the switch is carried but inert (`cook::CookFlags::effective`).
pub(super) const CARDS_V2_LIVE: bool = false;

/// The provenance, compiled in (it is in the cook's key: new cards re-key the arbor cook).
pub const CARDS_PROVENANCE: &str = include_str!("../../../../public/assets/vegetation/arbor/arbor-cards-v1.provenance.json");

#[derive(Clone, Debug, Deserialize)]
pub struct CardFile {
    pub file: String,
    pub sha256: String,
    pub width: u32,
    pub height: u32,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawSpecies {
    tile: usize,
    card_m: [f64; 2],
    opaque_fraction: Vec<f64>,
    mean_albedo_linear: Vec<[f64; 3]>,
    upper_linear: [f64; 3],
    lower_linear: [f64; 3],
    roughness: [f64; 2],
    thickness_mm: f64,
    transmission: f64,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawLayout {
    tile: u32,
    aux_tile: u32,
    cols: u32,
    rows: u32,
    cards_per_tile: u32,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Raw {
    version: String,
    layout: RawLayout,
    alpha_test: f64,
    files: BTreeMap<String, CardFile>,
    species: BTreeMap<String, RawSpecies>,
}

/// One species' card and leaf optics.
#[derive(Clone, Debug)]
pub struct CardOptics {
    pub tile: usize,
    /// Card width and height (m) at leaf scale 1.
    pub card_m: [f64; 2],
    /// Share of a card's texels at or over the alpha test (mean of its cards).
    pub opaque_fraction: f64,
    /// Mean linear albedo of the opaque texels (as the camera sees the cards).
    pub mean_albedo: [f64; 3],
    /// Linear albedo of the leaf's upper and lower faces.
    pub upper: [f64; 3],
    pub lower: [f64; 3],
    /// GGX roughness of the upper and lower faces.
    pub roughness: [f64; 2],
    pub thickness_mm: f64,
    /// Light through the leaf against a thin mesophytic leaf's (1).
    pub transmission: f64,
}

pub struct Cards {
    pub version: String,
    pub tile: u32,
    pub aux_tile: u32,
    pub cols: u32,
    pub rows: u32,
    pub cards_per_tile: u32,
    pub alpha_test: f64,
    /// "albedo", "normal", "orm".
    pub files: BTreeMap<String, CardFile>,
    /// By taxon.
    pub optics: Vec<CardOptics>,
}

impl Cards {
    pub fn get() -> Result<&'static Cards> {
        static C: OnceLock<std::result::Result<Cards, String>> = OnceLock::new();
        C.get_or_init(|| Cards::parse(CARDS_PROVENANCE).map_err(|e| format!("{e:#}"))).as_ref().map_err(|e| anyhow!("{e}"))
    }

    pub fn parse(text: &str) -> Result<Cards> {
        let raw: Raw = serde_json::from_str(text).context("arbor cards provenance")?;
        let mut optics = Vec::with_capacity(TAXA.len());
        for t in TAXA {
            let key = species(t).key;
            let s = raw.species.get(key).ok_or_else(|| anyhow!("arbor cards: no card for {key}"))?;
            if s.tile != t as usize {
                return Err(anyhow!("arbor cards: {key} is in tile {}, the species order says {}", s.tile, t as usize));
            }
            let n = s.opaque_fraction.len().max(1) as f64;
            let mut mean = [0.0; 3];
            for m in &s.mean_albedo_linear {
                for k in 0..3 {
                    mean[k] += m[k] / s.mean_albedo_linear.len().max(1) as f64;
                }
            }
            optics.push(CardOptics {
                tile: s.tile,
                card_m: s.card_m,
                opaque_fraction: s.opaque_fraction.iter().sum::<f64>() / n,
                mean_albedo: mean,
                upper: s.upper_linear,
                lower: s.lower_linear,
                roughness: s.roughness,
                thickness_mm: s.thickness_mm,
                transmission: s.transmission,
            });
        }
        for k in ["albedo", "normal", "orm"] {
            if !raw.files.contains_key(k) {
                return Err(anyhow!("arbor cards: no {k} file"));
            }
        }
        Ok(Cards {
            version: raw.version,
            tile: raw.layout.tile,
            aux_tile: raw.layout.aux_tile,
            cols: raw.layout.cols,
            rows: raw.layout.rows,
            cards_per_tile: raw.layout.cards_per_tile,
            alpha_test: raw.alpha_test,
            files: raw.files,
            optics,
        })
    }

    pub fn of(&self, t: Taxon) -> &CardOptics {
        &self.optics[t as usize]
    }

    /// A species' tile's top-left pixel in an atlas of tile size `tile` (albedo `self.tile`,
    /// normal and orm `self.aux_tile`).
    pub fn tile_origin(&self, t: Taxon, tile: u32) -> (u32, u32) {
        let i = self.of(t).tile as u32;
        ((i % self.cols) * tile, (i / self.cols) * tile)
    }
}
