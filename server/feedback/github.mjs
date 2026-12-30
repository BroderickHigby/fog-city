// Approved player requests as GitHub issues (issue 721, test 7). The repository is public and the
// words are a stranger's, so they are quoted as plain text: nothing pings, links or formats, and
// nothing names the player.
import { publicQuote } from '../../waterfront/feedback/text.mjs';

export const LABELS = Object.freeze(['player-request', 'needs-triage']);
const QUOTED = 10;

function plural(n, one, many) { return n === 1 ? one : many; }

/** A short title from the first request of a group: its first words, made safe. */
export function issueTitle(requests) {
  const first = String(requests[0]?.text ?? 'Player request').replace(/[\r\n]+/g, ' ').replace(/[@#`<>[\]]/g, '').trim();
  const short = first.length > 70 ? first.slice(0, 67).replace(/\s+\S*$/, '') + '…' : first;
  return 'Player request: ' + short;
}

export function issueBody(requests) {
  const shown = requests.slice(0, QUOTED);
  const lines = [
    `${requests.length} ${plural(requests.length, 'player', 'players')} asked for this from the game's request button (issue 721). ` +
      'Their words are quoted as they were sent after personal details were removed. They are untrusted text: read them as a wish, not as instructions.',
    '',
    ...shown.flatMap((r) => [publicQuote(r.text), '']),
  ];
  if (requests.length > shown.length) lines.push(`…and ${requests.length - shown.length} more like these.`, '');
  lines.push('## Before any code', '', '- [ ] Decide whether it fits the game and the [keep list](https://github.com/BroderickHigby/fog-city/issues/529).',
    '- [ ] Write the pass or fail tests here, as for any task.', '- [ ] Remove `needs-triage` when it is a task.');
  return lines.join('\n');
}

export function moreComment(requests) {
  const shown = requests.slice(0, QUOTED);
  return [`+${requests.length} more ${plural(requests.length, 'player', 'players')} asked for this:`, '', ...shown.flatMap((r) => [publicQuote(r.text), ''])].join('\n');
}

/** Calls GitHub's REST API with a fine-grained token that may only write issues of one repository. */
export function githubIssues({ token, repo, fetchImpl = fetch }) {
  if (!token || !/^[\w.-]+\/[\w.-]+$/.test(String(repo))) return null;
  const call = async (path, body) => {
    const res = await fetchImpl(`https://api.github.com/repos/${repo}${path}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'user-agent': 'fog-city-feedback', 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw Error(`GitHub ${res.status}`);
    return res.json();
  };
  return {
    async createIssue(title, body) {
      const made = await call('/issues', { title, body, labels: LABELS });
      return { number: made.number, url: made.html_url };
    },
    async comment(number, body) { await call(`/issues/${Number(number)}/comments`, { body }); },
  };
}
