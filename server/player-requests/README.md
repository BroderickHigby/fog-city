# Player requests

The microphone button in the game ([waterfront/voice-requests](../../waterfront/voice-requests/index.js)) sends what a
player wants to this Worker. A job makes each request a GitHub issue.

```text
game: Record ──sound──▶ POST /transcribe ──▶ Workers AI (Whisper) ──words──▶ game: read, correct
game: Send ───words───▶ POST /requests ───▶ cleaned, checked ───▶ D1 table `requests`
                                                                        │  every half hour
GitHub issue, label "from players" ◀── scripts/requests/file-issues.mjs ◀┘  (GitHub Actions)
```

The Worker is public, so it holds no key to the repository. The job reads the table with the Cloudflare secrets that the
deploys already use, and writes issues with its own run's token.

| | Live | Test copy |
|---|---|---|
| Worker and database | `fog-city-requests` | `fog-city-requests-test` |
| Deployed from | `main` | a pull request, or a manual run on a branch |
| Its requests become issues | yes | no |

## Rules

- **Sound** is never stored. **Words** are cleaned before they are stored ([words.mjs](./words.mjs)): links, email
  addresses, phone numbers, @names and Markdown go out, and offensive words are refused.
- **Limits** ([worker.mjs](./worker.mjs), `LIMITS`): 20 recordings and 10 requests an hour for one address. All players
  together: 120 minutes of speech and 300 requests a day. Workers AI gives about 200 minutes a day free of charge, so the
  speech limit keeps this free. After it, players can still type.
- **Repeats** go into the open issue that says the same, which counts them. A closed issue takes no more.
- **At most 20 new issues a run.** The rest waits for the next run.
- A filed request leaves the database after 30 days.

## Run and test

```sh
pnpm test:requests
pnpm requests            # this server on 127.0.0.1:8793, with a stand-in for the speech model
pnpm dev                 # then open http://localhost:5173/waterfront/?requests=1
```

To see what waits, or to throw something out before it is filed:

```sh
pnpm dlx wrangler@4.165.0 d1 execute fog-city-requests --remote --command "SELECT id, words FROM requests WHERE filed_at IS NULL"
pnpm dlx wrangler@4.165.0 d1 execute fog-city-requests --remote --command "DELETE FROM requests WHERE id = '<id>'"
```

To stop it all at once, empty the `fog-city-requests` tag in [index.html](../../waterfront/index.html): the button goes.
To stop only the issues, disable the workflow "Player requests to issues".
