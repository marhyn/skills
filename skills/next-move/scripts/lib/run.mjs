import { execFile } from 'node:child_process'

export const run = (cmd, args) => new Promise((ok, fail) =>
  execFile(cmd, args, { maxBuffer: 64e6, timeout: 50000 }, (e, so, se) =>
    e ? fail(new Error(`${cmd} ${args.slice(0, 3).join(' ')}: ${(se || e.message).slice(0, 300)}`)) : ok(so)))

// At most `n` calls at once: enough to be quick, gentle on the machine and the APIs.
export function limiter(n) {
  let active = 0
  const queue = []
  const next = () => {
    if (active >= n || !queue.length) return
    active++
    const [f, ok, no] = queue.shift()
    f().then(ok, no).finally(() => { active--; next() })
  }
  return (f) => new Promise((ok, no) => { queue.push([f, ok, no]); next() })
}
