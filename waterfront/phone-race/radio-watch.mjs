// A browser's player can stand still without an error, in the middle of a song that it holds in full: the computer was busy, the
// player stopped for a moment to take in more, and it never went on. (WebKit on Linux, 2026-12-24: 16 of 107 starts on a very busy
// computer, and one test drive on GitHub. A short stop and start woke it every time, 12 of 12.) A line that hangs can do the same.
const LOOK_MS = 1000, STANDS_MS = 4000;

/**
 * Looks after a player: call it often with the time and with whether the player ought to be playing. A player that has not moved
 * for four seconds is woken. One whose file broke off is left alone: sound.js gets the file again after the same four seconds, and
 * both at once is too much for a player. (WebKit on Linux, 2026-12-24: the page of a test drive on GitHub never answered again.)
 */
export function watchPlayer(player, wake) {
  let at = -1, since = 0, looked = -Infinity;
  return (now, plays) => {
    if (!plays || player.error) { since = looked = now; return; }
    if (now - looked < LOOK_MS) return;
    looked = now;
    if (player.currentTime !== at) { at = player.currentTime; since = now; }
    else if (now - since >= STANDS_MS) { since = now; wake(); }
  };
}
