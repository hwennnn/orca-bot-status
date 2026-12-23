// Made-up bots for tests, checks and shots. Orca never loads this file.
import { CliError, type BotSource } from './cli'
import type { Snapshot } from './protocol'
import { groupRows, type RawBot, type RawItem } from './status'

const T = 1_798_000_000_000

export const BOTS: RawBot[] = [
  { id: 'b-atlas', name: 'Atlas' },
  { id: 'b-beacon', name: 'Beacon' },
  { id: 'b-comet', name: 'Comet' },
  { id: 'b-delta', name: 'Delta' },
  { id: 'b-ember', name: 'Ember', paused: true },
  { id: 'b-fjord', name: 'Fjord' }
]

const dispatch = (settled: boolean) => ({ kind: 'dispatch', settledAt: settled ? T : null })

export const ITEMS: Record<string, RawItem[]> = {
  'b-atlas': [
    {
      title: 'Ship the billing page fix',
      status: 'needs_you',
      lastActivityAt: T + 50,
      question: { text: 'The fix is ready and reviewed.\n\nOpen the release pull request now?\n   - Yes, open it' }
    },
    { title: 'Tidy the docs', status: 'in_progress', lastActivityAt: T + 10, links: [dispatch(false)] }
  ],
  'b-beacon': [
    { title: 'Pick a name for the new export', status: 'needs_you', lastActivityAt: T + 90, question: null }
  ],
  'b-comet': [
    {
      title: 'Speed up the search index',
      status: 'in_progress',
      lastActivityAt: T + 30,
      links: [dispatch(false), dispatch(false), dispatch(true)]
    },
    { title: 'Retry flaky tests', status: 'in_progress', lastActivityAt: T + 5, links: [] }
  ],
  'b-delta': [
    { title: 'Wait for the deploy', status: 'waiting', lastActivityAt: T },
    { title: 'Plan next week', status: 'planned', lastActivityAt: T }
  ],
  'b-ember': [],
  'b-fjord': []
}

/** A stand-in for src/cli.ts: same interface, data held in memory and changeable by tests. */
export function fakeSource(
  bots: RawBot[] = BOTS,
  items: Record<string, RawItem[]> = ITEMS
): BotSource & {
  bots: RawBot[]
  items: Record<string, RawItem[]>
  fail: boolean
  failBot: string | null
  opened: string[]
  closedChats: Set<string>
} {
  const source = {
    bots: [...bots],
    items: structuredClone(items),
    fail: false,
    failBot: null as string | null,
    opened: [] as string[],
    closedChats: new Set<string>(),
    async listBots() {
      if (source.fail) throw new CliError('cli_missing', 'The Orca CLI was not found')
      return source.bots
    },
    async listItems(bot: RawBot) {
      if (source.failBot === bot.id) throw new CliError('cli_failed', 'The Orca CLI failed')
      return source.items[bot.id] ?? []
    },
    async openHomeChat(bot: RawBot) {
      if (source.closedChats.has(bot.id)) return { opened: false, reason: 'Its chat is closed' }
      source.opened.push(bot.id)
      return { opened: true }
    }
  }
  return source
}

/** A finished snapshot built from the fixtures, as the worker would post it. */
export function snapshotOf(bots: RawBot[], items: Record<string, RawItem[]> = ITEMS): Snapshot {
  const { rows, unknown } = groupRows(bots.map((bot) => ({ bot, items: items[bot.id] ?? [] })))
  return { state: 'ok', checkedAt: T + 100, bots: rows, unknown, unknownIds: [] }
}
