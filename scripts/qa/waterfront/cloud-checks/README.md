# Cloud checks

Small one-off scripts behind the numbers of #406: they open a public-release build in Chromium with software
WebGL and print shader-gate counters, first draws, page errors or a screenshot. They are not part of `pnpm verify`.

Build with `node waterfront/build.mjs --public-release /tmp/site-new`, serve that folder on port 4191, make the
folder `/tmp/w` for the pictures, and run for example `node scripts/qa/waterfront/cloud-checks/start.mjs "&opening=1&start=golden-gate"`.
Frame rates from here say nothing about a real computer: use `frame-test.mjs` on one for that.
