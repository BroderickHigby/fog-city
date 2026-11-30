// The neighborhood selector uses the same mapped starting streets as dispatch.
export function bindStartMenu({ cityStarts, params, weather, sights }) {
  const area = document.querySelector('#intro-location');
  const cab = document.querySelector('#cab-style');
  const status = document.querySelector('#load-status');
  const group = (name, entries) => {
    const list = document.createElement('optgroup');
    list.label = name;
    for (const [value, label] of entries) list.append(new Option(label, value));
    area.append(list);
  };
  group('Waterfront', Object.entries({
    ferry: 'Ferry Building', wharf: 'Fisherman’s Wharf', fort: 'Fort Mason',
    marina: 'Marina Green', crissy: 'Crissy Field', 'fort-point': 'Fort Point',
    'south-beach': 'South Beach', ballpark: 'Oracle Park',
  }));
  group('Neighborhoods', Object.entries(cityStarts)
    .map(([id, [name]]) => [id, name])
    .sort((a,b) => a[1].localeCompare(b[1])));
  const sight = params.get('sight');
  const view = params.get('view');
  if (sight || params.has('photo') || (view && !Array.from(area.options).some(o => o.value === view))) {
    area.add(new Option(sights[sight]?.name ?? view?.replaceAll('-', ' ') ?? 'Photo location', 'current'));
    area.value = 'current';
  } else area.value = view ?? '';
  const cabId = params.get('cab') ?? 'convertible';
  if (![...cab.options].some(o => o.value === cabId)) cab.add(new Option(cabId.replaceAll('-', ' '), cabId));
  cab.value = cabId;
  const weatherPicker = document.querySelector('#intro-weather');
  weatherPicker.value = weather;
  function applySelection() {
    const url = new URL(location.href);
    if (area.value !== 'current') {
      for (const key of ['sight', 'reviewCamera', 'buildingId', 'photo', 'view']) url.searchParams.delete(key);
      if (area.value) url.searchParams.set('view', area.value);
    }
    url.searchParams.set('cab', cab.value);
    url.searchParams.set('weather', weatherPicker.value || weather);
    location.assign(url);
  }
  area.addEventListener('change', applySelection);
  cab.addEventListener('change', applySelection);
  return {
    ready: false,
    status(message) { status.textContent = message; },
    firstFrame() {
      this.ready = true;
      document.querySelector('#loading-view').hidden = true;
      document.body.classList.add('city-ready');
      status.hidden = true;
      for (const id of ['drive','tour','fly-start']) document.getElementById(id).disabled = false;
    },
  };
}

// Keep the entry guide and pause menu on the same bindings. Each row names one action.
export function fillControlGuide(container, raceTune) {
  if (container.dataset.tune === String(raceTune)) return;
  container.dataset.tune = String(raceTune);
  const sections = {
    Driving: [
      ['Accelerate','W / ↑'], ['Steer left','A / ←'], ['Steer right','D / →'],
      ['Brake, then reverse',raceTune ? 'S / ↓' : 'Hold S'], ['Boost',raceTune ? 'Shift' : 'Shift / ↓'],
      ['Drift','Space + steer'], ['Sound horn','H'], ['Return to route','R'],
    ],
    'Fares & races': [
      ['Find a fare','E'], ['Start a race','T'], ['Challenge Dax','H twice'],
    ],
    'On foot': [
      ['Exit a parked taxi','F / tap S'], ['Walk','W A S D / arrows'], ['Run','Shift'],
      ['Jump or vault','Space / J'], ['Grab or release','G'], ['Return to taxi or take rival car','F'],
      ['Drive a nearby car','E'],
    ],
    'Camera & sound': [
      ['Look around','Drag'], ['Look back','Hold Q'], ['Change camera','C'],
      ['Bay FM','B'], ['Weather','V'], ['Sound','M'], ['Menu','Esc'],
    ],
    'Controller menu': [
      ['Open menu','Start'], ['Move focus','D-pad'], ['Choose','A'], ['Close','B'],
    ],
  };
  const guide = document.createDocumentFragment();
  const modifiers = new Set(['/', '+', 'Hold', 'tap', 'twice', 'steer', 'arrows']);
  for (const [title, bindings] of Object.entries(sections)) {
    const section = document.createElement('section');
    const heading = document.createElement('h3');
    heading.textContent = title;
    const list = document.createElement('dl');
    list.className = 'binding-list';
    for (const [action, binding] of bindings) {
      const row = document.createElement('div');
      const label = document.createElement('dt');
      label.textContent = action;
      const keys = document.createElement('dd');
      for (const token of binding.split(' ')) {
        const cap = document.createElement(modifiers.has(token) ? 'span' : 'kbd');
        cap.textContent = token;
        keys.append(cap, ' ');
      }
      row.append(label, keys);
      list.append(row);
    }
    section.append(heading, list);
    guide.append(section);
  }
  container.replaceChildren(guide);
}
