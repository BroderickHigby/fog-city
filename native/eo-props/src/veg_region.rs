//! The place layer (spec 4.5, "shapes common, detail local"): per 25 m cell a
//! region record of fog, salt, wind, water, traffic and canyon effects on every
//! plant, baked in the tile cook; its 8-byte layout is
//! `veg_instance::RegionCell`. Empty in the base; R1 builds the grid.
