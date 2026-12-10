//! The typology chooser (design 5): rules R0-R6 per building, the first match
//! wins. Every condition is a dataset field, a kit archetype or an area
//! polygon; there are no year thresholds outside the documents that state them.

use serde::{Deserialize, Serialize};

/// A building's frontage type.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum Typology {
    /// R0: excluded (parking structure, authored, landmark, no front).
    #[default]
    None,
    /// R1: T4 storefront.
    T4Storefront,
    /// R2: T3 apartment.
    T3Apartment,
    /// R3: T1 row house (`edwardian`: T1e).
    T1Row { edwardian: bool },
    /// R4: T2 garage-under house.
    T2GarageUnder,
    /// R5: TG house in an OSM-only city.
    TgHouse,
    /// R6: TG, everything else.
    Tg,
}

/// The rule that chose the type (for the census).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum Rule {
    #[default]
    R0,
    R1,
    R2,
    R3,
    R4,
    R5,
    R6,
}
