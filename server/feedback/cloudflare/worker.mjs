// Players' requests as a Cloudflare Worker (issue 721). NOT DEPLOYED yet.
//
// No AI runs here and nothing bills per request: the owner's Mac evaluates and fixes requests with
// Claude Code, paid from the API credit included in the owner's plan (scripts/feedback/fix-worker.mjs).
//
// Bindings and variables (wrangler.jsonc): DB (D1), ALLOWED_ORIGINS (comma-separated game origins),
// PUBLIC_URL (this Worker's address, for the email's links). Secrets: SALT (any long random text; hashes
// addresses for the limits), ADMIN_TOKEN (24+ characters; the owner's review and the Mac's queue),
// GITHUB_TOKEN (optional: a fine-grained token with Issues write on GITHUB_REPO, for the public issue
// posted on Allow). AI (optional Workers AI binding) turns on speech to text on the server.
// OWNER_MAIL (optional send_email binding, Cloudflare Email Routing, free) with MAIL_FROM (an address on
// a domain routed by Cloudflare) and MAIL_TO (the owner's verified address, a secret: never in this repo)
// emails the owner an Allow / Reject message for each request the Mac's check passes.
import { createFeedbackApp } from '../app.mjs';
import { githubIssues } from '../github.mjs';
import { d1Store } from '../store-d1.mjs';

const WHISPER = '@cf/openai/whisper-large-v3-turbo';

/** A plain-text email as raw MIME, for the send_email binding. */
export function rawEmail({ from, to, subject, text, id = crypto.randomUUID() }) {
  const clean = (s) => String(s).replace(/[\r\n]+/g, ' ');
  return [`From: Fog City requests <${clean(from)}>`, `To: ${clean(to)}`, `Subject: ${clean(subject)}`, `Message-ID: <${id}@${clean(from).split('@')[1]}>`,
    `Date: ${new Date().toUTCString()}`, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: 8bit', '', text].join('\r\n');
}

export default {
  async fetch(request, env) {
    if (!env.SALT) return new Response('{"error":"setup","message":"Requests are not open yet."}', { status: 503, headers: { 'content-type': 'application/json' } });
    const transcribe = env.AI ? async (bytes) => {
      const b64 = btoa(String.fromCharCode(...bytes));
      const out = await env.AI.run(WHISPER, { audio: b64, language: 'en' });
      return out?.text ?? '';
    } : null;
    const notify = env.OWNER_MAIL && env.MAIL_FROM && env.MAIL_TO ? async ({ subject, text }) => {
      const { EmailMessage } = await import('cloudflare:email');
      await env.OWNER_MAIL.send(new EmailMessage(env.MAIL_FROM, env.MAIL_TO, rawEmail({ from: env.MAIL_FROM, to: env.MAIL_TO, subject, text })));
    } : null;
    const app = createFeedbackApp({
      store: d1Store(env.DB),
      config: {
        origins: String(env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
        adminToken: String(env.ADMIN_TOKEN ?? ''),
        salt: String(env.SALT ?? ''),
      },
      github: githubIssues({ token: env.GITHUB_TOKEN, repo: env.GITHUB_REPO }),
      transcribe,
      notify,
      publicUrl: String(env.PUBLIC_URL ?? new URL(request.url).origin),
      fixer: { minutesPerFix: Number(env.MINUTES_PER_FIX) || 60 },
    });
    return app(request);
  },
};
