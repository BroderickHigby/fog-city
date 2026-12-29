// Players' requests as a Cloudflare Worker (issue 721). NOT DEPLOYED: the owner chooses the speech
// service and whether approved requests go to public issues first (see ../README.md).
//
// Bindings and variables (wrangler.jsonc): DB (D1), ALLOWED_ORIGINS (comma-separated game origins).
// Secrets: SALT (any long random text; hashes addresses for the limits), ADMIN_TOKEN (24+ characters;
// the owner's review), GITHUB_TOKEN (optional: a fine-grained token with Issues write on one repo,
// GITHUB_REPO). AI (optional Workers AI binding) turns on speech to text on the server.
// ANTHROPIC_API_KEY (optional secret, a Claude Console key with a spend limit) turns on screening with
// Claude Opus 5.6. FIXER_ON = "1" says a Mac fixer works the queue, so accepted requests are told a time
// (MINUTES_PER_FIX each, default 60).
import { createFeedbackApp } from '../app.mjs';
import { githubIssues } from '../github.mjs';
import Anthropic from '@anthropic-ai/sdk';
import { claudeScreen } from '../screen.mjs';
import { d1Store } from '../store-d1.mjs';

const WHISPER = '@cf/openai/whisper-large-v3-turbo';

export default {
  async fetch(request, env) {
    const transcribe = env.AI ? async (bytes) => {
      const b64 = btoa(String.fromCharCode(...bytes));
      const out = await env.AI.run(WHISPER, { audio: b64, language: 'en' });
      return out?.text ?? '';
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
      screen: env.ANTHROPIC_API_KEY ? claudeScreen({ client: new Anthropic({ apiKey: env.ANTHROPIC_API_KEY }) }) : null,
      fixer: { on: env.FIXER_ON === '1', minutesPerFix: Number(env.MINUTES_PER_FIX) || 60 },
    });
    if (!env.SALT) return new Response('{"error":"setup","message":"Requests are not open yet."}', { status: 503, headers: { 'content-type': 'application/json' } });
    return app(request);
  },
};
