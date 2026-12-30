// The user's plan: which list an item is on, finding items, and where a moved item lands. Pure functions.
import { ymd } from './dates.mjs'
import { UserError } from './workspace.mjs'

export function nextOf(item, facts) {
  const f = facts?.items?.[item.id]
  return (item.solo ? f?.nextSolo : f?.next) || { kind: 'todo', text: item.keys?.length ? 'Waiting for the next refresh' : 'Do it' }
}

// The same split the board shows.
export function lists({ items, facts }, now = new Date()) {
  const byRank = (a, b) => a.rank - b.rank
  const live = items.filter((i) => !i.done && !(facts?.items?.[i.id]?.autoDone && !i.keep))
  const asleep = (i) => i.snooze && i.snooze > ymd(now)
  const awake = live.filter((i) => !asleep(i)).sort(byRank)
  const waits = (i) => nextOf(i, facts).kind === 'wait'
  return {
    queue: awake.filter((i) => i.section !== 'side' && !waits(i)),
    waiting: awake.filter((i) => i.section !== 'side' && waits(i)),
    side: awake.filter((i) => i.section === 'side'),
    snoozed: live.filter(asleep),
  }
}

// Finds one item by queue position, id, ticket key, PR, or part of the title.
export function findItem(state, text, now) {
  const { items } = state, want = String(text).trim().toLowerCase()
  if (!want) throw new UserError('Name an item')
  if (/^\d+$/.test(want)) {
    const at = lists(state, now).queue[want - 1]
    if (at) return at
    throw new UserError(`The queue has no position ${want}`)
  }
  const same = (x) => x.toLowerCase() === want
  const exact = items.filter((i) => same(i.id) || (i.keys || []).some(same) || (i.prs || []).some((p) => same(p) || same(p.split('/')[1])))
  const hits = exact.length ? exact : items.filter((i) => i.title.toLowerCase().includes(want))
  const open = hits.filter((i) => !i.done), found = open.length ? open : hits
  if (found.length === 1) return found[0]
  throw new UserError(found.length ? `"${text}" matches several items:\n${found.map((i) => `  ${i.id}  ${i.title}`).join('\n')}` : `Nothing matches "${text}"`)
}

export const between = (a, b) => a == null && b == null ? 100 : a == null ? b - 100 : b == null ? a + 100 : (a + b) / 2

// The rank that puts something at a 1-based position of `list`.
export function rankAt(list, position) {
  const at = Math.max(0, Math.min(list.length, position - 1))
  return between(list[at - 1]?.rank, list[at]?.rank)
}
