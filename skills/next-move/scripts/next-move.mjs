#!/usr/bin/env node
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { detect } from './lib/detect.mjs'
import { readItems, writeDocuments } from './lib/documents.mjs'
import { addDays, ymd } from './lib/dates.mjs'
import { between, findItem, lists, nextOf, rankAt } from './lib/plan.mjs'
import { refresh } from './lib/refresh.mjs'
import { RANGES, readCollected, report } from './lib/report.mjs'
import { boardServer, listen } from './lib/server.mjs'
import { localStore, saveRefresh } from './lib/store.mjs'
import { UserError, openWorkspace, readConfig, workspaces } from './lib/workspace.mjs'

const HELP = `next-move <command> [-w workspace]

  refresh                      read GitHub and the tracker, update the queue
  list [--json]                show the queue
  add <title>                  --who, --link, --due YYYY-MM-DD, --note, --goal, --side, --to N
  move <item> <position>       or: move <item> top | side | queue
  done <item> [--undo]
  snooze <item> <days | YYYY-MM-DD | off>
  edit <item>                  --title, --note, --who, --link, --due, --goal, --keys A,B, --prs owner/repo#1,...
                               --solo / --no-solo (no peer review needed), --keep / --no-keep (stay after the merge)
  remove <item>
  today <n>                    put the today line below position n
  report [yesterday | today | week | last-week]   text for a standup or weekly update
                               --links, --no-refresh, --from DIR --items F (read a collect folder)
  serve [--port 4747]          show the board on http://127.0.0.1:4747
  detect                       show what setup can find out: GitHub login, owners, reviewers, tracker
  workspaces                   list the workspaces
  collect --out DIR [--items F]   write the documents to a folder instead of the local store; --config F
                               reads a config from anywhere

<item> is a queue position, an id, a ticket key, a PR (repo#1), or part of the title.`

const text = { type: 'string' }, flag = { type: 'boolean' }
const fail = (m) => { throw new UserError(m) }
const day = (v) => /^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : fail(`"${v}" is not a date. Write it as YYYY-MM-DD.`)
const position = (v) => /^[1-9]\d*$/.test(v ?? '') ? +v : fail(`"${v ?? ''}" is not a position`)
const web = (v) => v === '' || /^https:\/\//.test(v) ? v : fail('A link starts with https://')
const split = (v) => v.split(',').map((x) => x.trim()).filter(Boolean)

function parse(argv) {
  try {
    return parseArgs({
      args: argv, allowPositionals: true, allowNegative: true,
      options: {
        workspace: { ...text, short: 'w' }, help: { ...flag, short: 'h' }, json: flag, undo: flag, side: flag, solo: flag, keep: flag,
        who: text, link: text, due: text, note: text, goal: text, title: text, links: flag, refresh: flag, from: text, keys: text, prs: text, to: text, port: text, config: text, out: text, items: text,
      },
    })
  } catch (e) { return fail(e.message) }
}

function open(name) {
  const ws = openWorkspace(name)
  if (ws.cfg.store === 'artifact') fail(`Workspace "${ws.name}" lives on a claude.ai artifact, so this command cannot reach it. See references/artifact.md.`)
  const store = localStore(join(ws.dir, 'data'))
  return { ...ws, store, refresh: async () => { const r = await refresh(ws.cfg, store.list('items')); saveRefresh(store, r); return r } }
}

function show(state) {
  const l = lists(state), warnings = state.facts?.warnings || []
  const line = (i, n) => `${n === undefined ? '  -' : String(n + 1).padStart(3)} ${i.title}  -> ${nextOf(i, state.facts).text}  [${i.id}]`
  const out = []
  if (warnings.length) out.push(`INCOMPLETE REFRESH\n${warnings.map((w) => '  ' + w).join('\n')}`)
  const cut = l.queue.filter((i) => i.rank <= state.today.rank).length
  out.push('TODAY', ...l.queue.slice(0, cut).map((i, n) => line(i, n)), 'LATER', ...l.queue.slice(cut).map((i, n) => line(i, n + cut)))
  for (const [name, rows] of [['WAITING ON OTHERS', l.waiting], ['SIDE', l.side], ['SNOOZED', l.snoozed]]) if (rows.length) out.push(name, ...rows.map((i) => line(i)))
  const behind = state.facts?.behind || []
  if (behind.length) out.push('TICKETS BEHIND', ...behind.map((b) => `  - ${b.key} is still ${b.status}: ${b.title}`))
  return out.join('\n')
}

const fields = (v) => {
  const d = {}
  for (const k of ['title', 'note', 'who', 'goal']) if (v[k] !== undefined) d[k] = v[k]
  if (d.title === '') fail('A title cannot be empty')
  if (v.link !== undefined) d.link = web(v.link)
  if (v.due !== undefined) d.due = v.due && day(v.due)
  return d
}

const commands = {
  workspaces: () => workspaces().join('\n') || 'none',

  detect: async () => JSON.stringify(await detect(), null, 2),

  async collect({ values: v }) {
    if (!v.out) fail('collect needs --out')
    const r = await refresh(v.config ? readConfig(v.config) : openWorkspace(v.workspace).cfg, readItems(v.items))
    const manifest = writeDocuments(v.out, r.docs)
    const line = (i) => `  ${r.facts[i.id].autoDone ? 'DONE' : r.facts[i.id].next.kind.padEnd(6)} ${i.id}  ${i.title}  -> ${r.facts[i.id].next?.text || ''}`
    return [
      `warnings: ${r.warnings.length ? '\n  ' + r.warnings.join('\n  ') : 'none'}`, 'QUEUE', ...r.queue.map(line), 'SIDE', ...r.side.map(line),
      `NEW: ${r.added.map((i) => i.id).join(', ') || 'none'}`, `TICKETS BEHIND: ${r.behind.map((b) => `${b.key} (${b.status})`).join(', ') || 'none'}`, `FILES: ${manifest}`,
    ].join('\n')
  },

  async refresh({ values: v }) {
    const { store, refresh } = open(v.workspace)
    const { added } = await refresh()
    return `${show(store.state())}\nNEW: ${added.map((i) => i.title).join(', ') || 'none'}`
  },

  list({ values: v }) {
    const state = open(v.workspace).store.state()
    if (!v.json) return show(state)
    return JSON.stringify(Object.fromEntries(Object.entries(lists(state)).map(([k, rows]) => [k, rows.map((i) => ({ ...i, next: nextOf(i, state.facts), facts: state.facts?.items?.[i.id] || null }))])), null, 1)
  },

  add({ values: v, args }) {
    const title = args.join(' ').trim() || fail('Give the item a title')
    const { store } = open(v.workspace), state = store.state(), section = v.side ? 'side' : 'queue', list = lists(state)[section]
    const id = 'own-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5)
    const rank = v.to ? rankAt(list, position(v.to)) : between(list.at(-1)?.rank, null)
    store.create('items/' + id, { goal: 'other', ...fields(v), title, section, rank, keys: [], prs: [], source: 'own', addedAt: new Date().toISOString() })
    return `Added: ${title}  [${id}]`
  },

  move({ values: v, args: [what, where] }) {
    const { store } = open(v.workspace), state = store.state(), item = findItem(state, what ?? ''), l = lists(state)
    const section = where === 'side' ? 'side' : 'queue', others = l[section].filter((i) => i.id !== item.id)
    const rank = where === 'side' || where === 'queue' ? between(others.at(-1)?.rank, null) : rankAt(others, where === 'top' ? 1 : position(where))
    store.update('items/' + item.id, { section, rank })
    return `Moved: ${item.title}`
  },

  done({ values: v, args }) {
    const { store } = open(v.workspace), item = findItem(store.state(), args.join(' '))
    store.update('items/' + item.id, { done: v.undo ? null : ymd(new Date()) })
    return `${v.undo ? 'Open again' : 'Done'}: ${item.title}`
  },

  snooze({ values: v, args: [what, until] }) {
    const { store } = open(v.workspace), item = findItem(store.state(), what ?? '')
    const snooze = until === 'off' ? null : /^\d{1,3}$/.test(until ?? '') ? ymd(addDays(new Date(), +until)) : day(until ?? '')
    store.update('items/' + item.id, { snooze })
    return snooze ? `Snoozed until ${snooze}: ${item.title}` : `Awake: ${item.title}`
  },

  edit({ values: v, args }) {
    const { store } = open(v.workspace), item = findItem(store.state(), args.join(' ')), d = fields(v)
    for (const k of ['solo', 'keep']) if (v[k] !== undefined) d[k] = v[k]
    for (const k of ['keys', 'prs']) if (v[k] !== undefined) d[k] = split(v[k])
    if (!Object.keys(d).length) fail('Say what to change, for example --note "..."')
    store.update('items/' + item.id, d)
    return `Changed ${Object.keys(d).join(', ')}: ${d.title || item.title}`
  },

  remove({ values: v, args }) {
    const { store } = open(v.workspace), item = findItem(store.state(), args.join(' '))
    store.remove('items/' + item.id)
    return `Removed: ${item.title}${item.source === 'auto' ? '\nIt comes back with the next refresh while its PR or ticket is open. Use "snooze" or "move ... side" to keep it out of the way.' : ''}`
  },

  today({ values: v, args: [n] }) {
    const { store } = open(v.workspace), { queue } = lists(store.state()), at = n === '0' ? 0 : position(n)
    store.set('plan/today', { rank: at >= queue.length ? (queue.at(-1)?.rank ?? 0) + 1 : between(queue[at - 1]?.rank, queue[at].rank) })
    return `Today holds ${Math.min(at, queue.length)} item${at === 1 ? '' : 's'}`
  },

  async report({ values: v, args: [range = 'yesterday'] }) {
    if (!RANGES.includes(range)) fail(`Report on one of: ${RANGES.join(', ')}`)
    let data
    if (v.from) data = readCollected(v.from, v.items)
    else {
      const { store, refresh } = open(v.workspace)
      const read = () => ({ ...store.state(), days: store.get('facts/days') })
      data = read()
      const age = Date.now() - new Date(data.facts?.checkedAt || 0)
      if (v.refresh !== false && (age > 36e5 || data.days?.today?.start !== ymd(new Date()))) { await refresh(); data = read() }
    }
    if (data.facts?.warnings?.length) console.error(`The last refresh was incomplete, so this may miss something:\n${data.facts.warnings.map((w) => '  ' + w).join('\n')}\n`)
    return report(data, range, { links: v.links })
  },

  async serve({ values: v }) {
    const { store, refresh, name } = open(v.workspace)
    const wanted = v.port === undefined ? 4747 : /^\d{1,5}$/.test(v.port) ? +v.port : fail(`"${v.port}" is not a port`)
    const port = await listen(boardServer(store, refresh), wanted).catch((e) => fail(e.code === 'EADDRINUSE' ? `Port ${wanted} is in use. Pick another with --port.` : e.message))
    return `Board for "${name}": http://127.0.0.1:${port}  (Ctrl+C stops it)`
  },
}

try {
  const { values, positionals: [command, ...args] } = parse(process.argv.slice(2))
  if (values.help || !command) console.log(HELP)
  else if (!Object.hasOwn(commands, command)) fail(`Unknown command "${command}"\n\n${HELP}`)
  else console.log(await commands[command]({ values, args }))
} catch (e) {
  console.error(e instanceof UserError ? e.message : e.stack)
  process.exitCode = 1
}
