// A mailer that sends through Resend's HTTP API: the same { send({ to, subject, text, headers }) }
// shape as the console mailer (mailer.mjs).
//
//   resendMailer({ key, fetch, from })
//     key    the Resend API key. Held in this closure only: never logged, never put in an error.
//     fetch  the fetch function to use (the server passes globalThis.fetch, a test a fake).
//     from   the sender on the verified mail domain, "Fog City <updates@mail.example>".
//
// send() resolves to { id } when Resend takes the mail and rejects with a MailError
// (mailer-shared.mjs) when it does not. The custom headers go through as they are, so the
// List-Unsubscribe and List-Unsubscribe-Post headers reach the recipient's mail program.
import { MailError, checkMessage, checkSender, post, safeToken } from './mailer-shared.mjs';

export const RESEND_URL = 'https://api.resend.com/emails';
const PROVIDER = 'Resend';

export function resendMailer({ key, fetch, from, timeoutMs = 8_000 } = {}) {
  if (typeof key !== 'string' || key.length < 8 || /\s/.test(key)) throw Error('resendMailer: the API key is missing or malformed.');
  if (typeof fetch !== 'function') throw Error('resendMailer: pass the fetch function to use.');
  const sender = checkSender(PROVIDER, from);
  return {
    async send(message) {
      const { to, subject, text, headers } = checkMessage(PROVIDER, message);
      const res = await post(fetch, RESEND_URL, {
        provider: PROVIDER, timeoutMs,
        headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json', 'user-agent': 'fog-city-leaderboard' },
        body: JSON.stringify({ from: sender, to: [to], subject, text, headers }),
      });
      if (!res.ok) {
        const code = safeToken(res.data?.name, [key]);
        throw new MailError(PROVIDER, `HTTP ${res.status}` + (code ? ` (${code})` : ''), { status: res.status, code });
      }
      return { id: safeToken(res.data?.id, [key]) };
    },
  };
}
