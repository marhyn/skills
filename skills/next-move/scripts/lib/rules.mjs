// The next-move rules. Pure functions: no network, no clock, no files.

export const PRIORITY = { merge: 1, fix: 2, broken: 3, review: 4, hand: 5, work: 6, todo: 7, wait: 9 }
export const mostUrgent = (moves) => [...moves].sort((a, b) => PRIORITY[a.kind] - PRIORITY[b.kind])[0]

const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 }
const points = (n) => n === 1 ? 'the 1 point' : n ? `the ${n} points` : 'the points'

// What one GitHub review says: { clean: true }, { fixes: n | null }, { dismissed: true }, or null when it decides nothing.
// The patterns are optional: they read reviews that say their verdict in words instead of a GitHub state.
export function verdict(review, { fixPattern, cleanPattern } = {}) {
  if (review.state === 'APPROVED') return { clean: true }
  if (review.state === 'DISMISSED') return { dismissed: true }
  const body = (review.body || '').slice(0, 1500)
  const m = fixPattern && body.match(new RegExp(fixPattern, 'i'))
  if (m) return { fixes: WORDS[m[1]?.toLowerCase()] || +m[1] || null }
  if (cleanPattern && new RegExp(cleanPattern, 'i').test(body)) return { clean: true }
  if (review.state === 'CHANGES_REQUESTED') return { fixes: null }
  return null
}

// The last review by `who` that decides something. A dismissed one cancels everything before it.
export function lastVerdict(reviews, who, patterns) {
  const last = reviews.filter((r) => r.author?.login === who).map((r) => ({ ...r, v: verdict(r, patterns) })).filter((r) => r.v).at(-1)
  return last && !last.v.dismissed ? last : null
}

const move = (kind, text, on) => ({ kind, text, ...(on ? { on } : {}) })
const recheck = (who, { fixes }) => move('hand', `Check that ${points(fixes)} from ${who} ${fixes === 1 ? 'is' : 'are'} fixed, then ask for a re-review`)
const changedAfterApproval = (who) => move('hand', `Changed since ${who} approved it: re-check, then merge`)
const finish = (s) => s.ci === 'PENDING' ? move('wait', 'CI to finish', 'CI') : move('merge', s.draft ? 'Mark ready and merge' : 'Merge')

// The moves that come first whatever the review flow is.
function blocked(s, reviewers) {
  if (s.conflict) return move('broken', 'Resolve the merge conflict')
  if (s.ci === 'FAILURE' || s.ci === 'ERROR') return move('broken', 'Fix the failing CI')
  const raised = reviewers.find((o) => s.peers[o]?.fixes !== undefined && !s.peers[o].changed)
  return raised ? move('fix', `Fix ${points(s.peers[raised].fixes)} ${raised} left`) : null
}

/**
 * The next move on one PR. First match wins.
 * s: { conflict, ci, draft, ready, decision, peers: {login: review}, self: review, requested: [name], handedOver, chain }
 * review: { fixes?, clean?, changed } or null
 *
 * `chain` is the configured review flow of the repo: 'self' for the user's own review, then peer logins.
 * Without a chain, GitHub's own signals decide.
 * needPeers: false is the user's "no peer review needed" on an item.
 */
export const nextMove = (s, { needPeers = true } = {}) => s.chain ? chainMove(s, needPeers) : githubMove(s, needPeers)

function githubMove(s, needPeers) {
  const reviewers = Object.keys(s.peers).filter((o) => s.peers[o])
  const first = blocked(s, reviewers)
  if (first) return first
  if (needPeers && s.requested.length) return move('wait', `${s.requested.join(' and ')} to review`, s.requested.join(', '))
  const pointed = reviewers.find((o) => s.peers[o].fixes !== undefined)
  if (pointed && needPeers) return recheck(pointed, s.peers[pointed])
  if (s.draft) return move('work', 'Finish the draft')
  if (needPeers && s.decision === 'REVIEW_REQUIRED') return move('hand', 'Ask for a review')
  const approved = reviewers.filter((o) => s.peers[o].clean)
  if (needPeers && approved.length && approved.every((o) => s.peers[o].changed)) return changedAfterApproval(approved.at(-1))
  // GitHub allows the merge, but nobody has looked at it: leave the choice to the user.
  if (needPeers && !approved.length && s.ci !== 'PENDING') return move('merge', 'Merge, or ask for a review')
  return finish(s)
}

function chainMove(s, needPeers) {
  const others = s.chain.filter((c) => c !== 'self')
  // Points a peer already raised still count when no peer review is needed.
  const first = blocked(s, others)
  if (first) return first

  const peer = needPeers ? others[0] : null
  if (peer) {
    const p = s.peers[peer]
    if (s.requested.includes(peer) || s.handedOver) return move('wait', `${peer} to review`, peer)
    if (p?.fixes !== undefined) return recheck(peer, p)
    if (p?.clean) return p.changed ? changedAfterApproval(peer) : move('merge', 'Merge')
  }

  const unfinished = s.draft && !s.ready
  if (s.chain.includes('self')) {
    if (!s.self) return unfinished ? move('work', 'Finish the draft, then run your review') : move('review', 'Run your review')
    if (s.self.fixes !== undefined && !s.self.changed) return move('fix', `Fix ${points(s.self.fixes)} from your review`)
    if (s.self.changed) return move('review', 'Run your review again, the code changed')
  } else if (unfinished) return move('work', 'Finish the draft')
  return peer ? move('hand', `Hand over to ${peer}`) : finish(s)
}
