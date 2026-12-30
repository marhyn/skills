# Skills

Skills for coding agents. Each one works with any agent that can read a `SKILL.md` and run a shell command.

## Planning

- **[next-move](skills/next-move)**: a personal work queue that tells you the next move on each of your pull requests and tickets.

## Install

```
npx skills add marhyn/skills
```

Or copy a folder from `skills/` to where your agent keeps its skills.

---

## next-move

![The board: a numbered queue, a today line, and what you are waiting for](docs/board.png)

Open pull requests, reviews and tickets each live in their own tab. `next-move` reads them and answers one question per piece of work: what do I do next? Fix the points Sam left, resolve the conflict, ask for a review, merge, or wait.

- **Your order.** You decide what comes first. A refresh adds new work and never reorders yours.
- **Read-only.** It never changes GitHub or your tracker and never posts anything.
- **On your machine.** The queue is a folder of JSON files, and the board is served to your own browser only.
- **Standup text.** `report yesterday` prints what shipped, what is in progress and what you are waiting for.

### Start

You need Node 22 or newer and the [GitHub CLI](https://cli.github.com), signed in. A tracker is optional: GitHub Issues works out of the box, Jira needs [`acli`](https://developer.atlassian.com/cloud/acli/).

Ask your agent to **"set up next-move"**. It finds what it can and asks about the rest. After that:

- "What should I do next?"
- "Put 'call the bank' on my queue, Sam asked"
- "Give me my standup text"

### Without an agent

The skill is a thin layer over a command-line tool with no dependencies:

```
node skills/next-move/scripts/next-move.mjs --help
```

Write the config by hand with the [config reference](skills/next-move/references/config.md). To keep the queue fresh, run `refresh` from cron, with the folders of `node` and `gh` on its `PATH`.

### Limits

Code has to be on GitHub. The queue is personal: there are no shared boards.

## Develop

`npm test` runs everything, without network access or real accounts.

## License

[MIT](LICENSE)
