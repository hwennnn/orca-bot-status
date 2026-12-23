import { assert, test } from 'orca/testing'
import { BOTS, ITEMS, snapshotOf } from './fixtures'
import type { Snapshot } from './protocol'
import { groupRows, needsYouTransitions, questionLine, statusBarState } from './status'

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

test('status bar: counts with an attention tone when a bot needs you', () => {
  const bar = statusBarState(snapshotOf(BOTS))
  assert.equal(bar.text, '2 need you · 1 running')
  assert.equal(bar.tone, 'warning')
  assert.match(bar.tooltip, /Needs you: Beacon, Atlas/)
})

test('status bar: singular, quiet and empty states', () => {
  assert.equal(statusBarState(snapshotOf([BOTS[1]])).text, '1 needs you')
  const running = statusBarState(snapshotOf([BOTS[2], BOTS[3]]))
  assert.deepEqual([running.text, running.tone], ['1 running', 'neutral'])
  const idle = statusBarState(snapshotOf([BOTS[3], BOTS[5]]))
  assert.deepEqual([idle.text, idle.tone], ['Bots idle', 'neutral'])
  assert.equal(statusBarState(snapshotOf([])).text, 'No bots')
  const down: Snapshot = { state: 'unavailable', checkedAt: 1, reason: 'The Orca CLI was not found', bots: [], unknown: [], unknownIds: [] }
  assert.deepEqual([statusBarState(down).text, statusBarState(down).tone], ['Bot status unavailable', 'neutral'])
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
