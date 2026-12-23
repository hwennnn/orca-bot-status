import { assert, test } from 'orca/testing'
import { BOTS, ITEMS, snapshotOf } from './fixtures'
import {
  firstNeedingBot,
  groupRows,
  MAX_TEXT_CHARS,
  MAX_TOOLTIP_CHARS,
  needsYouText,
  needsYouTransitions,
  questionLine,
  statusBarState,
  type BotRow,
  type Snapshot
} from './status'

test('groups bots in order: Needs you (newest ask first), Running, Idle (by name)', () => {
  const { rows } = groupRows(BOTS.map((bot) => ({ bot, items: ITEMS[bot.id] })))
  assert.deepEqual(
    rows.map((r) => [r.group, r.name]),
    [
      ['needs', 'Beacon'],
      ['needs', 'Atlas'],
      ['running', 'Comet'],
      ['idle', 'Delta'],
      ['idle', 'Ember'],
      ['idle', 'Fjord']
    ]
  )
})

test('Needs you shows the question, Running shows the item and worker count', () => {
  const { rows } = groupRows(BOTS.map((bot) => ({ bot, items: ITEMS[bot.id] })))
  const by = (name: string) => rows.find((r) => r.name === name)?.detail
  assert.equal(by('Atlas'), 'Open the release pull request now?')
  assert.equal(by('Beacon'), 'Pick a name for the new export')
  assert.equal(by('Comet'), 'Speed up the search index (+1 more) · 2 workers')
  assert.equal(by('Delta'), '1 waiting · 1 planned')
  assert.equal(by('Ember'), 'Paused')
  assert.equal(by('Fjord'), 'Nothing open')
})

test('a bot whose items could not be read is listed as unknown, never guessed', () => {
  const { rows, unknown } = groupRows([
    { bot: BOTS[0], items: null },
    { bot: BOTS[2], items: ITEMS['b-comet'] }
  ])
  assert.deepEqual(unknown, ['Atlas'])
  assert.deepEqual(rows.map((r) => r.name), ['Comet'])
})

test('question text is flattened and kept short', () => {
  assert.equal(questionLine('context\n\nShip it?\n - Yes'), 'Ship it?')
  assert.equal(questionLine('no question here\nsecond'), 'no question here')
  assert.equal(questionLine('a\u0007b?'), 'a b?')
  assert.ok(questionLine(`${'x'.repeat(500)}?`).length <= 240)
  assert.equal(questionLine(42), '')
})

const needing = (name: string, detail = 'Ship it?'): BotRow => ({ id: `id-${name}`, name, group: 'needs', detail, at: 0 })
const ok = (bots: BotRow[]): Snapshot => ({ state: 'ok', checkedAt: 1, bots, unknown: [], unknownIds: [] })

test('status bar text: 0, 1 and several bots need you', () => {
  const none = statusBarState(snapshotOf([BOTS[2], BOTS[3]]))
  assert.deepEqual([none.text, none.tone], ['1 running', 'neutral'])
  const one = statusBarState(snapshotOf([BOTS[1], BOTS[2]]))
  assert.deepEqual([one.text, one.tone], ['Needs you: Beacon', 'warning'])
  const several = statusBarState(snapshotOf(BOTS))
  assert.deepEqual([several.text, several.tone], ['Needs you: Beacon, Atlas', 'warning'])
})

test('status bar text: too many names to fit drops whole names and counts the rest', () => {
  const names = ['Alpha Station', 'Bravo Works', 'Charlie Desk', 'Delta Hub', 'Echo Lab', 'Foxtrot']
  const text = needsYouText(names)
  assert.equal(text, 'Needs you: Alpha Station, Bravo Works, Charlie Desk +3')
  assert.ok(text.length <= MAX_TEXT_CHARS)
  // Every name shown is whole.
  const shown = text.replace('Needs you: ', '').replace(/ \+\d+$/, '').split(', ')
  assert.deepEqual(shown, names.slice(0, shown.length))
  assert.equal(statusBarState(ok(names.map((n) => needing(n)))).text, text)
})

test('status bar text: a name too long for the item falls back to a count, never a cut name', () => {
  const long = 'N'.repeat(70)
  assert.equal(needsYouText([long]), '1 bot needs you')
  assert.equal(needsYouText([long, 'Beta']), '2 bots need you')
  assert.equal(needsYouText(['Beta', long]), 'Needs you: Beta +1')
})

test('status bar: quiet, empty and unavailable states use the neutral tone', () => {
  const idle = statusBarState(snapshotOf([BOTS[3], BOTS[5]]))
  assert.deepEqual([idle.text, idle.tone], ['Bots idle', 'neutral'])
  assert.deepEqual(
    [statusBarState(snapshotOf([])).text, statusBarState(snapshotOf([])).tone],
    ['No bots', 'neutral']
  )
  const down: Snapshot = { state: 'unavailable', checkedAt: 1, reason: 'The Orca CLI was not found', bots: [], unknown: [], unknownIds: [] }
  assert.deepEqual([statusBarState(down).text, statusBarState(down).tone], ['Bot status unavailable', 'neutral'])
})

test('tooltip: one line per bot that needs you with its ask', () => {
  const bar = statusBarState(snapshotOf(BOTS))
  assert.equal(bar.tooltip, 'Beacon: Pick a name for the new export\nAtlas: Open the release pull request now?')
})

test('tooltip: never over 256 characters; long asks are shortened and extra bots counted', () => {
  const rows = Array.from({ length: 12 }, (_, i) => needing(`Bot ${i}`, `${'word '.repeat(40)}?`))
  const tip = statusBarState(ok(rows)).tooltip
  assert.ok(tip.length <= MAX_TOOLTIP_CHARS, `tooltip is ${tip.length} characters`)
  const lines = tip.split('\n')
  assert.match(lines.at(-1) ?? '', /^\+\d+ more$/)
  assert.equal(lines.length - 1 + Number(lines.at(-1)?.match(/\d+/)?.[0]), 12)
  for (const line of lines.slice(0, -1)) assert.ok(line.length <= 90)
  const running = statusBarState(ok(Array.from({ length: 60 }, (_, i) => ({ ...needing(`Runner ${i}`), group: 'running' as const }))))
  assert.ok(running.tooltip.length <= MAX_TOOLTIP_CHARS)
})

test('the press target is the first bot the text names, and none when nobody needs you', () => {
  assert.equal(firstNeedingBot(snapshotOf(BOTS))?.name, 'Beacon')
  assert.equal(firstNeedingBot(snapshotOf([BOTS[2], BOTS[3]])), null)
  assert.equal(firstNeedingBot({ state: 'unavailable', checkedAt: 1, bots: [], unknown: [], unknownIds: [] }), null)
})

test('notification rule: first poll is a baseline; only new arrivals notify, once', () => {
  const first = needsYouTransitions(null, snapshotOf(BOTS))
  assert.deepEqual(first.notify, [])
  assert.deepEqual([...first.next].sort(), ['b-atlas', 'b-beacon'])

  const same = needsYouTransitions(first.next, snapshotOf(BOTS))
  assert.deepEqual(same.notify, [])

  const items = { ...ITEMS, 'b-comet': [{ title: 'Approve the plan', status: 'needs_you', lastActivityAt: 1 }] }
  const moved = needsYouTransitions(same.next, snapshotOf(BOTS, items))
  assert.deepEqual(moved.notify.map((r) => r.name), ['Comet'])
  assert.deepEqual(needsYouTransitions(moved.next, snapshotOf(BOTS, items)).notify, [])
})

test('notification rule: a bot that could not be read keeps its place, so it does not re-notify', () => {
  const base = needsYouTransitions(null, snapshotOf(BOTS)).next
  const partial: Snapshot = { ...snapshotOf(BOTS.slice(1)), unknown: ['Atlas'], unknownIds: ['b-atlas'] }
  const during = needsYouTransitions(base, partial)
  assert.ok(during.next.has('b-atlas'))
  assert.deepEqual(needsYouTransitions(during.next, snapshotOf(BOTS)).notify, [])
})
