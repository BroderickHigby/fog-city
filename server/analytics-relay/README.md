# Analytics relay

A Cloudflare Worker that forwards the Waterfront game's PostHog requests to `us.i.posthog.com`
(and `/static/` to `us-assets.i.posthog.com`). Many ad blockers block posthog.com, so without it
those visitors are never counted. It passes only PostHog's ingestion paths, strips cookies,
forwards the visitor's address for PostHog's country counts, and stores nothing.

The game uses it through `data-host` on the `fog-city-analytics` meta tag in
[waterfront/index.html](../../waterfront/index.html). The **Analytics relay on Cloudflare** workflow
deploys `fog-city-relay` from main and a `fog-city-relay-test` copy from pull requests.

```sh
node --test server/analytics-relay/*.spec-node.mjs
```
