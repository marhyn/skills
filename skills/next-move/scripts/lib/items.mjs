// Turns PRs and tickets into work items, and places new items in the user's order. Pure functions.
import { ref } from './github.mjs'
import { DAY } from './dates.mjs'
import { PRIORITY } from './rules.mjs'

// "[WIP] fix(api): ABC-1 crash" becomes "Crash".
export const cleanTitle = (t, keyRe) => t.replace(/^\s*\[[^\]]*\]\s*/, '').replace(keyRe || /$^/, '').replace(/\(\s*[,\s]*\)/g, '')
  .replace(/^\s*(\w+)(\([^)]*\))?!?:\s*/, '').replace(/\s+/g, ' ').replace(/^[\s:–-]+/, '').trim().replace(/^./, (c) => c.toUpperCase())

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60)

// Assigns each PR to the planned item that names it; groups the rest by shared ticket or branch.
export function groupPrs(prs, live, keys) {
  const buckets = live.map((item) => ({ item, prs: [], keys: new Set(item.keys || []) }))
  const groups = []
  for (const p of prs) {
    const ks = keys(p)
    const b = buckets.find((b) => (b.item.prs || []).includes(ref(p))) || buckets.find((b) => ks.some((k) => b.keys.has(k)))
    if (b) { b.prs.push(p); continue }
    const hits = groups.filter((g) => ks.some((k) => g.keys.has(k)) || g.prs.some((x) => x.headRefName === p.headRefName))
    const g = hits[0] || { prs: [], keys: new Set() }
    if (!hits[0]) groups.push(g)
    for (const h of hits.slice(1)) {
      h.prs.forEach((x) => g.prs.push(x))
      h.keys.forEach((k) => g.keys.add(k))
      groups.splice(groups.indexOf(h), 1)
    }
    g.prs.push(p)
    ks.forEach((k) => g.keys.add(k))
  }
  return { buckets, groups }
}

// Gives every new group an item with an id no planned item uses.
export function createItems(groups, { planned, ticket, keyRe, goalOf, now }) {
  const taken = new Set(planned.map((i) => i.id))
  for (const g of groups) {
    const keys = [...g.keys], first = g.prs[0] || g.ask
    let id = slug(g.ask ? `review-${g.ask.repository.name}-${g.ask.number}` : keys[0] || `${first.repository.name}-${first.number}`)
    while (taken.has(id)) id += '-b'
    taken.add(id)
    const title = g.ask ? `Review: ${cleanTitle(g.ask.title, keyRe)}` : first ? cleanTitle(first.title, keyRe) : ticket(keys[0]).title
    g.item = { id, title, keys, prs: (g.ask ? [g.ask] : g.prs).map(ref), goal: goalOf(keys, title, first?.repository.name), addedAt: now.toISOString(), source: 'auto' }
  }
}

// Ranks new items by urgency between the placed ones. Placed items never move. Returns the queue in order.
export function placeItems(live, added, facts, { now, staleDays = 60 }) {
  const priority = (id) => PRIORITY[facts[id]?.next?.kind] || 8
  const active = (i) => facts[i.id].active
  const queue = live.filter((i) => i.section !== 'side').sort((a, b) => a.rank - b.rank)
  const order = [...added].sort((a, b) => priority(a.id) - priority(b.id) || (active(b) || '').localeCompare(active(a) || ''))
  for (const it of order) {
    it.section = active(it) && now - new Date(active(it)) > staleDays * DAY ? 'side' : 'queue'
    const at = queue.findLastIndex((q) => priority(q.id) <= priority(it.id))
    const lo = at < 0 ? (queue[0]?.rank ?? 200) - 200 : queue[at].rank, hi = queue[at + 1]?.rank ?? lo + 200
    it.rank = (lo + hi) / 2
    if (it.section === 'queue') queue.splice(at + 1, 0, it)
  }
  return queue
}
