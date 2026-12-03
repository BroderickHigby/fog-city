// air-perf 2 (2026-12-01): one switch for the draw-call savings that keep the look but change how a frame
// is drawn (merged lamp heads, one floodlight draw per landmark part, single-pass marker columns).
// Off with ?quality=cinema and ?trailer= (the trailer frames are drawn exactly as before) and ?airLite=0.
import { pageQuality } from '../load-time/quality.js';

const params = typeof location === 'undefined' ? new URLSearchParams() : new URLSearchParams(location.search);
export const AIR_LITE = !pageQuality.cinema && !params.has('trailer') && params.get('airLite') !== '0';
