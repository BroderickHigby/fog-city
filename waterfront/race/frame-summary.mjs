// How smoothly a race was drawn, sent once at the line as `race_frames` (../analytics.mjs: anonymous, issue 816).
// race/index.js feeds each drawn frame of the racing phase here; the finish asks for the summary. Pure, so Node tests it.
// The worst frame rate is the slowest 1% of frames, so one hitch does not stand for the race and a run of them does.
import * as T from 'three';

/** A gap longer than this is a computer that slept, not a drawn frame of the race. (A tab that comes back starts its clock again: main.js. The slowest
 *  computers need more than a second for a picture, and their races count too.) */
export const LONGEST_FRAME_S = 5;
/** Fewer frames than this (a race cut short at the start) say nothing: no summary. */
export const FEWEST_FRAMES = 60;
/** The frames kept: about 11 minutes at 60 frames a second, longer than any race (the field's dnf rule ends it before). */
const MOST_FRAMES = 40000;

export function createFrameSummary() {
  return { dts: [], seconds: 0, rivals: 0, rivalsMost: 0 };
}

/** One drawn frame: its length in seconds by the clock (not the game's step, which stops at 0.16 s) and the rivals in view in it. */
export function seeRaceFrame(summary, dt, rivalsInView = 0) {
  if (!(dt > 0) || dt > LONGEST_FRAME_S || summary.dts.length >= MOST_FRAMES) return summary;
  summary.dts.push(dt);
  summary.seconds += dt;
  summary.rivals += rivalsInView;
  if (rivalsInView > summary.rivalsMost) summary.rivalsMost = rivalsInView;
  return summary;
}

const tenths = (v) => Math.round(v * 10) / 10;

/** The event's properties, or null when too few frames were seen. graphics: the quality level the page runs at. */
export function frameSummary(summary, graphics) {
  const n = summary.dts.length;
  if (n < FEWEST_FRAMES) return null;
  const sorted = [...summary.dts].sort((a, b) => b - a);
  const slowest = sorted[Math.max(0, Math.ceil(n * 0.01) - 1)];
  return {
    avg_fps: tenths(n / summary.seconds),
    worst_fps: tenths(1 / slowest),
    graphics,
    rivals_in_view_avg: tenths(summary.rivals / n),
    rivals_in_view_most: summary.rivalsMost,
  };
}

/** A race left before the line (stopRace: how 'forfeit') sends no summary; one that ends at the line or on the field's clock does. */
export function finishSummary(summary, how, graphics) {
  return how === 'forfeit' ? null : frameSummary(summary, graphics);
}

/** How far a rival is drawn at all (field-game.js FIELD_VIEW.hide, which a test holds equal). */
export const RIVAL_REACH = 420;
/** The screen test's sphere: the car's middle, 0.7 m up, 1.2 m round (about its half width), so a car counts once most of it is in the picture; a sphere round the whole car took the cars beside and just behind the camera. */
export const CAR_SPHERE = Object.freeze({ up: 0.7, radius: 1.2 });

/**
 * The rivals in view: on the road (not `placed`), within RIVAL_REACH of the camera and inside its picture (`camera`: a
 * Three.js camera as last drawn). Not race/after-race.mjs mayBeSeen: that one also keeps the cars 25 m round the camera
 * and a 150 degree cone, so as not to take a car away the player may turn to; it counted the grid behind the camera
 * (issue 816: 17 of 24 on the Fisherman's Wharf sprint). A house in front of a car does not hide it here either.
 */
const frustum = new T.Frustum(), viewProjection = new T.Matrix4(), eye = new T.Vector3(), sphere = new T.Sphere(new T.Vector3(), CAR_SPHERE.radius);
export function rivalsInView(poses, camera) {
  viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  frustum.setFromProjectionMatrix(viewProjection);
  eye.setFromMatrixPosition(camera.matrixWorld);
  let n = 0;
  for (const it of poses) {
    if (it.placed) continue;
    const p = it.pose;
    if (Math.hypot(p.x - eye.x, p.z - eye.z) > RIVAL_REACH) continue;
    sphere.center.set(p.x, (p.y ?? 0) + CAR_SPHERE.up, p.z);
    if (frustum.intersectsSphere(sphere)) n++;
  }
  return n;
}
