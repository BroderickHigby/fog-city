// Shows the name (rules.mjs): one element over the sky, for a few seconds. Font: Great Vibes, SIL Open Font License (../fonts/).
import { DISTRICT, createDistrict, stepDistrict } from './rules.mjs';

/** hud: the element it stands in. frame({ name, t, quiet }) as in rules.mjs. */
export function createDistrictName(hud) {
  const el = document.createElement('div');
  el.id = 'district-name';
  el.setAttribute('role', 'status');
  el.hidden = true;
  hud.append(el);
  // (ready before the first name shows)
  document.fonts?.load?.('60px "Great Vibes"').catch(() => {});
  let state = createDistrict(), until = 0;
  return {
    frame(view) {
      const r = stepDistrict(state, view);
      state = r.state;
      if (r.show) {
        until = view.t + DISTRICT.shown;
        el.textContent = r.show;
        el.style.animation = 'none';
        el.hidden = false;
        void el.offsetWidth; // (the animation starts anew)
        el.style.animation = '';
      } else if (!el.hidden && (view.quiet || view.t >= until)) el.hidden = true;
    },
  };
}
