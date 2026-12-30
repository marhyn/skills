// Text to paste into a standup or a weekly update.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { addDays, monday, ymd } from './dates.mjs'
import { readItems } from './documents.mjs'
import { lists, nextOf } from './plan.mjs'
import { UserError } from './workspace.mjs'

export const RANGES = ['yesterday', 'today', 'week', 'last-week']

// The documents of a `collect` run, in the shape the local store returns.
export function readCollected(dir, itemsFile) {
  const read = (name) => { const f = join(dir, name); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null }
  if (!existsSync(join(dir, 'facts-current.json'))) throw new UserError(`${dir} holds no collected documents`)
  const names = readdirSync(dir)
  const added = names.filter((n) => /^item-.*\.json$/.test(n)).map((n) => ({ ...read(n), id: n.slice(5, -5) }))
  const items = readItems(itemsFile), known = new Set(items.map((i) => i.id))
  return {
    items: [...items, ...added.filter((i) => !known.has(i.id))], facts: read('facts-current.json'), days: read('facts-days.json'), today: { rank: 0 },
    weeks: names.filter((n) => /^week-.*\.json$/.test(n)).map(read),
  }
}

const dayName = (s) => new Date(s + 'T12:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })

export function report(data, range, { links = false, now = new Date() } = {}) {
  const thisWeek = monday(now), wanted = ymd(range === 'week' ? thisWeek : addDays(thisWeek, -7))
  const p = range === 'today' || range === 'yesterday' ? data.days?.[range] : data.weeks.find((w) => w.start === wanted)
  const title = { yesterday: 'Yesterday', today: 'Today', week: 'This week', 'last-week': 'Last week' }[range]
  if (!p) return `${title}: nothing recorded. Refresh first.`

  const prs = (list) => list.length ? ` (${list.map((x) => links ? `[${x.label}](${x.url})` : x.label).join(', ')})` : ''
  const line = (w) => `- ${w.title}${prs(w.prs)}`
  const own = data.items.filter((i) => i.source !== 'auto' && i.done && i.done >= p.start && i.done <= p.end)
  const waiting = range === 'last-week' ? [] : lists(data, now).waiting
  // Something that is waiting now is reported there, with what it waits for.
  const waits = (w) => waiting.some((i) => i.title === w.title || w.keys.some((k) => (i.keys || []).includes(k)))
  const sections = [
    ['Shipped', [...p.shipped.map(line), ...own.map((i) => `- ${i.title}`)]],
    ['In progress', p.worked.filter((w) => !waits(w)).map(line)],
    ['Waiting on others', waiting.map((i) => `- ${i.title}: ${nextOf(i, data.facts).text}${prs((data.facts?.items?.[i.id]?.prs || []).map((x) => ({ label: `${x.repo} #${x.num}`, url: x.url })))}`)],
  ].filter(([, rows]) => rows.length)
  const span = p.start === p.end ? dayName(p.start) : `${dayName(p.start)} to ${dayName(p.end)}`
  return `${title} (${span})\n${sections.map(([name, rows]) => `\n${name}\n${rows.join('\n')}`).join('\n') || '\nNothing recorded.'}`
}
