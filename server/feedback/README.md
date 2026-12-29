# Players' requests (issue 721)

A mic button beside Menu (top right) lets a player say or type what they want to see. Their words go into a
review queue. Nothing reaches GitHub until the owner approves a group of alike requests.

```text
game: mic button ─ ask first ─ record ≤30 s ─ speech to text ─ player checks the words ─ Send
  └─ POST /feedback ─ Worker: tidy, strip personal details, limits ─ D1 queue (grouped by topic)
       └─ owner: pnpm feedback  ─ approve <group> ─ one public issue (player-request, needs-triage)
                                                   or "+N more players asked" on the group's issue
```

What is kept: the cleaned text, its topic words, whether it was spoken, and a salted hash of the address for
the limits. Not kept: audio, IP address, any player name or id.

Limits: 5 an hour and 20 a day per address, 500 a day in all, the same words twice refused, junk refused.

## Screening and the Mac fixer

Each request is screened as it arrives: plain rules first (`screen.mjs` quickScreen: keys, passwords, the
owner's details, orders to the AI, harm), then Claude Opus 5.6 with no tools when `ANTHROPIC_API_KEY` is set.
Verdicts: work on it, answer only, reject. A turned-away request gets the same thanks as any other.

`scripts/feedback/fix-worker.mjs` runs on a Mac as its own macOS user (no keys, no sign-ins). It takes one
accepted request at a time, clones the public repo fresh, has Claude Code judge it first and then fix it with a
test, and opens a **draft** pull request. Players are told a time only when `FIXER_ON=1` and their request was
accepted (60 minutes per accepted request ahead of theirs).

## Status

- The button is **off**: `FEEDBACK.on` in `waterfront/feedback/button.mjs`. Try it with `?feedback=1`.
- The Worker is **not deployed**. See `cloudflare/wrangler.jsonc` for the steps.
- Speech to text defaults to the browser's own (free; Chrome, Edge and Safari; the browser maker hears the
  audio). `speech: 'server'` records instead and sends it to Workers AI Whisper (needs the `ai` binding).

## Try it locally

    pnpm feedback:server                       # memory store on http://localhost:8790
    pnpm dev                                   # then open /waterfront/?feedback=1&feedbackUrl=http://localhost:8790
    FEEDBACK_URL=http://localhost:8790 FEEDBACK_ADMIN_TOKEN=... pnpm feedback

Run the server with `FEEDBACK_ADMIN_TOKEN` set (24+ characters) for the review routes.

Tests: `waterfront/feedback/text.spec-node.mjs` and `server/feedback/test/` (run by `pnpm test:waterfront`).
