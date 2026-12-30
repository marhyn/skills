# A workspace on a claude.ai artifact

The board is a private artifact with a database. The tool cannot reach it, so you carry the documents: `collect` writes them to a folder and the artifact tools store them. This needs the artifact tools `db_list`, `db_write`, `db_write_files`, `publish_files` and `declare_capabilities`; load them first when they are deferred.

The config has `"store": "artifact"` and `"slug": "<artifact id>"`.

| Path | Written by | Holds |
|---|---|---|
| `items/<id>` | the user | title, keys, prs, goal, section (`queue`, `side`), rank, note, who, link, due, snooze, solo, done, keep |
| `plan/today` | the user | `rank` of the today line; items with a lower rank are today |
| `facts/current`, `facts/days` | a refresh | the next move and state per item; activity of today and the last working day |
| `weeks/<monday>` | a refresh | shipped and worked on in that week |

## Refresh

`<out>` is a folder you may upload from, such as the session's scratchpad.

1. `db_list` `items` with `as_file: true`, `limit: 1000`. `db_list` `facts` and `weeks` for their current versions.
2. Run `collect -w <workspace> --items <items file> --out <out>`. Continue when it prints `warnings: none`; otherwise tell the user first what is missing.
3. Send every entry of `<out>/manifest.json` with `db_write_files`: `op: set`, plus `ifVersion` for each document that exists already. An `items/*` entry never has a version. When one is refused because it exists, drop it: the user's copy wins. Send at most 50 files per call.
4. Reply as in SKILL.md, with a link to the board.

## Change the plan

Find the item in `items`, then `db_write` with `op: update` and its `ifVersion`.

- **Add**: `set` `items/own-<short id>` with `title`, `section`, `rank`, `goal: "other"`, `keys: []`, `prs: []`, `source: "own"`, `addedAt` (ISO time), and `who`, `link`, `due`, `note` when given. The default rank is the last one in its section plus 100.
- **Move**: a rank halfway between the new neighbours.
- **Done, snooze**: `done` or `snooze` as `YYYY-MM-DD`; `null` undoes it.

## Report

After steps 1 and 2 of a refresh: `report <range> --from <out> --items <items file>`.

## Create the board

1. Publish `assets/board.html` as `index.html`, then `declare_capabilities` with `{"db": {}}`. Save the slug in the config. When the client refuses the file, ask the user to give it access to this skill's folder.
2. Run a refresh without `--items`. Join PRs that are one piece of work before the first write.
3. `set` `plan/today` to a rank a few items down.

After a change to `assets/board.html`, republish it to the slug of each artifact workspace.
