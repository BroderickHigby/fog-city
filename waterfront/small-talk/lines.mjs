// What people say when the player on foot talks to them. At most 12 words each: read in one look (lines.spec-node.mjs
// holds that). San Francisco in about five years: robotaxis, startups, fog, hills, rent. Punch up, never at a person.

export const LINES = Object.freeze({
  street: [
    'My robotaxi took the scenic route. It wanted a better rating.',
    'I moved here for the weather. Which block has it?',
    'My startup makes nothing. Investors love how focused we are.',
    'I walked up that hill. My legs filed a complaint.',
    'My toaster has a waitlist now.',
    'I pay rent for the closet. The coat lives there.',
    'I pitched my idea to a parking meter. It wanted equity.',
    'The fog has a name. It also has a podcast.',
    'Sunny? Give it four minutes.',
    'I have three jackets on. It is summer.',
    'My fridge joined a union. No ice on weekends.',
    'I found parking in March. I am never leaving.',
    'My meditation app sent me an angry reminder.',
    'I got lost on a one-way street. Twice.',
    'My doorbell got funding before I did.',
    'Downhill is free. Uphill is a subscription.',
  ],
  dog: [
    'He has more followers than me. He earned them.',
    'She only sits for investors.',
    'He is not lost. He is exploring the market.',
    'Her raincoat cost more than my couch.',
    'He barks at robotaxis. They always apologize.',
    'We walk uphill. He makes me carry him down.',
  ],
  vendor: [
    'Fresh today! The price is also fresh.',
    'One peach, or a small house? Same price.',
    'This tomato has a backstory. Got an hour?',
    'It is local. I can see the farm from here. Almost.',
    'Free samples! Free opinions, too.',
    'No app needed. You just hand me money. Vintage!',
  ],
  shopper: [
    'I came for one lemon. This is my third bag.',
    'The cheese lady knows my secrets.',
    'I had six samples. That counts as lunch.',
    'I came for the bread. I stayed for the bread.',
    'My tote bag has its own tote bag.',
  ],
  park: [
    'We booked this grass three weeks ago.',
    'This is my office now. The ceiling is great.',
    'I came to unplug. My blanket has Wi-Fi.',
    'Careful, that squirrel does venture capital.',
    'The picnic was my idea. The wind was not.',
    'I am doing nothing today, and I am behind schedule.',
  ],
  cliff: [
    'The ocean view is free. The chair is extra.',
    'I came to see the seals. They came to see me.',
    'Is it 1896, or is the signal just bad here?',
    'My hat flew to Oakland. It never called.',
    'You can see Japan from here. On a very good day.',
    'Tea at four, fog at five. Every day.',
  ],
  baths: [
    'The water is warm. The ocean next door is lying.',
    'Seven pools, and I still found the cold one.',
    'My swimsuit is wool. So is my regret.',
    'Do you like the slide? It does not like me.',
    'I came for a swim. I stayed for the organ music.',
  ],
  again: [
    'You again! I knew it. I should charge for this.',
    'Still me. Still cold.',
    'We should stop meeting like this.',
    'I am all out of wisdom. Try the next person.',
  ],
});

/** Words fit the person first; a person of a small group also knows what the street talks about. */
const OWN = new Set(['cliff', 'baths']);
export const KEEP = 10;

/** A line for a person of `kind` that is not among the last ones: { key, text }. `random` gives [0, 1). */
export function pickLine(kind, recent, { again = false, random = Math.random } = {}) {
  const fresh = (name) => LINES[name].map((text, i) => ({ key: name + ':' + i, text })).filter((l) => !recent.includes(l.key));
  let list = again ? fresh('again') : [];
  if (!list.length) list = fresh(LINES[kind] ? kind : 'street');
  if (!list.length) list = OWN.has(kind) ? fresh('cliff').concat(fresh('baths')) : [];
  if (!list.length) list = fresh('street');
  return list[Math.min(list.length - 1, Math.floor(random() * list.length))];
}
