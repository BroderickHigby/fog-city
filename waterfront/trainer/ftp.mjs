// The rider's FTP, asked once on the start screen after a trainer is chosen (owner, 2026-12-29: "ask them what their
// desired wattage is if they connect their trainer, or what their FTP is ... base their pedaling and their speed off the
// FTP"). FTP: the watts a rider can hold hard for about an hour. The game's speed by effort is reckoned from it
// (ride.mjs), so a rider with a lower FTP goes as fast at their own hard effort as a stronger one at theirs.
// Pure: no DOM, no storage. front.js asks; index.js keeps it in the trainer's settings (ftp, ftpSet).

/** The range Menu → Trainer offers (menu.js), in its steps. */
export const FTP = Object.freeze({ min: 80, max: 600, step: 5, guess: 200 });

/**
 * The player's typed answer as watts on the menu's steps, or { error } in words for the player.
 * Accepts "230", "230 W", "230w", " 230 watts ".
 */
export function readFtp(text) {
  const m = String(text ?? '').trim().toLowerCase().match(/^(\d{2,4})(?:\s*(?:w|watts?))?$/);
  if (!m) return { error: 'Type your FTP in watts, like 200.' };
  const watts = Number(m[1]);
  if (watts < FTP.min || watts > FTP.max) return { error: `FTP is between ${FTP.min} and ${FTP.max} watts.` };
  return { watts: Math.round(watts / FTP.step) * FTP.step };
}

/** The stored trainer settings (index.js STORE_KEY) with this FTP set by the rider. */
export function withFtp(kept, watts) {
  return { ...(kept && typeof kept === 'object' ? kept : {}), ftp: watts, ftpSet: true };
}

/** Should the start screen ask? Only while the rider has never given one (Menu → Trainer changes it later). */
export const asksFtp = (kept) => !(kept && kept.ftpSet === true && Number.isFinite(kept.ftp));

/** What the box shows to start with: the rider's last FTP, or the guess. */
export const startingFtp = (kept) => (Number.isFinite(kept?.ftp) ? Math.round(kept.ftp) : FTP.guess);
