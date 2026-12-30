// The JavaScriptCore entry point (visionos/tools/build-core.mjs bundles it as globalThis.FogCityDriveCore).
export { createDriveCore, CORE_VERSION, FRAME_FIELDS, POSE_FIELDS, HUM_CHORD, MANUAL, WAITS, TRAFFIC_HEAD, TRAFFIC_VIEW, TRAFFIC_LAMPS, RIVAL_LAMPS, RIVAL_LAMP_FIELDS, STREETCARS, STREETCAR_FIELDS, STREETCAR_LEGS, CABLE_CARS, CABLE_CAR_FIELDS, CABLE_CAR_TABLES, CABLE_PEOPLE, CABLE_RIDER_FIELDS, CABLE_QUEUE_FIELDS, CABLE_CREW_FIELDS, DRIVE_WEATHER, PEOPLE_VIEW, PEOPLE_CLIPS, PEOPLE_ROW, NEAR_VIEW, NEAR_ROW, NEAR_PLAY } from './drive-core.mjs';
export { createBridge, MODES, KEYS, CAR_VOICE, NOS_VOICE } from './bridge.mjs';
export { BOARDING_ROW, BOARDING_JOINT, BOARDING_MODES, BOARDING_WALKER } from './boarding.mjs';
export { RACE_PHASES } from './race-session.mjs';
export { FARE_PHASES, RIDER_STATES, FARE_MARK, MARK_STOP } from './fare-session.mjs';
export { FARE_RUN_STATES, FARE_RUN, FARE_RUN_WORDS } from './fare-run.mjs';
export { PLAYGROUND_PHASES, PLAYGROUND_VIEW, PLAYGROUND_WORDS } from './playground.mjs';
export { FX_HEAD, SMOKE_ROW, SKID_ROW, SPARK_ROW, FLAME_ROW } from './race-fx.mjs';
export { SLICE_FORMAT, SLICE_FORMAT_VERSION } from './slice-world.mjs';
export { chunkCode, chunkKeyOf } from './side-curbs.mjs';
import { btoa, atob } from './base64.mjs';

// (waterfront/neighborhood-curbs.mjs times its own work with performance.now(), for its stats alone:
// nothing it decides reads the clock. JavaScriptCore has no such clock: Date.now() stands in.)
if (typeof globalThis.performance?.now !== 'function') globalThis.performance = { now: () => Date.now() };
// (waterfront/ghost/codec.mjs packs a ghost run with the web's btoa and atob, which JavaScriptCore lacks)
if (typeof globalThis.btoa !== 'function') globalThis.btoa = btoa;
if (typeof globalThis.atob !== 'function') globalThis.atob = atob;
// (waterfront/sticky/store.mjs reads its record out with structuredClone, which JavaScriptCore lacks
// outside a page: the record is plain JSON, so a JSON copy is the same)
if (typeof globalThis.structuredClone !== 'function') globalThis.structuredClone = (value) => (value === undefined ? value : JSON.parse(JSON.stringify(value)));
