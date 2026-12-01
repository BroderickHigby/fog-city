// A mailer that sends through Amazon SES (the v2 SendEmail call) with plain fetch: no SDK. The
// same { send({ to, subject, text, headers }) } shape as the console mailer (mailer.mjs).
//
//   sesMailer({ key, fetch, from, region })
//     key     the credential of a sender that may only send mail: "<access key id>:<secret access key>"
//             (one string, the form kept in the /fog-city/board/MAIL_KEY parameter), or
//             { accessKeyId, secretAccessKey, sessionToken? }. Held in this closure only: never
//             logged, never put in an error.
//     fetch   the fetch function to use (the server passes globalThis.fetch, a test a fake).
//     from    the sender on the verified mail domain, "Fog City <updates@mail.example>".
//     region  the SES region, default us-west-2.
//
// The request is signed with AWS Signature Version 4 (signV4 below, checked in the spec against
// the example AWS publishes). The custom headers go in the message's Headers list, so the
// List-Unsubscribe and List-Unsubscribe-Post headers reach the recipient's mail program.
// send() resolves to { id } when SES takes the mail and rejects with a MailError
// (mailer-shared.mjs) when it does not.
import { createHash, createHmac } from 'node:crypto';
import { MailError, checkMessage, checkSender, post, safeToken } from './mailer-shared.mjs';

const PROVIDER = 'SES';
const PATH = '/v2/email/outbound-emails';
const sha256Hex = (data) => createHash('sha256').update(data).digest('hex');
const hmac = (key, data) => createHmac('sha256', key).update(data).digest();

/** "20261201T093000Z" for a time in epoch milliseconds. */
export const amzDate = (ms) => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, '');

/**
 * AWS Signature Version 4 for one request. `headers` are the headers to sign (host and
 * x-amz-date included), `query` the canonical query string. Returns the Authorization header
 * value and the pieces a test can check.
 */
export function signV4({ method, path, query = '', headers, body = '', region, service, accessKeyId, secretAccessKey }) {
  const lower = Object.entries(headers).map(([name, value]) => [name.toLowerCase(), String(value).trim().replace(/\s+/g, ' ')])
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const signedHeaders = lower.map(([name]) => name).join(';');
  const stamp = lower.find(([name]) => name === 'x-amz-date')?.[1] ?? '';
  const scope = `${stamp.slice(0, 8)}/${region}/${service}/aws4_request`;
  const canonicalRequest = [method, path, query, ...lower.map(([name, value]) => `${name}:${value}`), '', signedHeaders, sha256Hex(body)].join('\n');
  const stringToSign = ['AWS4-HMAC-SHA256', stamp, scope, sha256Hex(canonicalRequest)].join('\n');
  const signingKey = [stamp.slice(0, 8), region, service, 'aws4_request'].reduce((k, part) => hmac(k, part), 'AWS4' + secretAccessKey);
  const signature = hmac(signingKey, stringToSign).toString('hex');
  return {
    authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    signature, signedHeaders, canonicalRequest, stringToSign,
  };
}

function readKey(key) {
  let parts = key;
  if (typeof key === 'string') {
    const at = key.indexOf(':');
    parts = at > 0 ? { accessKeyId: key.slice(0, at), secretAccessKey: key.slice(at + 1) } : null;
  }
  const ok = (v) => typeof v === 'string' && v.length >= 8 && !/\s/.test(v);
  if (!parts || !ok(parts.accessKeyId) || !ok(parts.secretAccessKey) || (parts.sessionToken != null && !ok(parts.sessionToken)))
    throw Error('sesMailer: the key is missing or malformed (expected "<access key id>:<secret access key>").');
  return { accessKeyId: parts.accessKeyId, secretAccessKey: parts.secretAccessKey, sessionToken: parts.sessionToken ?? null };
}

export function sesMailer({ key, fetch, from, region = 'us-west-2', timeoutMs = 8_000, now = Date.now } = {}) {
  const credential = readKey(key);
  if (typeof fetch !== 'function') throw Error('sesMailer: pass the fetch function to use.');
  if (typeof region !== 'string' || !/^[a-z]{2}(-[a-z]+)+-\d$/.test(region)) throw Error('sesMailer: the region does not look like "us-west-2".');
  const sender = checkSender(PROVIDER, from);
  const host = `email.${region}.amazonaws.com`;
  const secrets = [credential.accessKeyId, credential.secretAccessKey, credential.sessionToken];
  return {
    async send(message) {
      const { to, subject, text, headers } = checkMessage(PROVIDER, message);
      const body = JSON.stringify({
        FromEmailAddress: sender,
        Destination: { ToAddresses: [to] },
        Content: { Simple: {
          Subject: { Data: subject, Charset: 'UTF-8' },
          Body: { Text: { Data: text, Charset: 'UTF-8' } },
          Headers: Object.entries(headers).map(([Name, Value]) => ({ Name, Value })),
        } },
      });
      const signed = { 'content-type': 'application/json', host, 'x-amz-date': amzDate(now()) };
      if (credential.sessionToken) signed['x-amz-security-token'] = credential.sessionToken;
      const { authorization } = signV4({ method: 'POST', path: PATH, headers: signed, body, region, service: 'ses', ...credential });
      // (fetch sets Host itself from the URL; it is signed above with the same value)
      const { host: _host, ...sent } = signed;
      const res = await post(fetch, `https://${host}${PATH}`, { provider: PROVIDER, timeoutMs, headers: { ...sent, authorization }, body });
      if (!res.ok) {
        const code = safeToken(String(res.header('x-amzn-errortype') ?? '').split(':')[0], secrets);
        throw new MailError(PROVIDER, `HTTP ${res.status}` + (code ? ` (${code})` : ''), { status: res.status, code });
      }
      return { id: safeToken(res.data?.MessageId, secrets) };
    },
  };
}
