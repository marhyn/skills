---
name: next-move
description: Personal work queue for developers, with the next move on every pull request and ticket. Use when the user asks what to work on next, wants their queue refreshed or replanned, wants something put on it ("put it on my queue", "side mission"), needs text for a standup or weekly update, or wants to set up next-move.
---

# Next move

One ordered list of the user's work. A refresh reads GitHub and the tracker and works out the next move on each item. The order belongs to the user: a refresh adds items and leaves placed ones where they are.

Run everything through the tool in this skill's folder (Node 22 or newer):

```
node <this skill>/scripts/next-move.mjs <command>
```

`--help` lists the commands. GitHub and the tracker are read-only here. When the queue shows a mismatch, such as a ticket that is behind, offer to fix it and act only once the user says so.

## Pick the branch

1. Run `workspaces`. When it prints `none`, or the user wants another queue, follow [references/setup.md](references/setup.md).
2. When a command answers that the workspace lives on an artifact, follow [references/artifact.md](references/artifact.md) for every branch below.
3. Several workspaces: take the one the user names or the current repository belongs to, and pass `-w`.

## Refresh

This is the default when the user asks for nothing specific. Run `refresh`; it takes about 10 seconds. Then reply in a few lines: the top of today, what changed hands, what is new. `INCOMPLETE REFRESH` means a source failed and items may look idle: say which one, first.

## Change the plan

Make the one change the user asked for, with `add`, `move`, `done`, `snooze`, `edit` or `today`.

- "Nice to have" or "when I have time" means `--side`. "Sam asked" means `--who Sam`.
- Several PRs that are one piece of work belong on one item: `edit <item> --prs ... --keys ...` with the full lists, then `remove` the others. Ask first when a removed item has a note.
- "This one needs no review" is `edit <item> --solo`.
- When a name matches several items, the command lists them. Ask which one.

## Report

`report yesterday`, `today`, `week` or `last-week` prints text to paste. Give it to the user as printed, or reworded if they ask. They post it themselves.

## Show the board

`serve` keeps running, so start it in the background and give the user the address it prints.

## Explain a move

First match wins: conflict, failing CI, open review points, waiting for a reviewer, points to re-check, then finish, hand over or merge. `list --json` holds the facts behind each move. A new commit makes a review out of date only when the changed lines differ, so a plain rebase keeps it. To change how reviews are read, see [references/config.md](references/config.md).
