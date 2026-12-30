// Jira through `acli`. Nothing in this file writes.
//
// cfg: { site, email, projects: [], activeStatuses: [], okAfterMerge: [] }
import { limiter, run } from '../run.mjs'
import { ymd } from '../dates.mjs'

export const keysIn = (pr, keyRe) => [...new Set((`${pr.title} ${pr.headRefName}`.match(keyRe) || []).map((k) => k.toUpperCase()))]

function create(cfg, { warnings }) {
  const limit = limiter(5)
  const url = (key) => `${cfg.site}/browse/${key}`

  async function search(jql, label) {
    const txt = await limit(() => run('acli', ['jira', 'workitem', 'search', '--jql', jql, '--json', '--paginate'])).catch((e) => {
      if (/no work items|not found/i.test(e.message)) return '[]'
      warnings.push(`Jira (${label}): ${e.message}`)
      return '[]'
    })
    const at = txt.indexOf('[')
    let rows = []
    try { rows = at < 0 ? [] : JSON.parse(txt.slice(at)) } catch { warnings.push(`Jira (${label}): unreadable answer`) }
    return rows.map((t) => ({
      key: t.key, title: t.fields.summary, status: t.fields.status.name, cat: t.fields.status.statusCategory.key,
      type: t.fields.issuetype.name, assignee: t.fields.assignee?.emailAddress || null, url: url(t.key),
    }))
  }

  const active = cfg.activeStatuses || [], settled = [...(cfg.okAfterMerge || []), ...active]
  const keyRe = new RegExp(`\\b(?:${cfg.projects.join('|')})-\\d+\\b`, 'gi')
  return {
    url,
    keyRe,
    keysOf: (pr) => keysIn(pr, keyRe),
    mine: () => search('assignee = currentUser() AND statusCategory != Done', 'my tickets'),
    movedByMe: (from, to, label) => search(`status changed by currentUser() during ("${ymd(from)}","${ymd(to)}")`, label),
    children: (key) => search(`parent = ${key}`, key),
    get: (key) => search(`key = ${key}`, key),
    getMany: (keys, label) => search(`key in (${keys.join(',')})`, label),
    isActive: (t) => active.includes(t.status),
    isSettled: (t) => settled.includes(t.status),
    isMine: (t) => t.assignee === cfg.email,
    tracksProgress: true,
  }
}

export default { create }
