// Pure logic: turns what the CLI reports into groups, the status bar item and the notification
// rule. No I/O here, so every rule is unit-tested without Orca or the CLI.

export type BotGroup = 'needs' | 'running' | 'idle'

/** One bot's state. `detail` is plain text taken from the bot's items; never markup. */
export type BotRow = {
  id: string
  name: string
  group: BotGroup
  detail: string
  /** Newest activity of the item the row shows (sorts Needs you); 0 when not used. */
  at: number
}

/**
 * The result of one poll. `ok` only after a poll that succeeded; a failed poll is `unavailable`
 * with no rows, so old status is never shown as current.
 */
export type Snapshot = {
  state: 'loading' | 'ok' | 'unavailable'
  /** When the last poll finished, good or bad; null before the first. */
  checkedAt: number | null
  reason?: string
  bots: BotRow[]
  /** Names and ids of bots whose items could not be read on an otherwise good poll. */
  unknown: string[]
  unknownIds: string[]
}

/** One bot as `orca bot list --json` reports it (only the fields this plugin reads). */
export type RawBot = { id: string; name: string; paused?: boolean }

/** One open item as `orca bot item list --json` reports it (only the fields this plugin reads). */
export type RawItem = {
  title?: unknown
  status?: unknown
  question?: { text?: unknown } | null
  links?: readonly { kind?: unknown; settledAt?: unknown }[] | null
  lastActivityAt?: unknown
}

/** A bot plus its open items, or the error its item list gave. */
export type BotReading = { bot: RawBot; items: readonly RawItem[] | null }

const MAX_TEXT = 240

/** Item text is other people's words: keep it short, one line, no control characters. */
export function plainText(value: unknown): string {
  if (typeof value !== 'string') return ''
  const flat = value.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()
  return flat.length > MAX_TEXT ? `${flat.slice(0, MAX_TEXT - 1)}…` : flat
}

/** The question line of a Needs you item: the last line ending in "?", else its first line. */
export function questionLine(text: unknown): string {
  if (typeof text !== 'string') return ''
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('-'))
  const asked = [...lines].reverse().find((line) => line.endsWith('?'))
  return plainText(asked ?? lines[0] ?? '')
}

const time = (item: RawItem) => (typeof item.lastActivityAt === 'number' ? item.lastActivityAt : 0)

const runningWorkers = (items: readonly RawItem[]) =>
  items.reduce(
    (sum, item) =>
      sum + (item.links ?? []).filter((l) => l.kind === 'dispatch' && l.settledAt == null).length,
    0
  )

const more = (count: number) => (count > 1 ? ` (+${count - 1} more)` : '')
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** Puts one bot in a group and writes the line its row shows. */
export function classify(reading: BotReading): BotRow | null {
  const { bot, items } = reading
  if (items === null) return null
  const open = [...items].sort((a, b) => time(b) - time(a))
  const needs = open.filter((item) => item.status === 'needs_you')
  const running = open.filter((item) => item.status === 'in_progress')
  const base = { id: bot.id, name: bot.name }

  if (needs.length > 0) {
    const first = needs[0]
    const asked = questionLine(first.question?.text) || plainText(first.title) || 'Needs a look'
    return { ...base, group: 'needs', detail: `${asked}${more(needs.length)}`, at: time(first) }
  }
  if (running.length > 0) {
    const workers = runningWorkers(running)
    const title = plainText(running[0].title) || 'Working'
    const count = workers > 0 ? ` · ${plural(workers, 'worker', 'workers')}` : ''
    return { ...base, group: 'running', detail: `${title}${more(running.length)}${count}`, at: time(running[0]) }
  }
  const waiting = open.filter((item) => item.status === 'waiting').length
  const planned = open.filter((item) => item.status === 'planned').length
  const parts = [
    bot.paused ? 'Paused' : '',
    waiting ? `${waiting} waiting` : '',
    planned ? `${planned} planned` : ''
  ].filter(Boolean)
  return { ...base, group: 'idle', detail: parts.join(' · ') || 'Nothing open', at: 0 }
}

export const GROUP_ORDER: readonly BotGroup[] = ['needs', 'running', 'idle']

/** Rows in group order: Needs you (newest ask first), Running, Idle (both by name). */
export function groupRows(readings: readonly BotReading[]): { rows: BotRow[]; unknown: string[] } {
  const rows: BotRow[] = []
  const unknown: string[] = []
  for (const reading of readings) {
    const row = classify(reading)
    if (row) rows.push(row)
    else unknown.push(reading.bot.name)
  }
  const byName = (a: BotRow, b: BotRow) => a.name.localeCompare(b.name)
  rows.sort((a, b) => {
    const g = GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group)
    if (g !== 0) return g
    return a.group === 'needs' ? b.at - a.at || byName(a, b) : byName(a, b)
  })
  return { rows, unknown: unknown.sort((a, b) => a.localeCompare(b)) }
}

export type StatusBarState = {
  text: string
  tone: 'neutral' | 'warning'
  tooltip: string
}

/** Orca's limits for a status bar item. */
export const MAX_TEXT_CHARS = 64
export const MAX_TOOLTIP_CHARS = 256
const MAX_TOOLTIP_LINE = 90

const inGroup = (rows: readonly BotRow[], group: BotGroup) => rows.filter((row) => row.group === group)

/**
 * "Needs you: Alpha, Beta", or "Needs you: Alpha, Beta +2" when every name does not fit in
 * `max` characters. Names are never cut: whole names are dropped from the end instead. If not
 * even one name fits, it falls back to a count.
 */
export function needsYouText(names: readonly string[], max = MAX_TEXT_CHARS): string {
  for (let shown = names.length; shown >= 1; shown -= 1) {
    const rest = names.length - shown
    const text = `Needs you: ${names.slice(0, shown).join(', ')}${rest ? ` +${rest}` : ''}`
    if (text.length <= max) return text
  }
  return `${names.length} ${names.length === 1 ? 'bot needs' : 'bots need'} you`
}

const oneLine = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text)

/** Whole lines while they fit in `max`; the rest become a "+N more" line. */
function fitLines(lines: readonly string[], max = MAX_TOOLTIP_CHARS): string {
  const kept: string[] = []
  for (let i = 0; i < lines.length; i += 1) {
    const rest = lines.length - i - 1
    const tail = rest ? `\n+${rest} more` : ''
    const candidate = [...kept, lines[i]].join('\n')
    if ((candidate + tail).length > max) {
      const more = `+${lines.length - i} more`
      return kept.length ? `${kept.join('\n')}\n${more}` : oneLine(more, max)
    }
    kept.push(lines[i])
  }
  return kept.join('\n')
}

/**
 * The status bar item. When bots need you it names them in the attention tone and the tooltip
 * gives each one's ask; otherwise it is a quiet count.
 */
export function statusBarState(snapshot: Snapshot): StatusBarState {
  if (snapshot.state === 'loading') {
    return { text: 'Bots…', tone: 'neutral', tooltip: 'Reading bot status' }
  }
  if (snapshot.state === 'unavailable') {
    return {
      text: 'Bot status unavailable',
      tone: 'neutral',
      tooltip: oneLine(`Bot status unavailable: ${snapshot.reason ?? 'the Orca CLI did not answer'}`, MAX_TOOLTIP_CHARS)
    }
  }
  const needs = inGroup(snapshot.bots, 'needs')
  const running = inGroup(snapshot.bots, 'running').map((row) => row.name)
  const unknown = snapshot.unknown.length ? [`Status unavailable: ${snapshot.unknown.join(', ')}`] : []
  if (needs.length) {
    return {
      text: needsYouText(needs.map((row) => row.name)),
      tone: 'warning',
      tooltip: fitLines([...needs.map((row) => oneLine(`${row.name}: ${row.detail}`, MAX_TOOLTIP_LINE)), ...unknown])
    }
  }
  const text = running.length
    ? `${running.length} running`
    : snapshot.bots.length
      ? 'Bots idle'
      : snapshot.unknown.length
        ? 'Bot status unavailable'
        : 'No bots'
  const tips = [running.length ? `Running: ${running.join(', ')}` : 'No bot needs you', ...unknown]
  return { text, tone: 'neutral', tooltip: fitLines(tips.map((line) => oneLine(line, MAX_TOOLTIP_CHARS))) }
}

/** The bot a press on the status bar item opens: the first one the text names, or null. */
export function firstNeedingBot(snapshot: Snapshot): BotRow | null {
  if (snapshot.state !== 'ok') return null
  return snapshot.bots.find((row) => row.group === 'needs') ?? null
}

/**
 * The notification rule. `previous` is the set of bot ids that needed you after the last good
 * poll, or null before the first one. Returns who to notify now and the set to keep.
 * - First good poll (previous null): notify nobody; it is the baseline.
 * - A bot whose status could not be read keeps its previous membership.
 * - Notify only bots that are in Needs you now and were not before.
 */
export function needsYouTransitions(
  previous: ReadonlySet<string> | null,
  snapshot: Snapshot
): { notify: BotRow[]; next: Set<string> } {
  const now = snapshot.bots.filter((row) => row.group === 'needs')
  const next = new Set(now.map((row) => row.id))
  if (previous) {
    for (const id of snapshot.unknownIds) if (previous.has(id)) next.add(id)
  }
  if (previous === null) return { notify: [], next }
  return { notify: now.filter((row) => !previous.has(row.id)), next }
}
