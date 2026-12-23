# Bot status

Shows at a glance which Orca bots need you, which are running and which are idle.

## What it shows

- **Sidebar panel "Bot status"**: one row per bot, in three groups, always in this order:
  - **Needs you** (warning tone, bell icon, framed): the question the bot is asking, or the item title. Newest ask first.
  - **Running** (accent tone, activity icon): the item in progress and how many workers run for it.
  - **Idle** (neutral tone, pause icon): "Nothing open", "Paused", or counts of waiting and planned items.

  Every group has a text label and a count, not only a colour. Empty groups are hidden. With no bots the panel says "No bots yet." Pressing a row opens that bot's home chat in Orca.
- **Status bar item**: a short count such as `2 need you · 3 running`. Warning tone while any bot needs you, neutral otherwise. The tooltip names the bots.
- **Desktop notification**: one when a bot newly moves into Needs you (title `<bot> needs you`, body the question). None while it stays there, none on the first poll after Orca or the plugin starts, none from a failed poll.

Bots are found at run time. Nothing about any bot, project or person is written into the plugin.

## Where the data comes from (read this)

Orca's plugin host API has no method that reads bots or their items, and none that opens a bot chat. So the plugin's worker runs the public `orca` CLI and reads its `--json` output. **That is not a documented plugin API.** The access list Orca shows when you load the plugin does not mention these CLI calls. They are allowed only because the plugin runs as a `trusted-worker`, which Orca describes as "runs its own code in a separate Node.js process on the Orca host, with your user account's access to that machine."

All CLI calls live in `src/cli.ts`, behind a fixed allow-list. Nothing else is ever run:

```sh
orca bot list --json                                        # every 30 s
orca bot item list --bot <name> --limit 100 --json          # every 30 s, once per bot, one at a time
orca bot chats --bot <name> --json                          # only when you press a row
orca bot chats open <chat-id> --bot <name> --focus --json   # only when you press a row, only if that home chat is not closed
```

- Each call runs with `execFile` and an argument array, never through a shell. Each has a 15 s timeout.
- Bot names and chat ids come only from the CLI's own JSON. Names that look like flags or hold control characters are refused.
- Item titles and questions are shown as plain text and never passed to a command.
- One poll at a time. After a failure the gap doubles, up to 5 minutes.
- The CLI is found from `ORCA_CLI_COMMAND`, then the CLI inside the running Orca app bundle, then `orca` on `PATH`.
- If the CLI is missing or fails, the panel and status bar say "Bot status unavailable" and show no rows. Old status is never shown as current.
- A closed home chat is never reopened. Pressing that row just shows a short note.

The plugin is read-only. It never sends a message, changes an item, starts an agent or runs an automation. Opening a chat that is already running is the only thing it changes, and only the view.

## Access it asks for

| Ask | Why |
| --- | --- |
| `trusted-worker` execution | The worker polls in the background, updates the status bar and runs the CLI calls above. |
| `notifications:show` | The one desktop notification when a bot newly needs you. |

The status bar update needs no capability. No storage, settings or secrets. A plugin restart counts as a first poll, so it never notifies for bots that already needed you.

## Load it

Loading runs this code in your Orca app, so only you should approve it. Run:

```sh
orca plugin dev load /path/to/orca-bot-status
```

It stops with `approval_required` and prints what it would be granted (trusted worker, notifications) and the same command with `--approve <fingerprint>`. Run that printed command to load it. Then open the panel:

```sh
orca plugin open local.bot-status --panel bot-status
```

To remove it: `orca plugin dev unload /path/to/orca-bot-status`.

## Develop

```sh
orca plugin validate .
orca plugin test .      # 28 tests: grouping and order, status bar text and tone, notification rule, CLI allow-list
orca plugin check .     # renders the panel in 4 states: all-groups, only-idle, no-bots, unavailable
npx -p typescript@5 tsc -p .
```

Tests and checks replace `src/cli.ts` with made-up bots (`src/fixtures.ts`), so they never show real bot data.

## Files

- `src/cli.ts`: the only code that runs anything (the allow-list above).
- `src/status.ts`: grouping, row text, status bar text and the notification rule. No I/O.
- `src/worker.ts`: the 30 s poll, status bar, notifications, and answers to the panel.
- `src/panel.tsx`: the sidebar panel.
- `src/protocol.ts`: the panel and worker contract.
