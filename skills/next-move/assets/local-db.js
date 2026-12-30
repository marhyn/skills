// Gives the board the same small database interface it has on claude.ai, backed by the local server.
{
  const call = async (method, path, body) => {
    const r = await fetch('/api/' + path, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText)
    return r.json()
  }
  const watchers = []
  let state = null, etag = '', down = 0, busy = null
  const pull = async () => {
    try {
      const r = await fetch('/api/state', { headers: etag ? { 'if-none-match': etag } : {} })
      if (r.status !== 304) {
        if (!r.ok) throw new Error(r.statusText)
        state = await r.json(); etag = r.headers.get('etag')
        watchers.forEach((w) => w.ok(state))
      } else if (down > 2) watchers.forEach((w) => w.ok(state))
      down = 0
    } catch { if (++down === 3) watchers.forEach((w) => w.bad?.()) }
  }
  const sync = () => busy ??= pull().finally(() => { busy = null })
  const watch = (pick) => (ok, bad) => { const w = { ok: (s) => ok(pick(s)), bad }; watchers.push(w); if (state) w.ok(state) }
  const change = async (...a) => { await call(...a); await busy; await sync() }
  const rows = (list) => ({ docs: list.map(({ id, ...d }) => ({ id, data: () => d })) })
  const one = (d) => ({ exists: !!d, data: () => d })
  const collection = (name) => { const q = { limit: () => q, orderBy: () => q, onSnapshot: watch((s) => rows(s[name])) }; return q }
  self.nextMoveDb = {
    collection,
    doc: (path) => ({
      onSnapshot: watch((s) => one(path === 'plan/today' ? s.today : s.facts)),
      set: (d) => change('PUT', 'doc/' + path, d),
      update: (d) => change('PATCH', 'doc/' + path, d),
      delete: () => change('DELETE', 'doc/' + path),
    }),
    refresh: async () => { const r = await call('POST', 'refresh', {}); await busy; await sync(); return r },
  }
  sync()
  setInterval(() => document.hidden || sync(), 2000)
  document.addEventListener('visibilitychange', () => document.hidden || sync())
}
