import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { after, test } from 'node:test'
import { detect } from '../scripts/lib/detect.mjs'
import { refresh } from '../scripts/lib/refresh.mjs'

// Stand-in `gh` and `acli` commands that answer from one small made-up project.
const repository = { nameWithOwner: 'acme/shop', name: 'shop' }
const pr = (number, title, closes = [], over = {}) => ({
  number, title, url: `https://github.com/acme/shop/pull/${number}`, state: 'OPEN', isDraft: false, mergeable: 'MERGEABLE',
  createdAt: '2026-03-10T09:00:00Z', updatedAt: '2026-03-10T09:00:00Z', headRefName: `branch-${number}`, headRefOid: `sha${number}`, baseRefName: 'main',
  author: { login: 'kim' }, labels: { nodes: [] }, repository, reviewRequests: { nodes: [] }, reviews: { nodes: [] },
  commits: { nodes: [{ commit: { authoredDate: '2026-03-10T09:00:00Z', committedDate: '2026-03-10T09:00:00Z', statusCheckRollup: { state: 'SUCCESS' } } }] },
  closingIssuesReferences: { nodes: closes.map((n) => ({ number: n, repository })) }, ...over,
})
const issue = (number, title, over = {}) => ({
  number, title, url: `https://github.com/acme/shop/issues/${number}`, state: 'OPEN', updatedAt: '2026-03-10T09:00:00Z', repository,
  labels: { nodes: [] }, assignees: { nodes: [{ login: 'kim' }] }, ...over,
})
const world = {
  open: [pr(1, 'fix: SHOP-1 crash', [11], { reviewRequests: { nodes: [{ requestedReviewer: { slug: 'core-team' } }] } })],
  asked: [pr(5, 'feat: dark mode', [], { author: { login: 'sam' } })],
  merged: [pr(2, 'SHOP-2 speed', [12], { state: 'MERGED', mergedAt: '2026-03-11T09:00:00Z' })],
  recent: [{ number: 1, title: 'fix: SHOP-1 crash', headRefName: 'shop-1', repository: { ...repository, owner: { login: 'acme' } }, reviews: { nodes: [{ author: { login: 'sam', __typename: 'User' }, state: 'APPROVED' }, { author: { login: 'lint', __typename: 'Bot' }, state: 'COMMENTED' }, { author: { login: 'kim', __typename: 'User' }, state: 'COMMENTED' }] }, closingIssuesReferences: { totalCount: 1 } }],
  issues: [issue(11, 'Crash'), issue(12, 'Speed'), issue(13, 'Docs'), issue(14, 'Old idea', { updatedAt: '2025-06-01T09:00:00Z' }), issue(20, 'Spring release')],
  sub: [issue(11, 'Crash'), issue(15, 'Logo', { state: 'CLOSED', assignees: { nodes: [] } })],
  jira: [['SHOP-1', 'Crash', 'To Do', 'new'], ['SHOP-2', 'Speed', 'To Do', 'new'], ['SHOP-3', 'Docs', 'Doing', 'indeterminate']]
    .map(([key, summary, name, cat]) => ({ key, fields: { summary, status: { name, statusCategory: { key: cat } }, issuetype: { name: 'Task' }, assignee: { emailAddress: 'kim@example.com' } } })),
}
const bin = mkdtempSync(join(tmpdir(), 'next-move-'))
const command = (name, body) => { writeFileSync(join(bin, name), `#!/usr/bin/env node\nconst w = ${JSON.stringify(world)}\nconst a = process.argv.slice(2)\n${body}`); chmodSync(join(bin, name), 0o755) }
command('gh', `
const v = (k) => a.find((x) => x.startsWith(k + '='))?.slice(k.length + 1)
const q = v('q'), page = (nodes) => ({ pageInfo: { hasNextPage: false }, nodes })
const send = (data) => console.log(JSON.stringify({ data }))
if (a[1] === 'user') console.log('kim')
else if (!q) {
  const query = v('query')
  if (query.includes('subIssues')) send({ repository: { issue: { subIssues: page(v('number') === '20' ? w.sub : []) } } })
  else send({ repository: { issueOrPullRequest: w.issues.find((i) => i.number === +v('number')) || null } })
} else if (q.startsWith('is:issue is:open')) send({ search: page(w.issues) })
else if (q.startsWith('is:issue')) send({ search: page([]) })
else if (q.includes('updated:')) send({ search: page(w.recent) })
else if (q.includes('review-requested')) send({ search: page(w.asked) })
else if (q.includes('is:open')) send({ search: page(w.open) })
else send({ search: page(q.includes('merged:>=') ? w.merged : []) })
`)
command('acli', `
if (a[1] === 'auth') { console.log('Site: jira.example.com\\nEmail: kim@example.com'); process.exit(0) }
const jql = a[a.indexOf('--jql') + 1]
if (jql.includes('BROKEN')) { console.error('no access'); process.exit(1) }
console.log(JSON.stringify(jql.startsWith('assignee') ? w.jira : []))
`)
const path = process.env.PATH
process.env.PATH = bin + delimiter + path
after(() => { process.env.PATH = path; rmSync(bin, { recursive: true }) })

const now = new Date(2026, 2, 12, 12)
const base = { name: 'Test', github: { login: 'kim', orgs: ['acme'] } }
const jiraCfg = { type: 'jira', site: 'https://jira.example.com', email: 'kim@example.com', projects: ['SHOP'], activeStatuses: ['Doing'], okAfterMerge: ['Testing'] }
const moves = (r) => Object.fromEntries(Object.entries(r.facts).map(([id, f]) => [id, f.next.text]))

test('no tracker and no goals: pull requests alone make the queue', async () => {
  const r = await refresh(base, [], now)
  assert.deepEqual(r.warnings, [])
  assert.deepEqual(moves(r), { 'shop-1': 'core-team to review', 'review-shop-5': 'Review it for sam' })
  assert.deepEqual(r.behind, [])
  assert.deepEqual(r.docs[1][1].shipped.map((s) => s.title), ['SHOP-2 speed'])
})

test('GitHub Issues: linked issues join their PR, assigned ones enter the queue, stale ones start on the side', async () => {
  const r = await refresh({ ...base, tracker: { type: 'github-issues' }, goals: [{ id: 'spring', title: 'Spring', epics: ['acme/shop#20'] }] }, [], now)
  assert.deepEqual(r.warnings, [])
  assert.deepEqual(moves(r), {
    'acme-shop-11': 'core-team to review', 'acme-shop-12': 'No PR yet', 'acme-shop-13': 'No PR yet', 'acme-shop-14': 'No PR yet', 'review-shop-5': 'Review it for sam',
  })
  assert.deepEqual(r.side.map((i) => i.id), ['acme-shop-14'])
  assert.equal(r.facts['acme-shop-11'].tickets[0].behind, false)
  assert.equal(r.added.find((i) => i.id === 'acme-shop-11').goal, 'spring')
  const [epic] = r.docs[0][1].goals[0].epics
  assert.deepEqual([epic.title, epic.total, epic.done, epic.mine], ['Spring release', 2, 1, 1])
  assert.deepEqual(r.behind.map((b) => b.key), ['acme/shop#12'])
})

test('GitHub Issues with progress labels: only labelled issues enter the queue', async () => {
  const r = await refresh({ ...base, tracker: { type: 'github-issues', activeLabels: ['doing'] } }, [], now)
  assert.deepEqual(Object.keys(r.facts), ['acme-shop-11', 'review-shop-5'])
  assert.equal(r.facts['acme-shop-11'].tickets[0].behind, true)
})

test('Jira: keys come from titles, active tickets enter the queue, merged open ones are behind', async () => {
  const r = await refresh({ ...base, tracker: jiraCfg }, [], now)
  assert.deepEqual(moves(r), { 'shop-1': 'core-team to review', 'shop-3': 'Carry on, no PR yet', 'review-shop-5': 'Review it for sam' })
  assert.equal(r.added[0].title, 'Crash')
  assert.deepEqual(r.behind.map((b) => b.key), ['SHOP-2'])
})

test('a failed tracker read becomes a warning, not a crash', async () => {
  const r = await refresh({ ...base, tracker: jiraCfg, goals: [{ id: 'g', title: 'G', epics: ['BROKEN-1'] }] }, [], now)
  assert.ok(r.warnings.length > 0 && r.warnings.every((w) => w.startsWith('Jira (') && w.includes('no access')))
})

test('an unknown tracker says which ones exist', async () => {
  await assert.rejects(refresh({ ...base, tracker: { type: 'trello' } }, [], now), /Unknown tracker "trello".*none, jira, github-issues/)
})

test('a finished item stays finished while its old PR and ticket are open; a newer PR is new work', async () => {
  const cfg = { ...base, tracker: jiraCfg }
  const planned = [
    { id: 'one', title: 'Crash', keys: ['SHOP-1'], prs: [], done: '2026-03-11', section: 'queue', rank: 1 },
    { id: 'two', title: 'Docs', keys: ['SHOP-3'], prs: [], done: '2026-03-11', section: 'queue', rank: 2 },
    { id: 'review-shop-5', title: 'Review: dark mode', keys: [], prs: ['acme/shop#5'], done: '2026-03-11', section: 'queue', rank: 3 },
  ]
  assert.deepEqual((await refresh(cfg, planned, now)).added, [])
  const earlier = planned.map((i) => ({ ...i, done: '2026-02-01' }))
  assert.deepEqual((await refresh(cfg, earlier, now)).added.map((i) => i.id), ['shop-1', 'shop-3'])
})

test('days hold today and the previous working day', async () => {
  const days = (await refresh(base, [], now)).docs.find(([p]) => p === 'facts/days')[1]
  assert.deepEqual([days.yesterday.start, days.yesterday.end, days.yesterday.shipped.length, days.today.shipped.length], ['2026-03-11', '2026-03-11', 1, 0])
  const monday = (await refresh(base, [], new Date(2026, 2, 16, 9))).docs.find(([p]) => p === 'facts/days')[1]
  assert.deepEqual([monday.yesterday.start, monday.yesterday.end], ['2026-03-13', '2026-03-15'])
})

test('detect finds the login, owners, human reviewers and the tracker', async () => {
  const d = await detect(now)
  assert.deepEqual(d.problems, [])
  assert.deepEqual([d.github.login, d.github.owners, d.github.reviewers, d.github.reviewsByTheUserOnTheirOwnPrs], ['kim', { acme: 1 }, { 'sam in acme/shop': 1 }, { 'acme/shop': 1 }])
  assert.deepEqual([d.github.ticketPrefixes, d.github.prsThatCloseAnIssue], [{ SHOP: 1 }, 1])
  assert.deepEqual([d.jira.site, d.jira.email, d.jira.projects], ['https://jira.example.com', 'kim@example.com', { SHOP: 3 }])
})
