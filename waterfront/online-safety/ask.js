// Small questions asked inside a panel: "Delete? Yes / Cancel", and why a driver is reported. Never
// window.confirm: the web view in the Mac, iPhone and iPad apps answers that with "no" unless the app
// draws the dialog itself, and a question in the panel reads the same everywhere.
const STYLE = `
.fc-ask { display: flex; flex-direction: column; gap: 6px; margin-top: 6px; padding: 8px; border: 1px solid #e9a99b66; border-radius: 6px; background: #2a1d1b99; }
.fc-ask p { margin: 0; color: #f3e3dc; font-size: 12px; line-height: 1.4; }
.fc-ask .fc-ask-row { display: flex; flex-wrap: wrap; gap: 6px; }
.fc-ask button { min-height: 32px; padding: 0 10px; color: #f7efde; background: #1c2b2f; border: 1px solid #d9d9c45c; border-radius: 6px; font: inherit; font-size: 12px; cursor: pointer; }
.fc-ask button.fc-yes { color: #2b1612; background: #f0b3a3; border-color: #f0b3a3; font-weight: 700; }
.fc-ask button:focus-visible { outline: 2px solid var(--gold, #f7c774); outline-offset: 2px; }
.fc-ask.fc-plain { border-color: #d9d9c445; background: #18252899; }
`;
let styled = false;
function style() {
  if (styled || typeof document === 'undefined') return;
  styled = true;
  const node = document.createElement('style');
  node.textContent = STYLE;
  document.head.append(node);
}

function card(host, text, plain) {
  style();
  host.querySelector(':scope > .fc-ask')?.dispatchEvent(new Event('fc-cancel'));
  const box = document.createElement('div');
  box.className = 'fc-ask' + (plain ? ' fc-plain' : '');
  box.setAttribute('role', 'group');
  const line = document.createElement('p');
  line.textContent = text;
  const row = document.createElement('div');
  row.className = 'fc-ask-row';
  box.append(line, row);
  host.append(box);
  return { box, row };
}
function button(row, label, className, onClick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = label;
  if (className) b.className = className;
  b.onclick = onClick;
  row.append(b);
  return b;
}

/** Ask in `host`: resolves true for `yes`, false for `no` (or when another question replaces this one). */
export function askInline(host, { text, yes = 'Delete', no = 'Cancel' }) {
  return new Promise((resolve) => {
    const { box, row } = card(host, text, false);
    const done = (answer) => { box.remove(); resolve(answer); };
    box.addEventListener('fc-cancel', () => done(false));
    const first = button(row, yes, 'fc-yes', () => done(true));
    button(row, no, '', () => done(false));
    first.focus?.({ preventScroll: true });
  });
}

/** Why a driver is reported, asked in `host`: resolves to one of the reasons' `why`, or null. */
export function askReason(host, { text = 'Report this driver. Why?', reasons }) {
  return new Promise((resolve) => {
    const { box, row } = card(host, text, true);
    const done = (answer) => { box.remove(); resolve(answer); };
    box.addEventListener('fc-cancel', () => done(null));
    for (const r of reasons) button(row, r.label, '', () => done(r.why));
    button(row, 'Cancel', '', () => done(null));
    row.firstElementChild?.focus?.({ preventScroll: true });
  });
}
