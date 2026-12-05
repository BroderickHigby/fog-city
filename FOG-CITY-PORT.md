# Fog City port of Earth Online

This branch is a modified copy of Earth Online
(https://github.com/duolahypercho/earthonline), Copyright 2026 Duola,
licensed under the Apache License 2.0 (see `LICENSE` and `NOTICE`).
Third-party material keeps the licences listed in `THIRD_PARTY_NOTICES.md`.

The Fog City project changed these files and added new ones. The changes
add Fog City's game modes: racing, fares and Ride Along, the city map with
waypoints, and the Bay FM radio. Every commit after the upstream merge base
that is not an upstream commit is a Fog City change.

- New crates: `native/eo-race`, `native/eo-fares`, `native/eo-radio`.
- New app files: `native/eo-app/src/{modes,race,fares,citymap,bayfm}.rs`,
  `native/eo-player/src/assist.rs`, `native/eo-ui/src/overlay.rs`.
- Changed upstream files: `native/eo-app/src/{main,play,ui}.rs`,
  `native/eo-player/src/{lib,player,vehicle}.rs`,
  `native/eo-player/src/vehicle/tires.rs`, `native/eo-ui/src/*`,
  `native/eo-audio/src/*`, `native/Cargo.toml`, `native/Cargo.lock`.

Upstream code is merged in daily. This branch is not an official Earth
Online release, and Earth Online's authors do not endorse it.
