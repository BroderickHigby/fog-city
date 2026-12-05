// The consent texts for update mail, by version. The client shows the same text
// (waterfront/profile/consent.mjs; a test checks the two match). Never edit a published
// version: add a new one and point CURRENT_CONSENT at it, so each stored consent keeps
// the exact words the player agreed to.
export const CONSENT_TEXTS = Object.freeze({
  '2026-11-30': 'Send me occasional Fog City update emails. I can unsubscribe at any time with the link in each email, and delete my data from this menu.',
});

export const CURRENT_CONSENT = '2026-11-30';

// The line under the phone page's "Email me the link" form (waterfront/phone/), by version, and the
// label of its optional tick box. The same rule: never edit a published version.
export const DESKTOP_LINK_TEXTS = Object.freeze({
  '2026-12-04': {
    line: 'We will send one email with the link. We keep your address for up to 30 days after that, then delete it. Every email has a link that removes it at once.',
    notify: 'Also email me when Fog City comes to phones.',
  },
});

export const CURRENT_DESKTOP_LINK = '2026-12-04';
