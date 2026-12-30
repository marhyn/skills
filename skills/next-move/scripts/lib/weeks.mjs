// What shipped and what was worked on between two dates. Pure functions.
import { ref } from './github.mjs'
import { addDays, ymd } from './dates.mjs'
import { cleanTitle } from './items.mjs'

const label = (p) => ({ label: `${p.repository.name} #${p.number}`, url: p.url })

function group(rows, items, goalOf) {
  const out = []
  for (const r of rows) {
    const own = items.find((i) => (r.pr && (i.prs || []).includes(ref(r.pr))) || r.keys.some((k) => (i.keys || []).includes(k)))
    const g = out.find((g) => (own && g.own === own.id) || r.keys.some((k) => g.keys.includes(k)))
    if (g) {
      g.keys = [...new Set([...g.keys, ...r.keys])]
      if (r.pr) g.prs.push(label(r.pr))
      g.commits += r.commits || 0
      if (r.moved) g.moved.push(r.moved)
    } else {
      out.push({
        own: own?.id || null, title: own?.title || r.title, goal: own?.goal || goalOf(r.keys, r.title, r.pr?.repository.name),
        keys: r.keys, prs: r.pr ? [label(r.pr)] : [], commits: r.commits || 0, moved: r.moved ? [r.moved] : [],
      })
    }
  }
  return out.map(({ own, ...g }) => g)
}

export const week = (start, ctx) => period(start, addDays(start, 7), ctx)

// `end` is excluded.
export function period(start, end, { open, merged, moved, items, me, keys, keyRe, goalOf }) {
  const inside = (d) => d && new Date(d) >= start && new Date(d) < end
  const row = (p) => ({ pr: p, keys: keys(p), title: cleanTitle(p.title, keyRe) })
  const shippedPrs = merged.filter((p) => inside(p.mergedAt))
  const touched = [...open, ...merged].filter((p) => !shippedPrs.includes(p)).map((p) => ({
    ...row(p),
    commits: p.commits.nodes.filter((c) => inside(c.commit.authoredDate)).length,
    made: inside(p.createdAt),
    reviewed: p.reviews.nodes.some((r) => r.author?.login === me && inside(r.submittedAt)),
  })).filter((x) => x.commits || x.made || x.reviewed)
  const shipped = group(shippedPrs.map(row), items, goalOf)
  const shippedKeys = new Set(shipped.flatMap((s) => s.keys))
  const movedRows = moved.filter((t) => !shippedKeys.has(t.key))
    .map((t) => ({ keys: [t.key], title: t.title, moved: `${t.key} is now ${t.status}` }))
  return { start: ymd(start), end: ymd(addDays(end, -1)), shipped, worked: group([...touched, ...movedRows], items, goalOf) }
}
