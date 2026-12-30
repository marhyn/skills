import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, afterEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { localStore, saveRefresh } from '../scripts/lib/store.mjs'

const cli = fileURLToPath(new URL('../scripts/next-move.mjs', import.meta.url))
let home, store
const workspace = (name, cfg = {}) => {
  mkdirSync(join(home, name), { recursive: true })
  writeFileSync(join(home, name, 'config.json'), JSON.stringify({ name, github: { login: 'kim' }, ...cfg }))
  return localStore(join(home, name, 'data'))
}
const run = (...args) => {
  const r = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', env: { ...process.env, NEXT_MOVE_HOME: home, NEXT_MOVE_WORKSPACE: '' } })
  return { ok: r.status === 0, out: r.stdout.trim(), err: r.stderr.trim() }
}
const titles = (list = 'queue') => JSON.parse(run('list', '--json').out)[list].map((i) => i.title)

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'next-move-'))
  store = workspace('work')
  const item = (id, title, rank, over) => store.set('items/' + id, { title, rank, section: 'queue', keys: [], prs: [], goal: 'other', source: 'own', ...over })
  item('a', 'Fix login', 100, { keys: ['SHOP-1'] })
  item('b', 'Fix search', 200, { prs: ['acme/shop#7'] })
  item('c', 'Write docs', 300)
  item('d', 'Try new linter', 100, { section: 'side' })
  store.set('facts/current', { items: { b: { next: { kind: 'wait', text: 'sam to review' }, nextSolo: { kind: 'merge', text: 'Merge' } } }, behind: [], warnings: [] })
  store.set('plan/today', { rank: 150 })
})
afterEach(() => rmSync(home, { recursive: true }))

test('list splits the queue the way the board does', () => {
  assert.deepEqual([titles(), titles('waiting'), titles('side')], [['Fix login', 'Write docs'], ['Fix search'], ['Try new linter']])
  assert.match(run('list').out, /TODAY\n +1 Fix login.*\nLATER\n +2 Write docs/)
})

test('add puts an item last, at a position, or on the side', () => {
  assert.ok(run('add', 'Call', 'Sam', '--who', 'Alex', '--due', '2026-05-01').ok)
  assert.ok(run('add', 'Urgent', '--to', '1').ok)
  assert.ok(run('add', 'Some day', '--side').ok)
  assert.deepEqual(titles(), ['Urgent', 'Fix login', 'Write docs', 'Call Sam'])
  assert.deepEqual(titles('side'), ['Try new linter', 'Some day'])
  const call = store.list('items').find((i) => i.title === 'Call Sam')
  assert.deepEqual([call.who, call.due], ['Alex', '2026-05-01'])
})

test('move takes a position, top or side, and finds items by title, key and PR', () => {
  run('move', 'docs', '1')
  assert.deepEqual(titles(), ['Write docs', 'Fix login'])
  run('move', 'shop-1', 'top')
  assert.deepEqual(titles(), ['Fix login', 'Write docs'])
  run('move', 'docs', 'side')
  assert.deepEqual(titles('side'), ['Try new linter', 'Write docs'])
  assert.match(run('edit', 'shop#7', '--solo').out, /Fix search/)
  assert.deepEqual(titles(), ['Fix login', 'Fix search'])
})

test('done and snooze take an item off the queue and give it back', () => {
  run('done', '1')
  assert.deepEqual(titles(), ['Write docs'])
  run('done', 'login', '--undo')
  run('snooze', 'docs', '3')
  assert.deepEqual([titles(), titles('snoozed')], [['Fix login'], ['Write docs']])
  run('snooze', 'docs', 'off')
  assert.deepEqual(titles(), ['Fix login', 'Write docs'])
})

test('today moves the line', () => {
  run('today', '2')
  assert.match(run('list').out, /Write docs.*\nLATER/)
  run('today', '0')
  assert.match(run('list').out, /TODAY\nLATER/)
})

test('mistakes are explained and change nothing', () => {
  const before = JSON.stringify(store.state())
  for (const [args, message] of [
    [['done', 'fix'], /matches several items/], [['done', 'nope'], /Nothing matches/], [['done', '9'], /no position 9/], [['done'], /Name an item/],
    [['move', 'docs', 'x'], /not a position/], [['add'], /title/], [['add', 'x', '--due', 'friday'], /not a date/], [['add', 'x', '--link', 'javascript:1'], /https/],
    [['edit', 'docs'], /what to change/], [['fly'], /Unknown command/], [['list', '--nope'], /nope/],
  ]) {
    const r = run(...args)
    assert.equal(r.ok, false, args.join(' '))
    assert.match(r.err, message)
    assert.doesNotMatch(r.err, /\n\s+at /)
  }
  assert.equal(JSON.stringify(store.state()), before)
})

test('with several workspaces, one has to be named; an artifact workspace is refused', () => {
  workspace('oss', { store: 'artifact' })
  assert.match(run('list').err, /oss, work/)
  assert.ok(run('list', '-w', 'work').ok)
  assert.match(run('list', '-w', 'oss').err, /artifact/)
  assert.match(run('list', '-w', 'zzz').err, /No workspace "zzz"/)
})

test('a broken config is explained in full', () => {
  workspace('bad', { github: {}, tracker: { type: 'jira' }, review: { chains: { default: 'self' }, fixPattern: '(' }, goals: [{ id: 'x', title: 'X' }, { id: 'x' }] })
  const { err } = run('list', '-w', 'bad')
  for (const m of [/github\.login/, /tracker\.site/, /tracker\.projects/, /chains\["default"\]/, /fixPattern/, /goals\[1\]/, /share an id/]) assert.match(err, m)
})

test('a refresh adds new items and never overwrites one the user has', () => {
  const docs = [['items/a', { title: 'Changed by refresh', rank: 1 }], ['items/new', { title: 'New', rank: 400, section: 'queue' }]]
  saveRefresh(store, { docs, queue: [], facts: {} })
  assert.equal(store.get('items/a').title, 'Fix login')
  assert.equal(store.get('items/new').title, 'New')
  assert.equal(store.get('plan/today').rank, 150)
})

test('report reads a collected folder and refuses unknown ranges', () => {
  const dir = join(home, 'out')
  mkdirSync(dir)
  const empty = { shipped: [], worked: [] }
  writeFileSync(join(dir, 'facts-current.json'), JSON.stringify({ items: {}, warnings: ['Jira: no access'] }))
  writeFileSync(join(dir, 'facts-days.json'), JSON.stringify({ today: { start: '2026-03-12', end: '2026-03-12', ...empty }, yesterday: { start: '2026-03-11', end: '2026-03-11', ...empty, shipped: [{ title: 'Speed', keys: [], prs: [] }] } }))
  const r = run('report', '--from', dir)
  assert.equal(r.out, 'Yesterday (Wed 11 Mar)\n\nShipped\n- Speed')
  assert.match(r.err, /incomplete[\s\S]*no access/)
  assert.match(run('report', 'year').err, /yesterday, today, week, last-week/)
  assert.match(run('report', '--from', home).err, /no collected documents/)
})

test('document paths cannot leave the store', () => {
  for (const p of ['items/../../x', '../x', 'items/', 'other/x', 'items/a/b']) assert.throws(() => store.set(p, {}), /Bad document path/)
  assert.equal(existsSync(join(home, 'x.json')), false)
})
