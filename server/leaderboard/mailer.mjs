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
