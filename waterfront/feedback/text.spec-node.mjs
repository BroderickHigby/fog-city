// Issue 721, tests 4, 5, 6, 7 and 8: what a player's request may hold and how requests group.
import assert from 'node:assert/strict';
import test from 'node:test';
import { checkRequest, likeness, pickGroup, publicQuote, REMOVED, scrubPersonal, tidy, topicWords } from './text.mjs';

test('personal details are removed (issue 721, test 5)', () => {
  const cases = [
    ['email me at sam.lee+fog@example.co.uk thanks', 'email me at [removed] thanks'],
    ['call 415-555-0134 or (415) 555 0134', 'call [removed] or [removed]'],
    ['my site is https://my.page/x?y=1 ok', 'my site is [removed] ok'],
    ['follow me on twitch.tv/somebody', 'follow me on [removed]'],
    ['I am @fastdriver_99 on there', 'I am [removed] on there'],
    ['I live at 1234 Lombard Street near the top', 'I live at [removed] near the top'],
    ['I live at 55 W. Oak Ave', 'I live at [removed]'],
    ['card 4111 1111 1111 1111', 'card [removed]'],
  ];
  for (const [said, kept] of cases) assert.equal(scrubPersonal(said).text.replace(/\s+/g, ' ').trim(), kept.replace(/\s+/g, ' ').trim(), said);
  assert.equal(scrubPersonal('I live at 1234 Lombard Street').removed, 1);
});

test('ordinary numbers stay (issue 721, test 5)', () => {
  for (const said of ['make the top speed 120 mph', 'a race with 8 cars and 3 laps', 'the 49 bus', 'Pier 39 needs more seals', 'give me 2 lanes on 19th Avenue'])
    assert.equal(scrubPersonal(said).text, said);
});

test('length and junk are refused with a reason (issue 721, tests 4 and 6)', () => {
  assert.ok(checkRequest('hi'));
  assert.ok(checkRequest('x'.repeat(601)));
  assert.ok(checkRequest('aaaaaaaaaaaaaaaaaaaaa'));
  assert.ok(checkRequest('test test test test test'));
  assert.ok(checkRequest(`${REMOVED} ${REMOVED}`));
  assert.equal(checkRequest('Add motorcycles please'), null);
  assert.equal(checkRequest('The music is too loud when I start a race and I cannot hear the radio host'), null);
});

test('tidy removes control and direction characters', () => {
  assert.equal(tidy(' a\u202eb\u0007c   d \n\n\n\ne '), 'a b c d \n\ne');
});

test('alike requests share a group, others do not (issue 721, test 8)', () => {
  const said = ['add motorcycles', 'please add a motorbike', 'can we ride motorcycles', 'the music is too loud'];
  const groups = [];
  const placed = said.map((text) => {
    const words = topicWords(text);
    let g = pickGroup(words, groups);
    if (!g) { g = { id: groups.length + 1, words, count: 0 }; groups.push(g); }
    g.count++;
    return g.id;
  });
  assert.deepEqual(placed, [1, 1, 1, 2]);
  assert.equal(groups[0].count, 3);
  assert.equal(likeness(topicWords('add bicycles'), topicWords('add motorcycles')), 0);
});

test('a public quote pings, links and formats nothing (issue 721, test 7)', () => {
  const q = publicQuote('hey @octocat see #12 and [click](javascript:alert(1)) <img src=x> **bold**\nsecond line');
  assert.ok(!q.includes('@octocat'));
  assert.ok(!/#12/.test(q));
  assert.ok(!/(^|[^\\])<img/.test(q));
  assert.ok(!/(^|[^\\])\*\*/.test(q));
  assert.ok(!/[^\\]\]\(/.test(q));
  assert.deepEqual(q.split('\n').map((l) => l.slice(0, 2)), ['> ', '> ']);
});

test('a player can say what it is first (issue 721)', async () => {
  const { kindFromSpeech } = await import('./text.mjs');
  assert.deepEqual(kindFromSpeech('feature request, add boats to the bay'), { kind: 'feature', text: 'Add boats to the bay' });
  assert.deepEqual(kindFromSpeech('Bug report the car sinks at Pier 39'), { kind: 'bug', text: 'The car sinks at Pier 39' });
  assert.deepEqual(kindFromSpeech('question: how do I drift'), { kind: 'question', text: 'How do I drift' });
  assert.deepEqual(kindFromSpeech('add more bugs to the park'), { kind: null, text: 'add more bugs to the park' });
});

test('the button is on for mouse and keyboard players, off on touch-first screens unless asked, and ?feedback=0 hides it', async () => {
  const { feedbackSettings, FEEDBACK } = await import('./button.mjs');
  const q = (s) => new URLSearchParams(s);
  assert.equal(FEEDBACK.on, true);
  assert.equal(feedbackSettings(q(''), FEEDBACK, false).on, true);
  assert.equal(feedbackSettings(q('feedback=0'), FEEDBACK, false).on, false);
  assert.equal(feedbackSettings(q(''), FEEDBACK, true).on, false);
  assert.equal(feedbackSettings(q('feedback=1'), FEEDBACK, true).on, true);
  assert.equal(feedbackSettings(q('feedbackUrl=http://localhost:8790'), FEEDBACK, false).url, 'http://localhost:8790');
  assert.equal(feedbackSettings(q('feedbackUrl=https://evil.example/'), FEEDBACK, false).url, FEEDBACK.url, "a shared link cannot send players' words elsewhere");
  assert.equal(feedbackSettings(q('feedbackUrl=https://x.broderickhigby.workers.dev.evil.example'), FEEDBACK, false).url, FEEDBACK.url);
});
