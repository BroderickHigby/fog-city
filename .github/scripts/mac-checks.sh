#!/usr/bin/env bash
# Run CI's test suites for one pull request on this machine, then, as a separate step, post the
# "tests-passed" status that main's branch protection requires. Broderick's rule (2026-12-04):
# when his Mac is on, a full pass here counts the same as GitHub's CI, so the PR can merge
# without waiting for GitHub. The CI gate job in .github/workflows/ci.yml posts the same status.
#
#   .github/scripts/mac-checks.sh <PR number>          # test only; records a pass for the head commit
#   .github/scripts/mac-checks.sh --post <PR number>   # post tests-passed, only if that pass is recorded
#
# Testing and posting are separate so the agent permission check can judge the post on its own,
# with the test output in front of it. The test step uses the PR's exact head commit in a clean,
# separate worktree, so local edits never count. A failure records nothing. --post refuses unless
# the PR's current head is the commit that passed.
set -euo pipefail

repo="BroderickHigby/fog-city"
root="$(git rev-parse --show-toplevel)"
passes="$(git -C "$root" rev-parse --git-common-dir)/mac-checks"

if [[ "${1:-}" == "--post" ]]; then
  pr="${2:?usage: mac-checks.sh --post <PR number>}"
  sha="$(gh api "repos/$repo/pulls/$pr" --jq .head.sha)"
  if [[ ! -f "$passes/$sha" ]]; then
    echo "No recorded full pass for PR $pr head $sha. Run: .github/scripts/mac-checks.sh $pr" >&2
    exit 1
  fi
  gh api -X POST "repos/$repo/statuses/$sha" -f state=success -f context=tests-passed \
    -f description="$(cat "$passes/$sha")" >/dev/null
  echo "Posted tests-passed on PR $pr head $sha."
  exit 0
fi

pr="${1:?usage: mac-checks.sh <PR number> | --post <PR number>}"
port="${E2E_PORT:-4197}"

sha="$(gh api "repos/$repo/pulls/$pr" --jq .head.sha)"
echo "PR $pr head $sha"

# macOS TMPDIR is a /var/folders symlink; the public-release build refuses symlinked paths.
tmp="$(cd "${TMPDIR:-/tmp}" && pwd -P)"
work="$tmp/fog-city-mac-checks-$pr"
git -C "$root" fetch -q origin "pull/$pr/head"
git -C "$root" worktree remove --force "$work" 2>/dev/null || true
git -C "$root" worktree add -q --detach "$work" "$sha"
trap 'git -C "$root" worktree remove --force "$work" 2>/dev/null || true' EXIT
cd "$work"

# Same prerequisites rule as CI (repository variable E2E_REQUIRE; unset means empty). On a
# missing variable gh prints the error body to stdout, so keep the output only on success.
E2E_REQUIRE=""
if value="$(gh api "repos/$repo/actions/variables/E2E_REQUIRE" --jq .value 2>/dev/null)"; then
  E2E_REQUIRE="$value"
fi
export E2E_REQUIRE E2E_PORT="$port" CI=true
out="$(cd "$(mktemp -d)" && pwd -P)"

step() { echo; echo "== $1"; shift; "$@"; }
step install pnpm install --frozen-lockfile
gh api "repos/$repo/pulls/$pr" --jq '.body // ""' > "$out/body.md"
git fetch -q origin main
step "tests kept" node .github/scripts/tests-kept.mjs --base origin/main --head HEAD --body "$out/body.md"
step typecheck pnpm typecheck
step "unit tests" pnpm test
step "waterfront native tests" pnpm test:waterfront
step "portable waterfront build" pnpm build:waterfront "$out/waterfront"
step "web build" pnpm build
step "waterfront at a nested URL" node scripts/qa/waterfront/portable-subpath.mjs "$out/waterfront"
step "end-to-end tests" pnpm e2e --workers=1

mkdir -p "$passes"
echo "Every CI suite passed on $(scutil --get ComputerName 2>/dev/null || hostname)" > "$passes/$sha"
echo; echo "All suites passed on $sha. To post tests-passed: .github/scripts/mac-checks.sh --post $pr"
