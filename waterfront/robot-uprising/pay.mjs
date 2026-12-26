// The money for beaten robots: the same amount for each, once a person a wave. Pure: what is owed is kept until the
// wallet has booked it, under a line id of its own, so nothing is paid twice and nothing is lost with a closed page.

export const ROBOT_CENTS = 5000;
const OWED = 60, KEY = /^happening:robots-[0-9a-z]+-\d+$/;

/** `kept`: what record() gave on an earlier visit. */
export function createPay(random = Math.random, kept = null) {
  const owed = Array.isArray(kept?.owed) ? kept.owed.filter((o) => KEY.test(o?.id ?? '') && Number.isSafeInteger(o.cents) && o.cents > 0).slice(-OWED).map(({ id, cents }) => ({ id, cents })) : [];
  return {
    key: /^[0-9a-z]+$/.test(kept?.key ?? '') ? kept.key : Math.floor(random() * 2 ** 40).toString(36),
    serial: Number.isSafeInteger(kept?.serial) && kept.serial >= 0 ? kept.serial : 0, owed, wave: null, paid: new Set(), beaten: 0, cents: 0,
  };
}
export const record = (s) => ({ key: s.key, serial: s.serial, owed: s.owed });
/** A new attack: the count of this one begins. */
export function beginPay(s) { s.wave = null; s.paid.clear(); s.beaten = 0; s.cents = 0; }
/** The robot that person `id` was is beaten in this wave. Gives the cents it brings: 0 when it was paid for already. */
export function beat(s, id, wave) {
  if (wave !== s.wave) { s.wave = wave; s.paid.clear(); }
  if (s.paid.has(id)) return 0;
  s.paid.add(id); s.beaten++; s.cents += ROBOT_CENTS;
  s.owed.push({ id: `happening:robots-${s.key}-${++s.serial}`, cents: ROBOT_CENTS });
  // (more than the list holds: the oldest two become one, so that no money goes)
  while (s.owed.length > OWED) { const a = s.owed.shift(); s.owed[0] = { id: s.owed[0].id, cents: s.owed[0].cents + a.cents }; }
  return ROBOT_CENTS;
}
export function settled(s, id) { const i = s.owed.findIndex((o) => o.id === id); if (i >= 0) s.owed.splice(i, 1); }
