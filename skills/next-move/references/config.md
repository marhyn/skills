# Config

One file per workspace: `~/.config/next-move/<workspace>/config.json` (`$XDG_CONFIG_HOME` is respected, `NEXT_MOVE_HOME` replaces the folder). The queue is stored beside it in `data/`. Every command checks the config and names each mistake.

Only `github.login` is required.

```json
{
  "name": "Work queue",
  "github": { "login": "kim", "orgs": ["acme"] },
  "tracker": { "type": "none" },
  "goals": [{ "id": "checkout", "title": "New checkout", "match": "checkout|cart" }]
}
```

| Key | Meaning |
|---|---|
| `name` | Heading of the board |
| `github.orgs` | Organizations or users whose repositories count. Left out: every repository |
| `store` | `local` (default) or `artifact` |
| `hideTitles` | Patterns. PRs with a matching title stay out |
| `staleDays` | New items idle for longer start as side missions. Default 60 |
| `mergedLookbackDays` | How far back merged PRs count for tickets that are behind. Default 90 |
| `repoNames` | Shorter names on the board, `{ "long-repository-name": "short" }` |

All patterns are case-insensitive regular expressions.

## Tracker

**None**: `{ "type": "none" }`, or leave `tracker` out.

**GitHub Issues**: `{ "type": "github-issues" }`. A PR belongs to the issues it closes. Open issues assigned to the user join the queue.
- `activeLabels`: with it, only issues with one of these labels join, and an open PR on an unlabelled issue marks the issue as behind.
- `okAfterMergeLabels`: labels that are fine on an open issue after its PR merged.

**Jira**: needs [`acli`](https://developer.atlassian.com/cloud/acli/), signed in. A PR belongs to the tickets named in its title or branch.

```json
{ "type": "jira", "site": "https://example.atlassian.net", "email": "kim@example.com", "projects": ["SHOP"],
  "activeStatuses": ["In Progress"], "okAfterMerge": ["Testing"] }
```

- `activeStatuses`: the user's tickets in these statuses join the queue without a PR.
- `okAfterMerge`: statuses that are normal after the merge. Any other open status counts as behind.

**Another tracker**: write one adapter file. The contract is at the top of `scripts/lib/trackers/index.mjs`.

## Goals

A goal groups items on the board: `id`, `title`, optional `tag` (short name), `collapsed`. An item joins the first goal that fits, by `epics` (parent tickets, whose progress is shown), `keys` (single tickets), then `match` (pattern on title and repository). GitHub issue keys are written `owner/repo#12`.

## Review

Leave `review` out to use GitHub's own signals: requested reviewers, approvals, changes requested, and required reviews.

Set it when a team reviews in fixed steps, or when reviews state their result in words:

```json
{
  "chains": { "acme/shop": ["self", "sam"], "default": ["self"] },
  "fixPattern": "\\b(\\w+) points? to fix",
  "cleanPattern": "nothing left to fix",
  "readyLabel": "Ready for review",
  "handoverStatuses": ["Code Review"]
}
```

- `chains`: the review steps per repository. `self` is a review posted under the user's own login, for example by their agent. Other names are GitHub logins. Repositories without a chain, when there is no `default`, use GitHub's own signals.
- `fixPattern`: recognises a review with open points. Its first group is the number, as a digit or a word up to ten.
- `cleanPattern`: recognises a review without open points.
- `readyLabel`: a draft with this label counts as finished.
- `handoverStatuses`: ticket statuses that mean the peer has it.

`self` needs both patterns, because GitHub does not let people approve their own PR.
