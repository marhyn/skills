// Serves the board to a browser on this machine only.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'

const asset = (name) => readFileSync(new URL(`../../assets/${name}`, import.meta.url), 'utf8')
const WRITABLE = /^(items\/[A-Za-z0-9][A-Za-z0-9_-]*|plan\/today)$/

export function boardServer(store, refresh) {
  let running = null
  const server = createServer(async (req, res) => {
    const { port } = server.address()
    const hosts = [`127.0.0.1:${port}`, `localhost:${port}`]
    const send = (status, body, type = 'application/json', headers = {}) => {
      res.writeHead(status, {
        'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
        'content-security-policy': "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
        ...headers,
      })
      res.end(type === 'application/json' && body !== '' ? JSON.stringify(body) : body)
    }
    try {
      // Other websites open in the same browser must not read or change the queue.
      if (!hosts.includes(req.headers.host)) return send(403, { error: 'Open the board on 127.0.0.1' })
      const write = req.method !== 'GET'
      if (write && (!hosts.some((h) => req.headers.origin === `http://${h}`) || !/^application\/json\b/.test(req.headers['content-type'] || ''))) return send(403, { error: 'Only the board can change the queue' })

      const path = new URL(req.url, 'http://board').pathname
      if (!write && path === '/') {
        const page = asset('board.html').replace(/<link[^>]+fonts\.googleapis[^>]*>\n?/, '').replace('<script>', '<script src="/local-db.js"></script>\n<script>')
        return send(200, page, 'text/html')
      }
      if (!write && path === '/local-db.js') return send(200, asset('local-db.js'), 'text/javascript')
      if (!write && path === '/api/state') {
        const state = store.state(), etag = `"${createHash('sha1').update(JSON.stringify(state)).digest('hex')}"`
        return req.headers['if-none-match'] === etag ? send(304, '') : send(200, state, 'application/json', { etag })
      }
      if (req.method === 'POST' && path === '/api/refresh') {
        running ??= refresh().finally(() => { running = null })
        const { warnings } = await running
        return send(200, { warnings })
      }
      const doc = path.startsWith('/api/doc/') && path.slice(9)
      if (write && doc && WRITABLE.test(doc)) {
        if (req.method === 'DELETE') { store.remove(doc); return send(200, {}) }
        let body = ''
        for await (const chunk of req) if ((body += chunk).length > 1e5) return send(413, { error: 'Too large' })
        const data = JSON.parse(body)
        if (!data || typeof data !== 'object' || Array.isArray(data)) return send(400, { error: 'Send one JSON object' })
        if (req.method === 'PUT') { store.set(doc, data); return send(200, {}) }
        if (req.method === 'PATCH') { store.update(doc, data); return send(200, {}) }
      }
      send(404, { error: 'Not found' })
    } catch (e) {
      send(e instanceof SyntaxError ? 400 : 500, { error: e.message })
    }
  })
  return server
}

export const listen = (server, port) => new Promise((ok, no) => { server.once('error', no); server.listen(port, '127.0.0.1', () => ok(server.address().port)) })
