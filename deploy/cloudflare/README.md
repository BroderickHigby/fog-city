# Cloudflare preview

A private copy of the public Waterfront game on Cloudflare Workers static assets. It is the first
step of the move of fogcity.fun from GitHub Pages to Cloudflare. It does not change fogcity.fun:
`wrangler.jsonc` has no route and no custom domain, and the Worker name is `fog-city-preview`.

## What runs

The `Cloudflare preview` job in `.github/workflows/waterfront-pages.yml` runs after a release
build on `main`. It takes the same files that go to GitHub Pages, adds `_headers`, deploys them
with Wrangler, then runs the cold and warm driving probe (`scripts/qa/waterfront/live.mjs`) on the
preview address. The result is the `cloudflare-preview-latency` artifact; compare it with
`public-game-latency` from the same run. The public release does not wait for this job.

The job does nothing until both secrets exist.

## What the owner does once

1. In the Cloudflare dashboard, open **Workers & Pages** one time. This gives the account its
   `workers.dev` address.
2. Create an API token from the template **Edit Cloudflare Workers**, limited to this one account.
3. In the GitHub repo, open **Settings > Secrets and variables > Actions** and add:
   - `CLOUDFLARE_API_TOKEN`: the token.
   - `CLOUDFLARE_ACCOUNT_ID`: the account ID from the Workers & Pages overview page.
4. Run the **Waterfront release** workflow on `main` (Actions > Waterfront release > Run workflow).

The preview address is printed by the `Deploy the preview` step
(`https://fog-city-preview.<account>.workers.dev/`). Anyone with the address can open it, and
`_headers` tells search engines not to list it.

## A release goes out in two steps (`release.sh`)

Cloudflare changes its machines one after the other. For a moment one machine gives the new page
while another still has the build before, so the page's own files answer 404 and the game does not
start. `release.sh` therefore deploys twice:

1. the new files with the pages of the build before (that build's files are still there, `keep-old-builds.mjs`);
2. when every answer has the new files for 30 s without a break, and 30 s more: the new pages.

So a page finds its files in every mix of machines. After the second step the job waits in the same way,
then the driving probe visits. The move of fogcity.fun must use `release.sh` too.

## Cache rules (`_headers`)

- `/assets/*` has a content hash in each file name: one year, immutable.
- Every other file keeps Cloudflare's default (`max-age=0, must-revalidate` with an ETag), so a
  new release is seen at once and an unchanged file costs one small "still current?" request.

## Test it on your computer

```sh
pnpm build:waterfront ./dist-waterfront
cp deploy/cloudflare/_headers ./dist-waterfront/_headers
pnpm dlx wrangler@4.165.0 dev --config deploy/cloudflare/wrangler.jsonc
```

## Not in this step

The move of fogcity.fun (a route or custom domain on a production Worker), the removal of the
`X-Robots-Tag: noindex` line, and one folder for each release. Each needs the owner's approval.

## Test a change on Cloudflare before it reaches main

Run the "Waterfront release" workflow by hand on a branch. It deploys that branch to a
second Worker, `fog-city-preview-test`, and runs the same driving test against it.
The main preview (`fog-city-preview`) and fogcity.fun do not change.
