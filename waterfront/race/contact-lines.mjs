// What Dax says when the player's car spins him, and when the player takes his car (M5 voices them).
// Pure data: race/index.js shows and says them; waterfront/voices/lines.mjs lists them for the recordings.
/** What Dax says when the player's car spins him, and when the player takes his car (M5 voices them). */
export const CONTACT_LINES = Object.freeze({
  spun: ['Whoa! Okay. That was a strategic pivot.', 'Was that contact? I\'m telling my lawyer. I don\'t have a lawyer.', 'Rude! I meant to face that way.'],
  stolen: ['Hey! That\'s a lease! Give me back the asset!', 'You can\'t take my car! I\'m a founder!', 'Okay, fine, I was getting out anyway. Slowly. With dignity.'],
  swapped: ['Fine. I\'ll take yours. It smells like airport.', 'Your taxi? Sure. Disruption goes both ways!', 'Nobody steals from me. I borrow back.'],
  out: 'Dax is out of his car · finish to win the $1,000',
  running: 'Dax is running for your taxi',
});
