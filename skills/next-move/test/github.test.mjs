import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { after, test } from 'node:test'
import { github } from '../scripts/lib/github.mjs'

// A stand-in `gh` that answers compare calls by commit name.
const bin = mkdtempSync(join(tmpdir(), 'next-move-'))
writeFileSync(join(bin, 'gh'), `#!/usr/bin/env node
const sha = process.argv[3].match(/\\.\\.\\.(\\w+)/)[1]
if (sha === 'gone') { console.error('Not Found'); process.exit(1) }
const line = sha === 'edited' ? '+two' : '+one'
const context = sha === 'rebased' ? ' moved' : ' same'
console.log(JSON.stringify({ files: [{ filename: 'a.js', patch: '@@ -1 +1 @@\\n' + context + '\\n' + line }] }))
`)
chmodSync(join(bin, 'gh'), 0o755)
const path = process.env.PATH
process.env.PATH = bin + delimiter + path
after(() => { process.env.PATH = path; rmSync(bin, { recursive: true }) })

const gh = github({ login: 'kim', orgs: ['acme'] }, [])
const pr = (headRefOid) => ({ headRefOid, baseRefName: 'main', repository: { nameWithOwner: 'acme/shop' } })

test('a review stays valid on the same commit and after a plain rebase', async () => {
  assert.equal(await gh.changedSince(pr('first'), 'first'), false)
  assert.equal(await gh.changedSince(pr('rebased'), 'first'), false)
})

test('a review goes out of date when the lines change or its commit is gone', async () => {
  assert.equal(await gh.changedSince(pr('edited'), 'first'), true)
  assert.equal(await gh.changedSince(pr('first'), 'gone'), true)
  assert.equal(await gh.changedSince(pr('first'), undefined), true)
})
