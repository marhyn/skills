// Board documents: reading the planned items, writing what a refresh produced.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// Accepts a JSON array, { documents: [] }, { docs: [] }, or one JSON object per line.
export function readItems(file) {
  if (!file || !existsSync(file)) return []
  const txt = readFileSync(file, 'utf8')
  let rows
  try {
    const j = JSON.parse(txt)
    rows = Array.isArray(j) ? j : j.documents || j.docs || [j]
  } catch {
    rows = txt.split('\n').filter((l) => l.trim().startsWith('{')).map((l) => JSON.parse(l))
  }
  return rows.filter((r) => r.id && r.data).map((r) => ({ id: r.id, ...r.data }))
}

// docs: [[path, data]]. Writes one file each plus manifest.json, and returns the manifest path.
export function writeDocuments(out, docs) {
  mkdirSync(out, { recursive: true })
  for (const f of readdirSync(out)) if (/^(facts|week|item)-.*\.json$/.test(f)) rmSync(join(out, f))
  const files = docs.map(([path, data]) => {
    const file = join(out, path.replace(/^weeks\//, 'week-').replace(/^items\//, 'item-').replace('/', '-') + '.json')
    writeFileSync(file, JSON.stringify(data))
    return { path, file, op: 'set' }
  })
  const manifest = join(out, 'manifest.json')
  writeFileSync(manifest, JSON.stringify(files, null, 1))
  return manifest
}
