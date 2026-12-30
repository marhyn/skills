// A tracker adapter is a module whose default export is { prFields?, create(cfg, ctx) }.
//
//   prFields  extra GraphQL fields the adapter needs on every pull request
//   ctx       { gh, login, warnings }: the GitHub client, the user's login, the list of warnings to add to
//
// create() returns:
//   keysOf(pr)                  ticket keys a pull request names
//   keyRe                       pattern that removes ticket keys from titles, or null
//   url(key)                    link to a ticket
//   mine()                      the user's open tickets
//   movedByMe(from, to, label)  tickets the user moved between two dates, `to` excluded
//   children(key)               tickets below an epic
//   getMany(keys, label), get(key)
//   isActive(t)                 being worked on now, so it belongs in the queue without a PR
//   isSettled(t)                a status that is fine after the merge
//   isMine(t)
//   tracksProgress              false when an open ticket does not say whether work has started
//
// A ticket is { key, title, status, cat: 'new' | 'indeterminate' | 'done', type, url, updatedAt? }.
// An adapter only reads, and reports a failed read through `warnings` instead of throwing.
import jira from './jira.mjs'
import githubIssues from './github-issues.mjs'

const none = {
  create: () => ({
    keysOf: () => [], keyRe: null, url: () => null, tracksProgress: false,
    mine: async () => [], movedByMe: async () => [], children: async () => [], getMany: async () => [], get: async () => [],
    isActive: () => false, isSettled: () => true, isMine: () => false,
  }),
}
const adapters = { none, jira, 'github-issues': githubIssues }

export function adapterFor(type = 'none') {
  if (!Object.hasOwn(adapters, type)) throw new Error(`Unknown tracker "${type}". Use one of: ${Object.keys(adapters).join(', ')}`)
  return adapters[type]
}
