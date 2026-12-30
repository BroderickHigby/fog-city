// The owner's review of players' requests (issue 721): list the grouped queue, then approve a group
// (one public issue, or "+N more" on its issue), reject it, or reopen it. Plain Node 22.
//
//   node scripts/feedback/review.mjs                     open groups, most asked first   (pnpm feedback)
//   node scripts/feedback/review.mjs rejected | posted | all
//   node scripts/feedback/review.mjs approve <group>     also reject, reopen
//
// FEEDBACK_ADMIN_TOKEN (the Worker's ADMIN_TOKEN secret) comes from the environment, or on a Mac from the
// Keychain (service "fog-city-feedback-admin"), and is never printed. FEEDBACK_URL defaults to the hosted server.
//   security add-generic-password -a "$USER" -s fog-city-feedback-admin -w     (asks for it, hidden)
const URL_BASE = (process.env.FEEDBACK_URL ?? 'https://fog-city-feedback.broderickhigby.workers.dev').replace(/\/$/, '');
import { spawnSync } from 'node:child_process';
const fromKeychain = () => process.platform === 'darwin'
  ? (spawnSync('security', ['find-generic-password', '-s', 'fog-city-feedback-admin', '-w'], { encoding: 'utf8' }).stdout ?? '').trim() : '';
const token = process.env.FEEDBACK_ADMIN_TOKEN || fromKeychain();
const clean = (v) => String(v ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g, '?');

if (token.length < 24) { console.error('Set FEEDBACK_ADMIN_TOKEN (24+ characters), or keep it in the Keychain (see the top of this file).'); process.exit(2); }
if (!/^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1)/.test(URL_BASE)) { console.error('FEEDBACK_URL must be https (or this machine).'); process.exit(2); }
const headers = { authorization: 'Bearer ' + token, 'content-type': 'application/json' };
const [first = 'open', second] = process.argv.slice(2);

if (['approve', 'reject', 'reopen'].includes(first)) {
  const res = await fetch(URL_BASE + '/admin/feedback', { method: 'POST', headers, body: JSON.stringify({ group: Number(second), action: first }) });
  const body = await res.json().catch(() => ({}));
  console.log(res.ok ? (body.issue ? `Posted: ${body.issue.url}` : 'Done.') : `Refused (${res.status}): ${clean(body.message)}`);
  process.exit(res.ok ? 0 : 1);
}
const res = await fetch(`${URL_BASE}/admin/feedback?status=${encodeURIComponent(first)}`, { headers });
const body = await res.json().catch(() => ({}));
if (!res.ok) { console.error(`Refused (${res.status}): ${clean(body.message)}`); process.exit(1); }
if (!body.groups.length) console.log(`No ${first} requests.`);
for (const g of body.groups) {
  console.log(`\n#${g.id}  ${g.count} asked${g.unposted !== g.count ? ` (${g.unposted} new)` : ''}  [${g.status}]${g.issueUrl ? '  ' + g.issueUrl : ''}`);
  for (const s of g.samples) console.log(`   ${s.spoken ? '🎤' : '⌨ '} ${clean(s.text)}`);
}
