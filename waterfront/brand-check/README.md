# No real brands on signs

The game shows no real businesses, operators, sponsors or products (CLAUDE.md, content rules).
In Dec 2026 every real name on Waterfront signs was replaced with an invented one: canvas-drawn
signs, sign and sight data, the 3,500 street storefront names, and painted textures.

- `real-names.mjs` lists the real names that were removed. Add to it whenever another is found.
- `brand-names.spec-node.mjs` fails if any of them comes back in a quoted string the game can show.

Painted textures can't be checked by a text test. When you add or regenerate a sign texture, look
at it and use invented names. Note: some Blender/atlas generator scripts under `assets/blender/`
still draw the old real names (e.g. the ballpark atlas); don't re-run them without fixing the text.
