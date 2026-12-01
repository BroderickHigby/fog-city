// What the provider adapters (mailer-resend.mjs, mailer-ses.mjs) share: checking a message,
// one POST with a time limit, and an error that is safe to print.
//
// Nothing in here logs. An adapter fails by throwing a MailError, and app.mjs prints errors it
// does not know with console.error, so a MailError carries only the provider's name, the HTTP
// status and a short error code. It never carries the provider key, the recipient's address,
// the mail text (which holds the confirm link) or the provider's own message (which may repeat
// any of them).

export class MailError extends Error {
  constructor(provider, reason, { status = null, code = null } = {}) {
    super(`${provider} did not take the mail: ${reason}`);
    this.name = 'MailError';
    this.provider = provider;
    this.status = status;
    this.code = code;
  }
}

const HEADER_NAME = /^[A-Za-z0-9-]{1,64}$/;
const LINE_BREAK = /[\r\n\0]/;

/** A short provider error code that is safe to print (letters, digits, "_", ".", "-"), or null. */
export function safeToken(value, secrets = []) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_.-]{1,60}$/.test(value)) return null;
  return secrets.some((s) => s && value.includes(s)) ? null : value;
}

/** The sender: "Name <address>" or a bare address, on one line. */
export function checkSender(provider, from) {
  if (typeof from !== 'string' || !/^[^\r\n\0]{0,100}?<?[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+>?$/.test(from.trim()))
    throw Error(`${provider}: "from" must be a sender such as "Fog City <updates@mail.example>".`);
  return from.trim();
}

/** The message, checked. One recipient, one-line subject and header values; nothing is echoed in an error. */
export function checkMessage(provider, message) {
  const bad = (what) => { throw new MailError(provider, 'the message has ' + what, { code: 'bad_message' }); };
  const { to, subject, text, headers = {} } = message ?? {};
  if (typeof to !== 'string' || !/^[^\s<>,;"]+@[^\s<>,;"@]+$/.test(to)) bad('no single plain recipient');
  if (typeof subject !== 'string' || !subject || subject.length > 200 || LINE_BREAK.test(subject)) bad('no one-line subject');
  if (typeof text !== 'string' || !text) bad('no text');
  if (!headers || typeof headers !== 'object' || Array.isArray(headers)) bad('headers that are not an object');
  const list = Object.entries(headers);
  if (list.length > 15) bad('too many headers');
  for (const [name, value] of list) {
    if (!HEADER_NAME.test(name)) bad('a header name that is not plain');
    if (typeof value !== 'string' || !value || value.length > 800 || LINE_BREAK.test(value)) bad('a header value that is not one line');
  }
  return { to, subject, text, headers: Object.fromEntries(list) };
}

/**
 * One POST through the given fetch. Resolves to { status, ok, data, header(name) } for any HTTP
 * answer (data is the parsed JSON body, or null). Rejects with a MailError when the request
 * does not get through or no answer comes in time. Redirects are refused, so the key is never
 * sent anywhere but the provider's own address.
 */
export async function post(fetch, url, { provider, headers, body, timeoutMs }) {
  let res, text;
  try {
    res = await fetch(url, { method: 'POST', headers, body, redirect: 'error', signal: AbortSignal.timeout(timeoutMs) });
    text = await res.text();
  } catch (error) {
    const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
    const why = safeToken(error?.cause?.code ?? error?.code);
    throw new MailError(provider, timedOut ? `no answer in ${timeoutMs} ms` : 'the request did not get through' + (why ? ` (${why})` : ''),
      { code: timedOut ? 'timeout' : 'network' });
  }
  let data = null;
  try { data = JSON.parse(text); } catch { /* not JSON: the status alone decides */ }
  return {
    status: res.status,
    ok: res.status >= 200 && res.status < 300,
    data: data && typeof data === 'object' ? data : null,
    header: (name) => { try { return res.headers?.get?.(name) ?? null; } catch { return null; } },
  };
}
