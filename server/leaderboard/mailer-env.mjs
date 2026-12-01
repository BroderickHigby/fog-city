// Which mailer the server uses, from the environment:
//
//   MAIL_SENDER  "console" (the default: mail is printed, nothing is sent), "resend" or "ses"
//   MAIL_KEY     the provider key (resend: the API key; ses: "<access key id>:<secret access key>")
//   MAIL_FROM    the sender on the verified mail domain, "Fog City <updates@mail.example>"
//   MAIL_REGION  ses only: the SES region (default us-west-2)
//
// In production the console mailer is refused: it would print each player's address and confirm
// link to the log and send nothing. Returns { mailer, label }; the label names the sender and
// never the key.
import { consoleMailer } from './mailer.mjs';
import { resendMailer } from './mailer-resend.mjs';
import { sesMailer } from './mailer-ses.mjs';

export function mailerFromEnv(env = process.env, { fetch = globalThis.fetch } = {}) {
  const sender = (env.MAIL_SENDER ?? '').trim().toLowerCase() || 'console';
  if (sender === 'console') {
    if (env.NODE_ENV === 'production') throw Error('MAIL_SENDER must be "resend" or "ses" in production (the console mailer sends nothing and prints addresses to the log).');
    return { mailer: consoleMailer(), label: 'mail goes to this console' };
  }
  if (sender !== 'resend' && sender !== 'ses') throw Error('MAIL_SENDER must be "console", "resend" or "ses".');
  if (!env.MAIL_KEY) throw Error(`MAIL_KEY must be set when MAIL_SENDER is "${sender}".`);
  if (!env.MAIL_FROM) throw Error(`MAIL_FROM must be set when MAIL_SENDER is "${sender}".`);
  const options = { key: env.MAIL_KEY, fetch, from: env.MAIL_FROM };
  return sender === 'resend'
    ? { mailer: resendMailer(options), label: 'mail goes out through Resend' }
    : { mailer: sesMailer({ ...options, region: env.MAIL_REGION || 'us-west-2' }), label: 'mail goes out through SES' };
}
