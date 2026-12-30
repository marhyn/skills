// What setup can find out by itself. Reads only.
import { addDays, ymd } from './dates.mjs'
import { github } from './github.mjs'
import { run } from './run.mjs'
import { workspaces } from './workspace.mjs'

const count = (list) => Object.fromEntries(Object.entries(list.reduce((m, x) => ({ ...m, [x]: (m[x] || 0) + 1 }), {})).sort((a, b) => b[1] - a[1]))

export async function detect(now = new Date()) {
  const problems = []
  const soft = (p) => p.catch((e) => { problems.push(e.message); return null })
  const [login, jira] = await Promise.all([
    soft(run('gh', ['api', 'user', '--jq', '.login']).then((s) => s.trim())),
    run('acli', ['jira', 'auth', 'status']).catch(() => null),
  ])
  const found = { workspaces: workspaces(), github: null, jira: null, problems }
  if (login) {
    const gh = github({ login }, problems)
    const fields = '... on PullRequest{title headRefName repository{nameWithOwner owner{login}} reviews(last:20){nodes{author{login __typename} state}} closingIssuesReferences(first:1){totalCount}}'
    const prs = await soft(gh.search(`is:pr author:${login} updated:>=${ymd(addDays(now, -90))}`, `... on PullRequest{number} ${fields}`, 50)) || []
    const reviews = prs.flatMap((p) => p.reviews.nodes.filter((r) => r.author?.__typename === 'User').map((r) => ({ repo: p.repository.nameWithOwner, by: r.author.login, state: r.state })))
    found.github = {
      login,
      prsLast90Days: prs.length,
      owners: count(prs.map((p) => p.repository.owner.login)),
      repos: count(prs.map((p) => p.repository.nameWithOwner)),
      reviewers: count(reviews.filter((r) => r.by !== login).map((r) => `${r.by} in ${r.repo}`)),
      reviewsByTheUserOnTheirOwnPrs: count(reviews.filter((r) => r.by === login).map((r) => r.repo)),
      prsThatCloseAnIssue: prs.filter((p) => p.closingIssuesReferences.totalCount).length,
      ticketPrefixes: count(prs.flatMap((p) => [...new Set((`${p.title} ${p.headRefName}`.match(/\b[A-Z][A-Z0-9]+-\d+\b/gi) || []).map((k) => k.split('-')[0].toUpperCase()))])),
    }
  }
  if (jira) {
    const pick = (name) => jira.match(new RegExp(`${name}:\\s*(\\S+)`, 'i'))?.[1] || null
    const site = pick('Site')
    const rows = await soft(run('acli', ['jira', 'workitem', 'search', '--jql', 'assignee = currentUser() AND statusCategory != Done', '--json', '--limit', '200']).then((t) => JSON.parse(t.slice(Math.max(0, t.indexOf('['))))))
    found.jira = { site: site && `https://${site.replace(/^https?:\/\//, '').replace(/\/$/, '')}`, email: pick('Email'), openTicketsByStatus: count((rows || []).map((t) => `${t.fields.status.name} (${t.fields.status.statusCategory.key})`)), projects: count((rows || []).map((t) => t.key.split('-')[0])) }
  }
  return found
}
