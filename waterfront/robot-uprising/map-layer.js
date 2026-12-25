// "Robot night" on the city map: a button in the map's side list that begins it now (playground/map.js addLayer).
const ID = 'robot-night';
const CSS = `
.rn-start{display:flex;align-items:center;gap:10px;width:100%;min-height:48px;margin:0 0 12px;padding:8px 12px;border:1px solid #ff6a4a80;border-radius:8px;background:#2a1216;color:#ffe9d5;font:700 16px/1.2 system-ui,sans-serif;text-align:left;cursor:pointer}
.rn-start:hover:not(:disabled),.rn-start:focus-visible{background:#45191c}
.rn-start:disabled{opacity:.5;cursor:default}
.rn-start i{flex:none;width:26px;height:26px;border-radius:7px;background:linear-gradient(90deg,transparent 18%,#ff5b3c 18% 40%,transparent 40% 60%,#ff5b3c 60% 82%,transparent 82%) 0 9px/100% 6px no-repeat,#6b7479}
`;
/** o: { ready() -> bool, begin() -> bool, close() (the map goes away) } */
export function createNightLayer(o) {
  if (!document.getElementById('rn-css')) document.head.append(Object.assign(document.createElement('style'), { id: 'rn-css', textContent: CSS }));
  return {
    id: ID, label: 'Robot night', title: 'Begin Robot night', count: () => '0', now: () => true, version: () => 'one',
    side() {
      const button = Object.assign(document.createElement('button'), { type: 'button', className: 'rn-start', disabled: !o.ready() });
      button.append(document.createElement('i'), 'Start Robot night');
      button.onclick = () => { if (o.begin()) o.close(); };
      return button;
    },
  };
}
