# Set up a workspace

A workspace is one queue, such as "work" or "open source".

1. **Detect.** Run `detect`. When `github` is null, the user has to install the GitHub CLI or run `gh auth login`; wait for that and run it again.
2. **Ask what is left**, in one round, each question with the answer `detect` suggests:
   - Which `owners` belong in this queue?
   - Which tracker? `ticketPrefixes` that match `jira.projects` suggest Jira, `prsThatCloseAnIssue` suggests GitHub Issues. Neither: none. A Jira user without `acli` can start with none.
   - For Jira: which of `openTicketsByStatus` mean "I am working on it", and which are normal after a merge?
   - Does a review have fixed steps? Ask only when `reviewsByTheUserOnTheirOwnPrs` is not empty or one reviewer dominates a repository. Otherwise GitHub's own signals fit.
   - Larger goals to group the work by? Optional.
   - Where should the board live? Local is the default. Offer the claude.ai artifact only when you have artifact tools: it adds phone access, and only an agent can refresh it.
3. **Write the config** to `~/.config/next-move/<workspace>/config.json`, as described in [config.md](config.md). For review patterns, read a few of the user's real reviews and test each pattern against them.
4. **Refresh.** For an artifact workspace, follow [artifact.md](artifact.md) from here. Done when the output has no `INCOMPLETE REFRESH`.
5. **Check it with the user.** Show `list` and ask whether the moves are right. Fix a wrong move in the config, not by hand. Offer to join PRs that are one piece of work.
6. **Hand over.** Start `serve` in the background and give the address. Mention that `refresh` can also run from cron.
