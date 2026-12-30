import assert from 'node:assert/strict'
import { test } from 'node:test'
import { lastVerdict, mostUrgent, nextMove, verdict } from '../scripts/lib/rules.mjs'

const patterns = { fixPattern: '\\b(\\w+) points? to fix', cleanPattern: 'nothing left to fix' }
const clean = { clean: true, changed: false }
const state = (over = {}) => ({ conflict: false, ci: 'SUCCESS', draft: false, ready: false, decision: null, chain: ['self'], peers: {}, self: clean, requested: [], handedOver: false, ...over })
const withPeer = (peer, over = {}) => state({ chain: ['self', 'sam'], peers: { sam: peer }, ...over })

const cases = [
  // [name, state, kind, text]
  ['a conflict comes before failing CI', state({ conflict: true, ci: 'FAILURE' }), 'broken', 'Resolve the merge conflict'],
  ['failing CI comes before peer points', withPeer({ fixes: 2, changed: false }, { ci: 'FAILURE' }), 'broken', 'Fix the failing CI'],
  ['a CI error counts as failing', state({ ci: 'ERROR' }), 'broken', 'Fix the failing CI'],
  ['unfixed peer points come before waiting for that peer', withPeer({ fixes: 2, changed: false }, { requested: ['sam'] }), 'fix', 'Fix the 2 points sam left'],
  ['an unknown number of points is not counted', withPeer({ fixes: null, changed: false }), 'fix', 'Fix the points sam left'],
  ['a requested peer means waiting', withPeer(null, { requested: ['sam'] }), 'wait', 'sam to review'],
  ['a handover status means waiting', withPeer(null, { handedOver: true }), 'wait', 'sam to review'],
  ['a request to somebody else is not waiting for the peer', withPeer(null, { requested: ['alex'] }), 'hand', 'Hand over to sam'],
  ['changed since peer points: re-check', withPeer({ fixes: 1, changed: true }), 'hand', 'Check that the 1 point from sam is fixed, then ask for a re-review'],
  ['peer approved and unchanged: merge', withPeer(clean), 'merge', 'Merge'],
  ['peer approved, then changed: re-check', withPeer({ clean: true, changed: true }), 'hand', 'Changed since sam approved it: re-check, then merge'],
  ['no own review yet', state({ self: null }), 'review', 'Run your review'],
  ['a draft is finished before its review', state({ self: null, draft: true }), 'work', 'Finish the draft, then run your review'],
  ['a draft marked ready can be reviewed', state({ self: null, draft: true, ready: true }), 'review', 'Run your review'],
  ['own points are fixed first', state({ self: { fixes: 3, changed: false } }), 'fix', 'Fix the 3 points from your review'],
  ['own review is out of date', state({ self: { clean: true, changed: true } }), 'review', 'Run your review again, the code changed'],
  ['own review clean, peer needed', withPeer(null), 'hand', 'Hand over to sam'],
  ['all reviews done, CI running', state({ ci: 'PENDING' }), 'wait', 'CI to finish'],
  ['all reviews done, no CI', state({ ci: 'NONE' }), 'merge', 'Merge'],
  ['a chain without an own review goes straight to the peer', state({ chain: ['sam'], self: null }), 'hand', 'Hand over to sam'],
  ['a chain without an own review still finishes the draft', state({ chain: ['sam'], self: null, draft: true }), 'work', 'Finish the draft'],
  ['a reviewed draft', state({ draft: true }), 'merge', 'Mark ready and merge'],
]

// Without a configured chain, only GitHub's own signals count.
const plain = (over = {}) => state({ chain: null, self: null, ...over })
const plainCases = [
  ['a conflict comes first', plain({ conflict: true, peers: { sam: { fixes: null, changed: false } } }), 'broken', 'Resolve the merge conflict'],
  ['nobody has to review and nobody did', plain(), 'merge', 'Merge, or ask for a review'],
  ['CI is still running', plain({ ci: 'PENDING' }), 'wait', 'CI to finish'],
  ['a draft', plain({ draft: true }), 'work', 'Finish the draft'],
  ['a draft out for review', plain({ draft: true, requested: ['sam'] }), 'wait', 'sam to review'],
  ['reviewers are asked', plain({ requested: ['sam', 'core-team'] }), 'wait', 'sam and core-team to review'],
  ['a review is required and nobody is asked', plain({ decision: 'REVIEW_REQUIRED' }), 'hand', 'Ask for a review'],
  ['changes requested by anyone', plain({ peers: { alex: { clean: true, changed: false }, sam: { fixes: null, changed: false } } }), 'fix', 'Fix the points sam left'],
  ['changes requested come before another pending reviewer', plain({ requested: ['alex'], peers: { sam: { fixes: null, changed: false } } }), 'fix', 'Fix the points sam left'],
  ['changed after changes were requested', plain({ peers: { sam: { fixes: null, changed: true } } }), 'hand', 'Check that the points from sam are fixed, then ask for a re-review'],
  ['re-review already asked for', plain({ requested: ['sam'], peers: { sam: { fixes: null, changed: true } } }), 'wait', 'sam to review'],
  ['approved', plain({ decision: 'APPROVED', peers: { sam: { clean: true, changed: false } } }), 'merge', 'Merge'],
  ['approved, but another review is required', plain({ decision: 'REVIEW_REQUIRED', peers: { sam: { clean: true, changed: false } } }), 'hand', 'Ask for a review'],
  ['changed after the only approval', plain({ peers: { sam: { clean: true, changed: true } } }), 'hand', 'Changed since sam approved it: re-check, then merge'],
  ['one approval is still current', plain({ peers: { sam: { clean: true, changed: true }, alex: { clean: true, changed: false } } }), 'merge', 'Merge'],
  ['a reviewer who only commented', plain({ peers: { sam: null } }), 'merge', 'Merge, or ask for a review'],
]
for (const [name, s, kind, text] of [...cases, ...plainCases.map(([n, ...c]) => [`GitHub signals: ${n}`, ...c])]) {
  test(`next move: ${name}`, () => {
    const m = nextMove(s)
    assert.deepEqual([m.kind, m.text], [kind, text])
  })
}

test('waiting names who it waits on', () => {
  assert.equal(nextMove(withPeer(null, { requested: ['sam'] })).on, 'sam')
  assert.equal(nextMove(state({ ci: 'PENDING' })).on, 'CI')
  assert.equal('on' in nextMove(state()), false)
})

test('without a peer review, a clean own review is enough, but raised peer points still count', () => {
  const solo = { needPeers: false }
  assert.equal(nextMove(withPeer(null, { requested: ['sam'] }), solo).kind, 'merge')
  assert.equal(nextMove(withPeer({ fixes: 1, changed: false }), solo).text, 'Fix the 1 point sam left')
})

test('without a peer review, GitHub signals stop waiting for reviewers but keep open points', () => {
  const solo = { needPeers: false }
  assert.equal(nextMove(plain({ requested: ['sam'], decision: 'REVIEW_REQUIRED' }), solo).text, 'Merge')
  assert.equal(nextMove(plain({ peers: { sam: { fixes: null, changed: false } } }), solo).kind, 'fix')
})

test('without patterns, only the GitHub state decides', () => {
  assert.equal(verdict({ state: 'COMMENTED', body: '2 points to fix' }), null)
  assert.deepEqual(verdict({ state: 'CHANGES_REQUESTED', body: '2 points to fix' }), { fixes: null })
})

test('a dismissed review cancels the earlier ones by that person', () => {
  const by = (state) => ({ author: { login: 'sam' }, state })
  assert.equal(lastVerdict([by('CHANGES_REQUESTED'), by('DISMISSED')], 'sam'), null)
  assert.deepEqual(lastVerdict([by('DISMISSED'), by('APPROVED')], 'sam').v, { clean: true })
})

test('verdict reads the GitHub state and the configured wording', () => {
  assert.deepEqual(verdict({ state: 'APPROVED', body: '2 points to fix' }, patterns), { clean: true })
  assert.deepEqual(verdict({ state: 'COMMENTED', body: 'Three points to fix.' }, patterns), { fixes: 3 })
  assert.deepEqual(verdict({ state: 'COMMENTED', body: '12 points to fix.' }, patterns), { fixes: 12 })
  assert.deepEqual(verdict({ state: 'COMMENTED', body: 'Some points to fix.' }, patterns), { fixes: null })
  assert.deepEqual(verdict({ state: 'COMMENTED', body: 'Nothing left to fix.' }, patterns), { clean: true })
  assert.deepEqual(verdict({ state: 'CHANGES_REQUESTED', body: '' }, patterns), { fixes: null })
  assert.equal(verdict({ state: 'COMMENTED', body: 'Nice idea' }, patterns), null)
  assert.equal(verdict({ state: 'COMMENTED', body: null }, patterns), null)
})

test('the last deciding review by that person wins', () => {
  const by = (login, state, body = '') => ({ author: { login }, state, body })
  const reviews = [by('sam', 'CHANGES_REQUESTED'), by('sam', 'APPROVED'), by('sam', 'COMMENTED', 'thanks'), by('alex', 'CHANGES_REQUESTED'), { author: null, state: 'APPROVED' }]
  assert.deepEqual(lastVerdict(reviews, 'sam', patterns).v, { clean: true })
  assert.equal(lastVerdict(reviews, 'kim', patterns), null)
})

test('an item shows its most urgent move', () => {
  assert.equal(mostUrgent([{ kind: 'wait' }, { kind: 'review' }, { kind: 'fix' }]).kind, 'fix')
})
