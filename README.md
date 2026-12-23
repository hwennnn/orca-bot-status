# Bot status

An Orca plugin that tells you at a glance which bots need you.

## What it looks like

![Status bar item naming the bot that needs you: Needs you: Alpha](docs/status-one-needs-you.svg)

![Several bots need you, shortened with +N, with the tooltip listing each ask](docs/status-several-need-you.svg)

![No bot needs you: a quiet count, 3 running](docs/status-running.svg)

![Status cannot be read: Bot status unavailable](docs/status-unavailable.svg)

*Mocked with made-up bots. The text is what the plugin produces; the images are drawn by `node scripts/screenshots.ts`.*

## What it shows

- **Status bar item, on the left.**
  - When bots need you, it names them in the warning tone: `Needs you: Alpha, Beta`. If the names do not fit in Orca's 64 characters, whole names are dropped from the end and counted: `Needs you: Alpha, Beta +2`. A name is never cut in half.
  - The tooltip has one short line per bot that needs you, with what it asks (at most 256 characters; extra bots become `+N more`).
  - When no bot needs you, it is a quiet count in the neutral tone: `5 running`, `Bots idle` or `No bots`.
  - When status cannot be read, it says `Bot status unavailable` in the neutral tone and shows no old status.
- **Pressing the item** opens the home chat of the first bot it names, but only if that chat is open. When no bot needs you, or the chat is closed, pressing does nothing. The same action is in the command palette as "Open the bot that needs you".
- **Desktop notification**: one when a bot newly needs you (title `<bot> needs you`, body its question). None while it stays there, none on the first check after Orca or the plugin starts, none from a failed check.

Bots are found at run time. The plugin names no bot, project or person.

## Where the data comes from (read this)

Orca's plugin host API has no method that reads bots or their items, and none that opens a bot chat. So the plugin's worker runs the public `orca` CLI and reads its `--json` output. **That is not a documented plugin API.** The access list Orca shows when you load the plugin does not mention these CLI calls. They work only because the plugin runs as a `trusted-worker`, which Orca describes as "runs its own code in a separate Node.js process on the Orca host, with your user account's access to that machine."

All CLI calls live in `src/cli.ts`, behind a fixed allow-list. Nothing else is ever run:

```sh
orca bot list --json                                        # every 30 s
orca bot item list --bot <name> --limit 100 --json          # every 30 s, once per bot, one at a time
orca bot chats --bot <name> --json                          # only when you press the item
orca bot chats open <chat-id> --bot <name> --focus --json   # only when you press it, only if that home chat is not closed
```

- Each call runs with `execFile` and an argument array, never through a shell. Each has a 15 s timeout.
- Bot names and chat ids come only from the CLI's own JSON. Names that look like flags or hold control characters are refused.
- Item titles and questions are shown as plain text and never passed to a command.
- One check at a time. After a failure the gap doubles, up to 5 minutes.
- The CLI is found from `ORCA_CLI_COMMAND`, then the CLI inside the running Orca app bundle, then `orca` on `PATH`.

The plugin is read-only. It never sends a message, changes an item, starts an agent or runs an automation. Opening a chat that is already open is the only thing it changes, and only the view.

## Access it asks for

| Ask | Why |
| --- | --- |
| `trusted-worker` execution | The worker checks in the background, updates the status bar, handles the press and runs the CLI calls above. |
| `notifications:show` | The one desktop notification when a bot newly needs you. |

Updating the status bar and registering the command need no capability. No storage, settings or secrets. A plugin restart counts as a first check, so it never notifies for bots that already needed you.

Needs Orca 1.4.300 or newer (status bar items on the left).

## Load it

Loading runs this code in your Orca app, so approve it yourself. From this folder:

```sh
orca plugin dev load .
```

It stops with `approval_required`, prints what it would be granted (trusted worker, notifications) and the same command with `--approve <fingerprint>`. Run that printed command to load it. To remove it: `orca plugin dev unload .`.

## Develop

```sh
orca plugin validate .
orca plugin test .      # status bar text, tone and tooltip, the press, the notification rule, the CLI allow-list
orca plugin check .     # validates; there is no panel to render
npx -p typescript@5 tsc -p .
```

To redraw the images in `docs/` after changing the status bar text: `node scripts/screenshots.ts` (Node 22.18 or newer, no install).

Tests replace `src/cli.ts` with made-up bots (`src/fixtures.ts`), so they never read real bot data.

## Files

- `src/cli.ts`: the only code that runs anything (the allow-list above).
- `src/status.ts`: grouping, the status bar text and tooltip, the press target and the notification rule. No I/O.
- `src/worker.ts`: the 30 s check, the status bar, notifications and the press command.
- `src/fixtures.ts`: made-up bots for the tests.
- `scripts/screenshots.ts`: draws the mocked images in `docs/` from `src/status.ts`. Orca never loads it.
