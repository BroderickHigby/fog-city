#!/bin/bash
# Archive Fog City for the App Store and hand it to App Store Connect.
#   FogCityGame  the iPhone and iPad app     FogCityMac  the Mac app
# Both use the bundle ID fun.fogcity.player, so one App Store record sells both (Universal Purchase).
#
# The archive carries a built game: the iPhone and iPad app the small race (waterfront/phone-race), the Mac app the full
# game in its App Store edition, which has its own songs, ballpark signs, shop names and menu links
# (waterfront/app-store/edition.mjs). When FOG_CITY_SITE_DIR is not set, the script builds that game from
# this checkout, and the game's release.json names the commit. Signing is
# automatic for the team FOG_CITY_TEAM: Xcode makes or gets the distribution certificate and the App
# Store profile. Xcode uses the team's Apple Account (Xcode > Settings > Accounts), or an App Store
# Connect API key when FOG_CITY_ASC_KEY_ID and FOG_CITY_ASC_ISSUER_ID are set. The key file is
# ~/.appstoreconnect/private_keys/AuthKey_<key ID>.p8 (or FOG_CITY_ASC_KEY_PATH). The script gives
# Xcode the path of the file and never reads the key.
#
# An API key without the Admin role can archive and upload, but it cannot sign with a certificate that
# Apple keeps ("Cloud signing permission error"). Then the App Store signature needs a distribution
# certificate and an App Store profile that are on this Mac:
#   FOG_CITY_PROFILE      the profile's name, for fun.fogcity.player
#   FOG_CITY_CERTIFICATE  the certificate's name or SHA-1 hash (security find-identity -v -p codesigning)
#   FOG_CITY_INSTALLER_CERTIFICATE  the Mac app only: the certificate that signs its .pkg
#
#   export (default)   write the signed .ipa (iPhone and iPad) or .pkg (Mac) to OUTPUT/export
#   upload             send it to App Store Connect. After Apple processes it (about 5 to 30 minutes)
#                      it shows in TestFlight, and it can be chosen for App Review.
#   FOG_CITY_BUILD     the build number (default: the UTC date and time, as in macos/package.sh). It
#                      must be higher than the last build sent for the same version.
#   FOG_CITY_DRY_RUN=1 write the export options and print the commands, but run nothing.
#   DEVELOPER_DIR      the Xcode to use (default: xcode-select). An upload stops when it is a beta;
#                      FOG_CITY_ALLOW_BETA_XCODE=1 sends it anyway, for TestFlight only.
set -euo pipefail
usage() {
  echo "Usage: FOG_CITY_TEAM=TEAM_ID [FOG_CITY_SITE_DIR=BUILT_GAME] ios/app-store.sh FogCityGame|FogCityMac EMPTY_OUTPUT_DIRECTORY [export|upload]" >&2
  exit 2
}
fail() { echo "$1" >&2; exit 2; }
[[ $# -ge 2 && $# -le 3 ]] || usage
scheme=$1
mode=${3:-export}
case "$scheme" in
  FogCityGame) destination='generic/platform=iOS'; app_name=FogCityGame.app; game_path=Game ;;
  FogCityMac) destination='generic/platform=macOS'; app_name='Fog City.app'; game_path=Contents/Resources/Game ;;
  *) usage ;;
esac
[[ "$mode" == export || "$mode" == upload ]] || usage
team=${FOG_CITY_TEAM:-}
[[ "$team" =~ ^[A-Z0-9]{10}$ ]] || fail "Set FOG_CITY_TEAM to the team's 10-character Apple team ID."
dry=${FOG_CITY_DRY_RUN:-}
root=$(cd "$(dirname "$0")/.." && pwd)
mkdir -p "$2"
out=$(cd "$2" && pwd)
[[ -z "$(ls -A "$out")" ]] || fail "Output directory must be empty."

build=${FOG_CITY_BUILD:-}
if [[ -z "$build" ]]; then
  stamp=$(date -u +%y%m%d%H%M)
  build="${stamp:0:6}.$((10#${stamp:6:4}))"
fi
[[ "$build" =~ ^[0-9]+(\.[0-9]+){0,2}$ ]] || fail "FOG_CITY_BUILD must be one to three whole numbers joined by periods."

auth=()
key_id=${FOG_CITY_ASC_KEY_ID:-}
issuer=${FOG_CITY_ASC_ISSUER_ID:-}
if [[ -n "$key_id$issuer" ]]; then
  [[ "$key_id" =~ ^[A-Z0-9]{10}$ ]] || fail "FOG_CITY_ASC_KEY_ID must be the 10-character key ID from App Store Connect."
  [[ "$issuer" =~ ^[0-9a-fA-F]{8}-([0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}$ ]] || fail "FOG_CITY_ASC_ISSUER_ID must be the issuer ID (a UUID) from App Store Connect."
  key=${FOG_CITY_ASC_KEY_PATH:-$HOME/.appstoreconnect/private_keys/AuthKey_$key_id.p8}
  [[ -f "$key" || -n "$dry" ]] || fail "No API key file at $key"
  auth=(-authenticationKeyPath "$key" -authenticationKeyID "$key_id" -authenticationKeyIssuerID "$issuer")
fi

# The App Store signature: by Xcode (automatic), or with a certificate and a profile on this Mac.
xml() { sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g' <<< "$1"; }
signing='  <key>signingStyle</key><string>automatic</string>'
signed='signed by Xcode (automatic)'
profile=${FOG_CITY_PROFILE:-}
certificate=${FOG_CITY_CERTIFICATE:-}
installer=${FOG_CITY_INSTALLER_CERTIFICATE:-}
if [[ -n "$profile$certificate$installer" ]]; then
  [[ -n "$profile" && -n "$certificate" ]] || fail "Set FOG_CITY_PROFILE and FOG_CITY_CERTIFICATE together, or neither (automatic signing)."
  [[ "$scheme" != FogCityMac || -n "$installer" ]] || fail "The Mac app's .pkg needs FOG_CITY_INSTALLER_CERTIFICATE too."
  signed="signed with the profile \"$profile\""
  signing="  <key>signingStyle</key><string>manual</string>
  <key>signingCertificate</key><string>$(xml "$certificate")</string>
  <key>provisioningProfiles</key><dict><key>fun.fogcity.player</key><string>$(xml "$profile")</string></dict>"
  [[ "$scheme" != FogCityMac ]] || signing+="
  <key>installerSigningCertificate</key><string>$(xml "$installer")</string>"
fi

# App Review refuses an app built with a beta Xcode (TestFlight takes it). A beta's build number has
# a 5 before its last three digits and a letter at the end (27A5209h); a release's has not (27B52).
if command -v xcodebuild > /dev/null; then
  developer=${DEVELOPER_DIR:-$(xcode-select -p 2> /dev/null || true)}
  xcode=$(xcodebuild -version 2> /dev/null | paste -s -d ' ' - || true)
  echo "Xcode: $xcode ($developer)"
  beta='Build version [0-9]+[A-Z]5[0-9]{3}[a-z]'
  if [[ "$xcode" =~ $beta || "$developer" == *[Bb]eta* ]]; then
    [[ "$mode" != upload || "${FOG_CITY_ALLOW_BETA_XCODE:-}" == 1 ]] ||
      fail "This Xcode is a beta, and App Review does not take an app built with it. Set DEVELOPER_DIR to a released Xcode (FOG_CITY_ALLOW_BETA_XCODE=1 sends a build for TestFlight only)."
    echo "Note: this Xcode is a beta. App Review does not take an app built with it."
  fi
elif [[ -z "$dry" ]]; then
  fail "No xcodebuild: run this on a Mac with Xcode."
fi

# An upload names one commit: the app and the game inside it both come from it.
commit=$(git -C "$root" --no-optional-locks rev-parse HEAD)
if [[ -n "$(git -C "$root" --no-optional-locks status --porcelain)" ]]; then
  [[ "$mode" != upload || "${FOG_CITY_ALLOW_CHANGES:-}" == 1 ]] ||
    fail "This checkout has changes that are not committed. Upload a build of a commit (FOG_CITY_ALLOW_CHANGES=1 lets it through)."
  echo "Note: this checkout has changes that are not committed."
fi

# step NAME COMMAND...: run COMMAND, keep its output in NAME.log, show the end of it on failure.
step() {
  local log="$out/$1.log"
  shift
  if [[ -n "$dry" ]]; then
    printf '%q ' "$@"
    echo
    return
  fi
  if ! "$@" > "$log" 2>&1; then
    tail -40 "$log" >&2
    echo "Failed; see $log" >&2
    exit 1
  fi
}

site=${FOG_CITY_SITE_DIR:-}
if [[ -z "$site" ]]; then
  [[ -d "$root/node_modules" || -n "$dry" ]] || fail "Run pnpm install --frozen-lockfile first, or set FOG_CITY_SITE_DIR to a built game."
  site="$out/site"
  if [[ "$scheme" == FogCityGame ]]; then
    step site-build node "$root/waterfront/phone-race/build.mjs" "$site"
  else
    step site-build node "$root/waterfront/build.mjs" --public-release --app-store --check-host-limits "$site"
    step site-stamp node "$root/scripts/qa/waterfront/stamp-pages.mjs" "$site" "$commit"
  fi
else
  need() { [[ -s "$site/$1" ]] || fail "$2"; }
  for required in index.html release.json; do need "$required" "Incomplete built game in FOG_CITY_SITE_DIR: missing $required"; done
  if [[ "$scheme" == FogCityGame ]]; then
    need street/street-list.json "The iPhone and iPad app carries the small race, and the game in FOG_CITY_SITE_DIR is another one. Build it with: node waterfront/phone-race/build.mjs EMPTY_DIRECTORY"
  else
    need city-assets/tiles/sf/roads.json "Incomplete built game in FOG_CITY_SITE_DIR: missing city-assets/tiles/sf/roads.json"
    need app-store.json "The game in FOG_CITY_SITE_DIR is the website's. Build it with --app-store (waterfront/app-store/edition.mjs)."
  fi
  site=$(cd "$site" && pwd)
  grep -q "\"$commit\"" "$site/release.json" || echo "Note: the game in FOG_CITY_SITE_DIR was not built from this commit ($commit)."
fi

cat > "$out/ExportOptions.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>method</key><string>app-store-connect</string>
  <key>destination</key><string>$mode</string>
  <key>teamID</key><string>$team</string>
$signing
  <key>uploadSymbols</key><true/>
  <key>manageAppVersionAndBuildNumber</key><false/>
</dict>
</plist>
PLIST

echo "Archive $scheme, build $build, team $team, commit $commit"
echo "Export options: app-store-connect, destination $mode, $signed (ExportOptions.plist)"
archive="$out/$scheme.xcarchive"
# The project signs a local build to run on this Mac only (no team in the repository). An archive
# gets the team and automatic development signing here; the export puts the App Store signature on it.
step archive xcodebuild archive -project "$root/ios/FogCity.xcodeproj" -scheme "$scheme" \
  -configuration Release -destination "$destination" -archivePath "$archive" \
  -allowProvisioningUpdates ${auth[@]+"${auth[@]}"} \
  DEVELOPMENT_TEAM="$team" CODE_SIGN_STYLE=Automatic CODE_SIGN_IDENTITY="Apple Development" \
  CURRENT_PROJECT_VERSION="$build" FOG_CITY_SITE_DIR="$site"

if [[ -z "$dry" ]]; then
  app="$archive/Products/Applications/$app_name"
  plist="$app/Info.plist"
  [[ "$scheme" == FogCityGame ]] || plist="$app/Contents/Info.plist"
  [[ -s "$app/$game_path/release.json" ]] || { echo "The archive carries no game: $app/$game_path" >&2; exit 1; }
  version=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$plist")
  bundle_build=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' "$plist")
  [[ "$bundle_build" == "$build" ]] || { echo "The archive has build $bundle_build, not $build." >&2; exit 1; }
  signer=$(codesign -dv "$app" 2>&1 | sed -n 's/^TeamIdentifier=//p')
  [[ "$signer" == "$team" ]] || { echo "The archive is signed for team '$signer', not $team." >&2; exit 1; }
  echo "Archived version $version ($bundle_build), game $(cat "$app/$game_path/release.json")"
fi

step export xcodebuild -exportArchive -archivePath "$archive" -exportPath "$out/export" \
  -exportOptionsPlist "$out/ExportOptions.plist" -allowProvisioningUpdates ${auth[@]+"${auth[@]}"}

if [[ -n "$dry" ]]; then exit 0; fi
if [[ "$mode" == upload ]]; then
  echo "Sent to App Store Connect. The build shows in TestFlight after Apple processes it."
else
  find "$out/export" -maxdepth 1 \( -name '*.ipa' -o -name '*.pkg' \) -exec du -h {} +
fi
