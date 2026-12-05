#!/usr/bin/env bash
# Run CI's test suites for one pull request on this machine, and if every one passes, post the
# "tests-passed" status that main's branch protection requires. Broderick's rule (2026-12-04):
# when his Mac is on, a full pass here counts the same as GitHub's CI, so the PR can merge
# without waiting for GitHub. The CI gate job in .github/workflows/ci.yml posts the same status.
#
#   .github/scripts/mac-checks.sh <PR number>
#
# It tests the PR's exact head commit in a clean, separate worktree, so local edits never count.
# A failure posts nothing. If the PR gets a new commit during the run, nothing is posted.
set -euo pipefail

pr="${1:?usage: mac-checks.sh <PR number>}"
repo="BroderickHigby/fog-city"
root="$(git rev-parse --show-toplevel)"
port="${E2E_PORT:-4197}"

sha="$(gh api "repos/$repo/pulls/$pr" --jq .head.sha)"
echo "PR $pr head $sha"

work="${TMPDIR:-/tmp}/fog-city-mac-checks-$pr"
git -C "$root" fetch -q origin "pull/$pr/head"
git -C "$root" worktree remove --force "$work" 2>/dev/null || true
git -C "$root" worktree add -q --detach "$work" "$sha"
trap 'git -C "$root" worktree remove --force "$work" 2>/dev/null || true' EXIT
cd "$work"

# Same prerequisites rule as CI (repository variable E2E_REQUIRE).
export E2E_REQUIRE="$(gh api "repos/$repo/actions/variables/E2E_REQUIRE" --jq .value 2>/dev/null || true)"
export E2E_PORT="$port" CI=true
out="$(mktemp -d)"

step() { echo; echo "== $1"; shift; "$@"; }
step install pnpm install --frozen-lockfile
step typecheck pnpm typecheck
step "unit tests" pnpm test
step "waterfront native tests" pnpm test:waterfront
step "portable waterfront build" pnpm build:waterfront "$out/waterfront"
step "web build" pnpm build
step "waterfront at a nested URL" node scripts/qa/waterfront/portable-subpath.mjs "$out/waterfront"
step "end-to-end tests" pnpm e2e --workers=1

now="$(gh api "repos/$repo/pulls/$pr" --jq .head.sha)"
if [[ "$now" != "$sha" ]]; then
  echo "PR $pr moved to $now during the run; not posting." >&2
  exit 1
fi
gh api -X POST "repos/$repo/statuses/$sha" -f state=success -f context=tests-passed \
  -f description="Every CI suite passed on $(scutil --get ComputerName 2>/dev/null || hostname)" >/dev/null
echo; echo "All suites passed. Posted tests-passed on $sha."
