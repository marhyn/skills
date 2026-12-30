import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cleanTitle, createItems, groupPrs, placeItems } from '../scripts/lib/items.mjs'
import { keysIn } from '../scripts/lib/trackers/jira.mjs'
import { week } from '../scripts/lib/weeks.mjs'

const keyRe = /\b(?:ABC|XY)-\d+\b/gi
const keys = (p) => keysIn(p, keyRe)
const now = new Date('2026-03-12T12:00:00')
const pr = (number, title, headRefName = `branch-${number}`, over = {}) => ({
  number, title, headRefName, url: `https://github.com/acme/shop/pull/${number}`, repository: { nameWithOwner: 'acme/shop', name: 'shop' },
  createdAt: '2026-01-01T12:00:00Z', commits: { nodes: [] }, reviews: { nodes: [] }, ...over,
})
const numbers = (g) => g.prs.map((p) => p.number)

test('ticket keys come from the title and the branch, once each', () => {
  assert.deepEqual(keys(pr(1, 'fix: ABC-1 crash', 'abc-1-xy-22')), ['ABC-1', 'XY-22'])
})

test('titles lose tags, commit prefixes and ticket keys', () => {
  assert.equal(cleanTitle('[WIP] fix(api): stop the crash (ABC-1)', keyRe), 'Stop the crash')
  assert.equal(cleanTitle('ABC-1 - stop the crash', keyRe), 'Stop the crash')
})

test('a PR goes to the item that names it before the item that shares its ticket', () => {
  const live = [{ id: 'by-key', keys: ['ABC-1'] }, { id: 'by-ref', prs: ['acme/shop#1'] }]
  const { buckets, groups } = groupPrs([pr(1, 'ABC-1 one'), pr(2, 'ABC-1 two')], live, keys)
  assert.deepEqual(buckets.map(numbers), [[2], [1]])
  assert.equal(groups.length, 0)
})

test('loose PRs join through a shared branch or ticket, and a linking PR merges two groups', () => {
  const { groups } = groupPrs([pr(1, 'ABC-1'), pr(2, 'ABC-2'), pr(3, 'ABC-1 and ABC-2'), pr(4, 'a', 'same'), pr(5, 'b', 'same')], [], keys)
  assert.deepEqual(groups.map(numbers), [[1, 2, 3], [4, 5]])
})

test('a new item never reuses the id of a planned item, done ones included', () => {
  const groups = [{ prs: [pr(1, 'ABC-1 crash')], keys: new Set(['ABC-1']) }]
  createItems(groups, { planned: [{ id: 'abc-1', done: '2026-01-01' }], ticket: () => null, keyRe, goalOf: () => 'other', now })
  assert.equal(groups[0].item.id, 'abc-1-b')
  assert.equal(groups[0].item.title, 'Crash')
})

test('new items slot in by urgency and placed items keep their order and rank', () => {
  const live = [{ id: 'a', rank: 100 }, { id: 'b', rank: 200 }]
  const active = '2026-03-11T12:00:00Z'
  const facts = { a: { next: { kind: 'wait' } }, b: { next: { kind: 'fix' } }, n: { next: { kind: 'review' }, active }, m: { next: { kind: 'merge' }, active } }
  const queue = placeItems(live, [{ id: 'n' }, { id: 'm' }], facts, { now })
  assert.deepEqual(queue.map((i) => i.id), ['m', 'a', 'b', 'n'])
  assert.deepEqual(live, [{ id: 'a', rank: 100 }, { id: 'b', rank: 200 }])
  assert.ok(queue.every((x, i) => !i || queue[i - 1].rank < x.rank))
})

test('a new item without recent activity starts on the side', () => {
  const old = { id: 'old' }
  assert.deepEqual(placeItems([], [old], { old: { next: { kind: 'review' }, active: '2025-11-01T00:00:00Z' } }, { now }), [])
  assert.equal(old.section, 'side')
})

test('a week separates shipped from worked on and skips tickets that shipped', () => {
  const start = new Date(2026, 2, 9)
  const shipped = pr(1, 'ABC-1 crash', 'x', { mergedAt: '2026-03-10T12:00:00Z' })
  const touched = pr(2, 'ABC-2 speed', 'y', { commits: { nodes: [{ commit: { authoredDate: '2026-03-11T12:00:00Z' } }] } })
  const idle = pr(3, 'ABC-3 idle')
  const moved = [{ key: 'ABC-1', title: 'Crash', status: 'Done', type: 'Task' }, { key: 'ABC-9', title: 'Docs', status: 'Review', type: 'Task' }]
  const w = week(start, { open: [touched, idle], merged: [shipped], moved, items: [], me: 'kim', keys, keyRe, goalOf: () => 'other' })
  assert.deepEqual([w.start, w.end], ['2026-03-09', '2026-03-15'])
  assert.deepEqual(w.shipped.map((g) => g.title), ['Crash'])
  assert.deepEqual(w.worked.map((g) => [g.title, g.commits, g.moved]), [['Speed', 1, []], ['Docs', 0, ['ABC-9 is now Review']]])
})
