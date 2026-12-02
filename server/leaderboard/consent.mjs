// The consent texts for update mail, by version. The client shows the same text
// (waterfront/profile/consent.mjs; a test checks the two match). Never edit a published
// version: add a new one and point CURRENT_CONSENT at it, so each stored consent keeps
// the exact words the player agreed to.
export const CONSENT_TEXTS = Object.freeze({
  '2026-11-30': 'Send me occasional Fog City update emails. I can unsubscribe at any time with the link in each email, and delete my data from this menu.',
});

export const CURRENT_CONSENT = '2026-11-30';
