#!/bin/bash
# Makes the key that signs each new game for the Mac app (macos/README.md, "The newest game"). The owner of the repository runs
# it once on their own Mac, with a double-click. The private half of the key goes to two places:
#   - the login keychain of this Mac, as "Fog City update key", because GitHub never shows a secret again
#   - GitHub, as the secret MAC_UPDATE_KEY of the repository: each release of the website signs its list of files with it
# It is never on the screen, in a file, or in the arguments of a program. The public half is no secret: it goes into
# macos/Info.plist (FogCityUpdateKeys), and the script writes it to public-key.txt beside itself.
# A second run makes no second key. It gives GitHub the same one again.
set -euo pipefail
for program in node gh security; do
  command -v "$program" > /dev/null || { echo "This Mac has no \"$program\" program."; exit 1; }
done
FOG_CITY_KEY_FOLDER=$(cd "$(dirname "$0")" && pwd) node --input-type=module - <<'JS'
import { spawnSync } from 'node:child_process';
import { createPrivateKey, createPublicKey, generateKeyPairSync } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const REPOSITORY = process.env.FOG_CITY_REPOSITORY || 'BroderickHigby/fog-city', SECRET = 'MAC_UPDATE_KEY', NAME = 'Fog City update key';
const run = (program, args, input = '') => spawnSync(program, args, { input, encoding: 'utf8' });
const stop = (line) => { console.log(line); process.exit(1); };
/** The private half from the keychain (base64 of its PKCS #8 form), or nothing. */
const kept = () => { const answer = run('security', ['find-generic-password', '-a', 'fog-city', '-s', NAME, '-w']); return answer.status === 0 ? answer.stdout.trim() : ''; };

const secrets = run('gh', ['secret', 'list', '--repo', REPOSITORY]);
if (secrets.status !== 0) stop('GitHub does not answer to this Mac. Open Terminal, type "gh auth login", sign in, and double-click this file again.\n' + secrets.stderr.trim());
let key = kept();
if (!key) {
  if (secrets.stdout.split('\n').some((line) => line.split(/\s/)[0] === SECRET)) stop('GitHub has a key already, and it is not in the keychain of this Mac. Nothing was changed: a new key would cut off the apps that are out there.');
  key = generateKeyPairSync('ed25519').privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64');
  run('security', ['-i'], `add-generic-password -a fog-city -s "${NAME}" -w ${key}\n`); // (-i: the command comes in the input, so no list of programs shows the key)
  if (kept() !== key) stop('The keychain did not take the key. Nothing was sent to GitHub.');
}
const sent = run('gh', ['secret', 'set', SECRET, '--repo', REPOSITORY], key);
if (sent.status !== 0) stop('GitHub did not take the key. It is in the keychain of this Mac: double-click this file again later.\n' + sent.stderr.trim());
const open = Buffer.from(createPublicKey(createPrivateKey({ key: Buffer.from(key, 'base64'), format: 'der', type: 'pkcs8' })).export({ format: 'jwk' }).x, 'base64url').toString('base64');
fs.writeFileSync(path.join(process.env.FOG_CITY_KEY_FOLDER, 'public-key.txt'), open + '\n');
console.log(`\nDone. The key is in the keychain of this Mac and on GitHub.\nThe public half (no secret): ${open}\n\nYou can close this window.`);
JS
