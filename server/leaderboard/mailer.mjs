// Mail goes out through this interface only: { send({ to, subject, text, headers }) -> Promise }.
// Local runs use the console mailer. A hosted board plugs in a provider adapter with the same
// shape (see README). Tests use the memory mailer.

export function consoleMailer(log = console.log) {
  return {
    async send({ to, subject, text, headers = {} }) {
      // (the address is masked: the console is a log, and no log line holds a whole address)
      log(['--- mail (console mailer: nothing was sent) ---', 'To: ' + String(to).replace(/^(.)[^@]*/, '$1***'), 'Subject: ' + subject,
        ...Object.entries(headers).map(([k, v]) => k + ': ' + v), '', text, '---'].join('\n'));
    },
  };
}

export function memoryMailer() {
  const sent = [];
  return { sent, async send(message) { sent.push(message); } };
}

/** "Fog City <hello@fogcity.fun>" or a bare address -> { email, name }. */
export function parseFrom(from) {
  const m = /^\s*(.*?)\s*<([^<>\s]+@[^<>\s]+)>\s*$/.exec(String(from ?? ''));
  if (m) return { email: m[2], name: m[1].replace(/^"|"$/g, '') };
  return { email: String(from ?? '').trim(), name: '' };
}

/**
 * Resend (resend.com): one HTTPS call per mail. `apiKey` is a secret of the host; `from` must be an
 * address on a domain verified there. A refused send throws with the status only: the error never
 * holds the recipient or the key.
 */
export function resendMailer({ apiKey, from, fetch = globalThis.fetch }) {
  return {
    async send({ to, subject, text, headers = {} }) {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + apiKey, 'content-type': 'application/json' },
        body: JSON.stringify({ from, to: [to], subject, text, headers }),
      });
      if (!res.ok) throw Error('Mail provider refused the send (HTTP ' + res.status + ').');
    },
  };
}

/**
 * Cloudflare Email Service: `binding` is a Worker `send_email` binding (wrangler.jsonc
 * "send_email": [{ "name": "EMAIL" }]); `from` must be on a domain onboarded for Email Sending.
 */
export function cloudflareMailer({ binding, from }) {
  const sender = parseFrom(from);
  return {
    async send({ to, subject, text, headers = {} }) {
      try { await binding.send({ to, from: sender.name ? sender : sender.email, subject, text, headers }); }
      catch (error) { throw Error('Mail provider refused the send (' + String(error?.code ?? 'error') + ').'); }
    },
  };
}
