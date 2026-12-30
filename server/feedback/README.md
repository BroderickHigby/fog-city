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

## Evaluation, the owner's Allow, and the Mac fixer

No extra money is spent: the owner's Mac pays for Claude from the monthly API credit included in the owner's
Claude plan (a key from that Console organization, in a workspace with a spend limit, auto-reload off, kept in
the fixer user's Keychain). When the credit runs out the Mac pauses. No AI runs on the server. The server only applies plain rules (`screen.mjs` quickScreen: keys, passwords, the owner's
details, orders to the AI, harm) and replies at once. A turned-away request gets the same thanks as any other.

`scripts/feedback/fix-worker.mjs` runs on the owner's Mac as its own macOS user (no keys or sign-ins except that
Keychain key). It asks the server for one step at a time:

1. **Evaluate** a new request: `claude -p` with no tools answers in a fixed JSON shape whether it is real,
   harmless, only about Fog City and not after anyone's private information. Any raised flag rejects.
2. A passed request **emails the owner** Allow and Reject links (Cloudflare Email Routing, free). Opening a link
   only shows a button, so a mail app that previews links cannot press it.
3. **Build** it meanwhile in a fresh clone of the public repo, test first, and commit on a local branch. Nothing
   is pushed.
4. After **Allow**: check the diff for keys and tokens, push the branch and open a **draft** pull request for the
   owner to review. With a GitHub token set, Allow also posts the request's public issue.

The server caps the Mac at 30 evaluations and 6 fixes a day. Players are told a time only while the Mac is
running (it asked for work in the last 15 minutes): 60 minutes per request ahead of theirs.

## Status

- Step 1 (Dec 30): the button is **on** for mouse and keyboard players (`FEEDBACK.on`); touch-first screens
  keep it off unless `?feedback=1`; `?feedback=0` hides it. Requests are stored, cleaned and limited, and the
  player is thanked with no promise of a time or a fix (no Mac is working the queue yet).
- Read new requests with `pnpm feedback` (token from the environment or the Mac's Keychain).
- Step 2: the Mac fixer and the owner's Allow email, once the fixer's macOS user and the Cloudflare email check
  are done.
- Speech to text is the browser's own (free; Chrome, Edge and Safari; some browsers send the sound to their
  maker). `speech: 'server'` records instead and sends it to Workers AI Whisper (needs the `ai` binding).

## Try it locally

    pnpm feedback:server                       # memory store on http://localhost:8790
    pnpm dev                                   # then open /waterfront/?feedback=1&feedbackUrl=http://localhost:8790
    FEEDBACK_URL=http://localhost:8790 FEEDBACK_ADMIN_TOKEN=... pnpm feedback

Run the server with `FEEDBACK_ADMIN_TOKEN` set (24+ characters) for the review routes.

Tests: `waterfront/feedback/text.spec-node.mjs` and `server/feedback/test/` (run by `pnpm test:waterfront`).
