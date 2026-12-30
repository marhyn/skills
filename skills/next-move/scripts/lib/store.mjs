// The local store: one JSON file per document, under <workspace>/data.
import { linkSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const PATH = /^(items|weeks|facts|plan)\/[A-Za-z0-9][A-Za-z0-9_-]*$/

export function localStore(root) {
  const fileOf = (path) => {
    if (!PATH.test(path)) throw new Error(`Bad document path: ${path}`)
    return join(root, path + '.json')
  }
  const read = (file) => { try { return JSON.parse(readFileSync(file, 'utf8')) } catch (e) { if (e.code === 'ENOENT') return null; throw new Error(`${file}: ${e.message}`) } }
  // A reader never sees a half-written file: write beside it, then move it in place.
  const write = (path, data, { onlyNew = false } = {}) => {
    const file = fileOf(path), tmp = `${file}.${process.pid}.tmp`
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(tmp, JSON.stringify(data, null, 1), { mode: 0o600 })
    if (!onlyNew) return renameSync(tmp, file)
    try { linkSync(tmp, file) } catch (e) { if (e.code !== 'EEXIST') throw e } finally { rmSync(tmp) }
  }
  const list = (collection) => {
    let names
    try { names = readdirSync(join(root, collection)) } catch { return [] }
    return names.filter((n) => n.endsWith('.json')).sort().flatMap((n) => { const data = read(join(root, collection, n)); return data ? [{ ...data, id: n.slice(0, -5) }] : [] })
  }
  return {
    get: (path) => read(fileOf(path)),
    set: (path, data) => write(path, data),
    create: (path, data) => write(path, data, { onlyNew: true }),
    update(path, patch) {
      const now = read(fileOf(path))
      if (!now) throw new Error(`${path} does not exist`)
      const next = { ...now, ...patch }
      write(path, next)
      return next
    },
    remove: (path) => rmSync(fileOf(path), { force: true }),
    list,
    state: () => ({ items: list('items'), facts: read(fileOf('facts/current')), today: read(fileOf('plan/today')) || { rank: 0 }, weeks: list('weeks').sort((a, b) => b.start.localeCompare(a.start)).slice(0, 60) }),
  }
}

// Saves what a refresh produced. An item that already exists belongs to the user and is left alone.
export function saveRefresh(store, { docs, queue, facts }) {
  for (const [path, data] of docs) path.startsWith('items/') ? store.create(path, data) : store.set(path, data)
  if (!store.get('plan/today') && queue.length) {
    const mine = queue.filter((i) => !facts[i.id].autoDone && facts[i.id].next?.kind !== 'wait')
    store.set('plan/today', { rank: (mine[2] || mine.at(-1) || queue[0]).rank + 1 })
  }
}
