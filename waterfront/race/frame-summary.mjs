// How smoothly a race was drawn, sent once at the line as `race_frames` (../analytics.mjs: anonymous, issue 816).
// race/index.js feeds each drawn frame of the racing phase here; the finish asks for the summary. Pure, so Node tests it.
// The worst frame rate is the slowest 1% of frames, so one hitch does not stand for the race and a run of them does.

/** A gap longer than this is a hidden tab or a stall in the browser, not a drawn frame of the race. */
export const LONGEST_FRAME_S = 1;
/** Fewer frames than this (a race cut short at the start) say nothing: no summary. */
export const FEWEST_FRAMES = 60;
/** The frames kept: about 11 minutes at 60 frames a second, longer than any race (the field's dnf rule ends it before). */
const MOST_FRAMES = 40000;

export function createFrameSummary() {
  return { dts: [], seconds: 0, rivals: 0, rivalsMost: 0 };
}

/** One drawn frame: its length in seconds and the rivals in view in it. */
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
