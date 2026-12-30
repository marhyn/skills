import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { boardServer, listen } from '../scripts/lib/server.mjs'
import { localStore } from '../scripts/lib/store.mjs'

let dir, store, server, port, refreshes = 0
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'next-move-'))
  store = localStore(dir)
  store.set('items/a', { title: 'A', rank: 1 })
  server = boardServer(store, async () => { refreshes++; await new Promise((r) => setTimeout(r, 50)); return { warnings: ['w'] } })
  port = await listen(server, 0)
})
after(() => { server.close(); server.closeAllConnections(); rmSync(dir, { recursive: true }) })

const send = (method, path, { body, ...headers } = {}) => new Promise((ok, no) => {
  const req = request({ host: '127.0.0.1', port, method, path, headers: { host: `127.0.0.1:${port}`, ...(method === 'GET' ? {} : { origin: `http://127.0.0.1:${port}`, 'content-type': 'application/json' }), ...headers } }, (res) => {
    let text = ''
    res.on('data', (c) => { text += c }).on('end', () => ok({ status: res.statusCode, headers: res.headers, text }))
  })
  req.on('error', no).end(body)
})

test('the board page loads nothing from other sites', async () => {
  const page = await send('GET', '/')
  assert.equal(page.status, 200)
  assert.match(page.text, /src="\/local-db\.js"/)
  assert.doesNotMatch(page.text, /(?:src|href)="https?:/)
  assert.match(page.headers['content-security-policy'], /default-src 'none'/)
  assert.equal((await send('GET', '/local-db.js')).status, 200)
})

test('state is sent once per change', async () => {
  const first = await send('GET', '/api/state')
  assert.equal(JSON.parse(first.text).items[0].title, 'A')
  assert.equal((await send('GET', '/api/state', { 'if-none-match': first.headers.etag })).status, 304)
})

test('the board edits, adds and removes items', async () => {
  assert.equal((await send('PATCH', '/api/doc/items/a', { body: '{"rank":5}' })).status, 200)
  assert.deepEqual(store.get('items/a'), { title: 'A', rank: 5 })
  await send('PUT', '/api/doc/items/b', { body: '{"title":"B"}' })
  await send('PUT', '/api/doc/plan/today', { body: '{"rank":9}' })
  assert.deepEqual([store.get('items/b').title, store.get('plan/today').rank], ['B', 9])
  await send('DELETE', '/api/doc/items/b')
  assert.equal(store.get('items/b'), null)
})

test('other sites can neither read nor write', async () => {
  assert.equal((await send('GET', '/api/state', { host: `evil.example:${port}` })).status, 403)
  assert.equal((await send('PATCH', '/api/doc/items/a', { body: '{"rank":0}', origin: 'https://evil.example' })).status, 403)
  assert.equal((await send('PATCH', '/api/doc/items/a', { body: '{"rank":0}', 'content-type': 'text/plain' })).status, 403)
  assert.equal((await send('POST', '/api/refresh', { origin: 'https://evil.example' })).status, 403)
  assert.equal(store.get('items/a').rank, 5)
  assert.equal(refreshes, 0)
})

test('only items and the today line are writable, with valid JSON', async () => {
  for (const p of ['facts/current', 'items/../plan/x', 'items/%2e%2e%2fx', 'weeks/2026-01-01']) assert.equal((await send('PUT', '/api/doc/' + p, { body: '{}' })).status, 404, p)
  assert.equal((await send('PUT', '/api/doc/items/x', { body: '[1]' })).status, 400)
  assert.equal((await send('PUT', '/api/doc/items/x', { body: '{' })).status, 400)
  assert.equal(store.get('items/x'), null)
})

test('two refreshes at once run as one', async () => {
  const both = await Promise.all([send('POST', '/api/refresh', { body: '{}' }), send('POST', '/api/refresh', { body: '{}' })])
  assert.deepEqual(both.map((r) => JSON.parse(r.text)), [{ warnings: ['w'] }, { warnings: ['w'] }])
  assert.equal(refreshes, 1)
})
