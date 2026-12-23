// The worker polls bot status every 30 s (one poll at a time, backing off when the CLI fails),
// keeps the status bar item current and sends a desktop notification when a bot newly needs you.
// It only reads, apart from opening a bot's chat when the person presses the status bar item.
import type { OrcaWorkerApi } from 'orca/worker'
import { createCliSource, CliError, type BotSource } from './cli'
import {
  firstNeedingBot,
  groupRows,
  needsYouTransitions,
  statusBarState,
  type BotReading,
  type Snapshot
} from './status'

export const POLL_MS = 30_000
const MAX_BACKOFF_MS = 5 * 60_000
export const STATUS_ITEM = 'bots'
/** Runs when the status bar item is pressed; also in the command palette. */
export const OPEN_COMMAND = 'open-needs-you'

export type WorkerOptions = {
  source: BotSource
  /** Poll interval; 0 turns the timer off (tests call `poll` themselves). */
  intervalMs?: number
  now?: () => number
}

const loading: Snapshot = { state: 'loading', checkedAt: null, bots: [], unknown: [], unknownIds: [] }

export type RunningWorker = {
  /** Polls now, or joins the poll already running; resolves with the new snapshot. */
  poll(): Promise<Snapshot>
  stop(): void
}

export function startWorker(orca: OrcaWorkerApi, options: WorkerOptions): RunningWorker {
  const { source } = options
  const interval = options.intervalMs ?? POLL_MS
  const now = options.now ?? Date.now
  let snapshot: Snapshot = loading
  let needsBaseline: Set<string> | null = null
  let botsById = new Map<string, BotReading['bot']>()
  let failures = 0
  let inFlight: Promise<Snapshot> | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  let stopped = false

  const log = (line: string) => {
    try {
      orca.log?.(line)
    } catch {
      // logging is best effort
    }
  }

  async function publish(next: Snapshot): Promise<void> {
    snapshot = next
    const bar = statusBarState(next)
    await orca.host
      .call('statusBar.update', { id: STATUS_ITEM, text: bar.text, tone: bar.tone, tooltip: bar.tooltip, visible: true })
      .catch((error: unknown) => log(`status bar update failed: ${String(error)}`))
  }

  async function readAll(): Promise<Snapshot> {
    const bots = await source.listBots()
    const readings: BotReading[] = []
    // One call at a time keeps the load on Orca small and predictable.
    for (const bot of bots) {
      try {
        readings.push({ bot, items: await source.listItems(bot) })
      } catch (error) {
        if (error instanceof CliError && error.code === 'cli_missing') throw error
        readings.push({ bot, items: null })
      }
    }
    botsById = new Map(bots.map((bot) => [bot.id, bot]))
    const { rows, unknown } = groupRows(readings)
    const unknownIds = readings.filter((r) => r.items === null).map((r) => r.bot.id)
    return { state: 'ok', checkedAt: now(), bots: rows, unknown, unknownIds }
  }

  async function pollOnce(): Promise<Snapshot> {
    let next: Snapshot
    try {
      next = await readAll()
      failures = 0
    } catch (error) {
      failures += 1
      const reason = error instanceof CliError ? error.message : 'Bot status could not be read'
      log(`poll failed: ${reason}`)
      // Never keep old rows on screen as if they were current.
      await publish({ state: 'unavailable', checkedAt: now(), reason, bots: [], unknown: [], unknownIds: [] })
      return snapshot
    }
    const { notify, next: needs } = needsYouTransitions(needsBaseline, next)
    needsBaseline = needs
    await publish(next)
    for (const row of notify) {
      await orca.host
        .call('notifications.show', { title: `${row.name} needs you`, body: row.detail })
        .catch((error: unknown) => log(`notification failed: ${String(error)}`))
    }
    return snapshot
  }

  function poll(): Promise<Snapshot> {
    if (!inFlight) {
      inFlight = pollOnce().finally(() => {
        inFlight = null
        schedule()
      })
    }
    return inFlight
  }

  function schedule(): void {
    if (stopped || interval <= 0) return
    if (timer) clearTimeout(timer)
    const delay = failures === 0 ? interval : Math.min(interval * 2 ** failures, MAX_BACKOFF_MS)
    timer = setTimeout(() => void poll(), delay)
    ;(timer as { unref?: () => void }).unref?.()
  }

  // Opens the home chat of the first bot the status bar names. Does nothing when no bot needs
  // you, when its chat is closed, or when the CLI fails; returns nothing so Orca shows nothing.
  orca.commands.register(OPEN_COMMAND, async () => {
    const row = firstNeedingBot(snapshot)
    const bot = row ? botsById.get(row.id) : undefined
    if (!bot) return undefined
    try {
      const result = await source.openHomeChat(bot)
      if (!result.opened) log(`did not open ${bot.name}: ${result.reason ?? 'unknown reason'}`)
    } catch (error) {
      log(`could not open ${bot.name}: ${error instanceof CliError ? error.message : String(error)}`)
    }
    return undefined
  })

  if (interval > 0) void poll()

  return {
    poll,
    stop() {
      stopped = true
      if (timer) clearTimeout(timer)
      timer = null
    }
  }
}

let running: RunningWorker | null = null

export default function activate(orca: OrcaWorkerApi): void {
  running = startWorker(orca, { source: createCliSource() })
}

export function deactivate(): void {
  running?.stop()
  running = null
}
