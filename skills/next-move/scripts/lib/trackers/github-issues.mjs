// GitHub Issues. Keys look like `owner/repo#12`. Nothing in this file writes.
//
// cfg: { activeLabels?: [], okAfterMergeLabels?: [] }. Without activeLabels, every open issue assigned to the user counts as theirs to do.
import { addDays, ymd } from '../dates.mjs'

const FIELDS = 'number title url state updatedAt repository{nameWithOwner} labels(first:30){nodes{name}} assignees(first:20){nodes{login}}'

function create(cfg, { gh, login, warnings }) {
  const activeLabels = cfg.activeLabels || [], okLabels = cfg.okAfterMergeLabels || []
  const has = (t, labels) => t.labels.some((l) => labels.includes(l))
  const parse = (key) => { const m = key.match(/^([^/\s]+)\/([^#\s]+)#(\d+)$/); return m && { owner: m[1], name: m[2], number: +m[3] } }

  const ticket = (n) => {
    const labels = n.labels.nodes.map((l) => l.name)
    const active = labels.find((l) => activeLabels.includes(l))
    return {
      key: `${n.repository.nameWithOwner}#${n.number}`, title: n.title, url: n.url, updatedAt: n.updatedAt, type: 'Issue', labels,
      status: n.state === 'CLOSED' ? 'Closed' : active || 'Open', cat: n.state === 'CLOSED' ? 'done' : active ? 'indeterminate' : 'new',
      assignees: n.assignees.nodes.map((a) => a.login),
    }
  }
  const guard = (label, read) => read().catch((e) => { warnings.push(`GitHub Issues (${label}): ${e.message}`); return [] })
  const search = (q, label) => guard(label, async () => (await gh.search(`is:issue ${q} ${gh.scope}`, `... on Issue{${FIELDS}}`)).map(ticket))

  const children = (key) => guard(key, async () => {
    const at = parse(key), all = []
    if (!at) throw new Error('write the key as owner/repo#number')
    let after = null
    do {
      const query = `query($owner:String!,$name:String!,$number:Int!,$after:String){repository(owner:$owner,name:$name){issue(number:$number){subIssues(first:100,after:$after){pageInfo{hasNextPage endCursor} nodes{${FIELDS}}}}}}`
      const page = (await gh.graphql(query, { ...at, after })).repository.issue.subIssues
      all.push(...page.nodes.map(ticket))
      after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null
    } while (after)
    return all
  })
  const get = (key) => guard(key, async () => {
    const at = parse(key)
    if (!at) return []
    const query = `query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){issueOrPullRequest(number:$number){... on Issue{${FIELDS}}}}}`
    const issue = (await gh.graphql(query, at)).repository.issueOrPullRequest
    return issue?.number ? [ticket(issue)] : []
  })

  return {
    // The issues GitHub itself links to the pull request ("Closes #12", or linked by hand).
    keysOf: (pr) => [...new Set((pr.closingIssuesReferences?.nodes || []).map((i) => `${i.repository.nameWithOwner}#${i.number}`))],
    keyRe: /\b(?:(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+)?(?:[\w.-]+\/[\w.-]+)?#\d+\b/gi,
    url: (key) => { const at = parse(key); return at && `https://github.com/${at.owner}/${at.name}/issues/${at.number}` },
    mine: () => search(`is:open assignee:${login}`, 'my issues'),
    movedByMe: (from, to, label) => search(`is:closed assignee:${login} closed:${ymd(from)}..${ymd(addDays(to, -1))}`, label),
    children, get,
    getMany: async (keys) => (await Promise.all(keys.map(get))).flat(),
    isActive: (t) => t.cat !== 'done' && (!activeLabels.length || has(t, activeLabels)),
    isSettled: (t) => has(t, [...okLabels, ...activeLabels]),
    isMine: (t) => t.assignees.includes(login),
    tracksProgress: activeLabels.length > 0,
  }
}

export default { prFields: 'closingIssuesReferences(first:10){nodes{number repository{nameWithOwner}}}', create }
