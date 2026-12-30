// Every GitHub read lives here. Nothing in this file writes.
import { createHash } from 'node:crypto'
import { limiter, run } from './run.mjs'

const FULL = `number title url state isDraft mergeable createdAt mergedAt updatedAt headRefName headRefOid baseRefName reviewDecision
 author{login} labels(first:20){nodes{name}} repository{nameWithOwner name}
 reviewRequests(first:10){nodes{requestedReviewer{... on User{login} ... on Team{slug}}}}
 reviews(last:30){nodes{author{login} state submittedAt body commit{oid}}}
 commits(last:60){nodes{commit{authoredDate committedDate statusCheckRollup{state}}}}`
const LIGHT = 'number title url state mergedAt headRefName author{login} repository{nameWithOwner name}'

export const ref = (pr) => `${pr.repository.nameWithOwner}#${pr.number}`

// prFields: extra GraphQL fields to read on every pull request.
export function github({ login, orgs = [] }, warnings, prFields = '') {
  const limit = limiter(6)
  const gh = (args) => limit(() => run('gh', args))
  const scope = orgs.map((o) => 'org:' + o).join(' ')

  // Null variables are left out; numbers are sent as numbers.
  async function graphql(query, vars) {
    const args = ['api', 'graphql', '-f', 'query=' + query]
    for (const [k, v] of Object.entries(vars)) if (v != null) args.push(typeof v === 'number' ? '-F' : '-f', `${k}=${v}`)
    return JSON.parse(await gh(args)).data
  }

  async function search(q, on, first = 100) {
    const all = []
    let after = null
    do {
      const query = `query($q:String!,$after:String){search(query:$q,type:ISSUE,first:${first},after:$after){pageInfo{hasNextPage endCursor} nodes{${on}}}}`
      const r = (await graphql(query, { q, after })).search
      all.push(...r.nodes.filter((n) => n.number))
      after = r.pageInfo.hasNextPage ? r.pageInfo.endCursor : null
    } while (after)
    return all
  }

  // Hash of the changed lines only, so a plain rebase keeps the same hash.
  async function changeHash(repo, base, sha) {
    const j = JSON.parse(await gh(['api', `repos/${repo}/compare/${encodeURIComponent(base)}...${sha}?per_page=100`]))
    const files = (j.files || []).map((f) => f.filename + '\n' + (f.patch ? f.patch.split('\n').filter((l) => /^[+-]/.test(l)).join('\n') : f.sha)).sort()
    return files.length >= 300 ? null : createHash('sha1').update(files.join('\0')).digest('hex')
  }

  const extra = prFields && ' ' + prFields
  const full = (q) => search(q, `... on PullRequest{${FULL}${extra}}`, 25)
  const light = (q) => search(q, `... on PullRequest{${LIGHT}${extra}}`)

  return {
    scope, graphql, search,
    open: () => full(`is:pr is:open author:${login} ${scope}`),
    askedOfMe: () => full(`is:pr is:open review-requested:${login} -author:${login} ${scope}`),
    mergedSince: (from) => full(`is:pr is:merged author:${login} ${scope} merged:>=${from}`),
    mergedBetween: (from, to) => light(`is:pr is:merged author:${login} ${scope} merged:${from}..${to}`),

    // GitHub computes `mergeable` on demand: the first read answers UNKNOWN, a later one is real.
    async settleMergeable(prs) {
      for (let i = 0; i < 3 && prs.some((p) => p.mergeable === 'UNKNOWN'); i++) {
        await new Promise((r) => setTimeout(r, 2500))
        await Promise.all(prs.filter((p) => p.mergeable === 'UNKNOWN').map(async (p) => {
          p.mergeable = (await gh(['pr', 'view', String(p.number), '-R', p.repository.nameWithOwner, '--json', 'mergeable', '--jq', '.mergeable'])).trim()
        }))
      }
      const unsure = prs.filter((p) => p.mergeable === 'UNKNOWN').map(ref)
      if (unsure.length) warnings.push(`GitHub has not worked out merge conflicts for ${unsure.join(', ')}`)
    },

    async changedSince(pr, sha) {
      if (sha === pr.headRefOid) return false
      if (!sha) return true
      try {
        const repo = pr.repository.nameWithOwner
        const [a, b] = await Promise.all([changeHash(repo, pr.baseRefName, sha), changeHash(repo, pr.baseRefName, pr.headRefOid)])
        return !(a && a === b)
      } catch { return true } // the reviewed commit is gone
    },
  }
}
