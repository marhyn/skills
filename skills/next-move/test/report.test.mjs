import assert from 'node:assert/strict'
import { test } from 'node:test'
import { report } from '../scripts/lib/report.mjs'

const now = new Date(2026, 2, 12, 12)
const done = (title, n, keys = []) => ({ title, keys, prs: n ? [{ label: `shop #${n}`, url: `https://github.com/acme/shop/pull/${n}` }] : [] })
const data = {
  items: [
    { id: 'w', title: 'Search', rank: 1, section: 'queue', keys: ['SHOP-4'], source: 'auto' },
    { id: 'o', title: 'Called the bank', source: 'own', done: '2026-03-11' },
    { id: 'p', title: 'Automatic one', source: 'auto', done: '2026-03-11' },
    { id: 'q', title: 'Earlier chore', source: 'own', done: '2026-03-04' },
  ],
  facts: { items: { w: { next: { kind: 'wait', text: 'sam to review' }, prs: [{ repo: 'shop', num: 4, url: 'https://github.com/acme/shop/pull/4' }] } } },
  days: { yesterday: { start: '2026-03-11', end: '2026-03-11', shipped: [done('Speed', 2)], worked: [done('Crash', 1), done('Search v2', 4, ['SHOP-4'])] }, today: { start: '2026-03-12', end: '2026-03-12', shipped: [], worked: [] } },
  weeks: [{ start: '2026-03-02', end: '2026-03-08', shipped: [], worked: [done('Old work', 0)] }],
}

test('yesterday lists shipped, in progress and waiting, each item once', () => {
  assert.equal(report(data, 'yesterday', { now }), `Yesterday (Wed 11 Mar)

Shipped
- Speed (shop #2)
- Called the bank

In progress
- Crash (shop #1)

Waiting on others
- Search: sam to review (shop #4)`)
})

test('last week leaves out what is waiting now', () => {
  assert.equal(report(data, 'last-week', { now }), 'Last week (Mon 2 Mar to Sun 8 Mar)\n\nShipped\n- Earlier chore\n\nIn progress\n- Old work')
})

test('links are added on request', () => {
  assert.match(report(data, 'yesterday', { now, links: true }), /- Speed \(\[shop #2\]\(https:\/\/github\.com\/acme\/shop\/pull\/2\)\)/)
})

test('a missing or empty period says so', () => {
  assert.match(report(data, 'week', { now }), /This week: nothing recorded\. Refresh first/)
  assert.match(report({ ...data, items: [] }, 'today', { now }), /Nothing recorded/)
})
