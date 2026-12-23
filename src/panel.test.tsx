// The panel with the worker stood in by `requests`.
import { assert, mockHost, mount, test } from 'orca/testing'
import { BOTS, snapshotOf } from './fixtures'
import * as panel from './panel'

test('draws three labelled groups in order, and opens a bot on press', async () => {
  const opened: string[] = []
  const host = mockHost({
    requests: {
      'status.get': () => snapshotOf(BOTS),
      'status.refresh': () => snapshotOf(BOTS),
      'bot.open': ({ botId }) => (opened.push(botId), { opened: true })
    }
  })
  const view = await mount(panel, { host })
  const badges = view.findAll({ type: 'Badge' }).map((b) => b.text)
  assert.deepEqual(badges, ['Needs you', 'Running', 'Idle'])
  assert.ok(view.find({ type: 'ListItem', text: 'Atlas Open the release pull request now?' }))
  assert.ok(view.find({ type: 'ListItem', text: 'Comet Speed up the search index (+1 more) · 2 workers' }))
  await view.press({ type: 'ListItem', label: 'Atlas' })
  assert.deepEqual(opened, ['b-atlas'])
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})

test('only idle bots: one group, no Needs you or Running header', async () => {
  const host = mockHost({ requests: { 'status.get': () => snapshotOf([BOTS[3], BOTS[5]]) } })
  const view = await mount(panel, { host })
  assert.deepEqual(view.findAll({ type: 'Badge' }).map((b) => b.text), ['Idle'])
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('no bots: one quiet line, no error', async () => {
  const host = mockHost({ requests: { 'status.get': () => snapshotOf([]) } })
  const view = await mount(panel, { host })
  assert.ok(view.find({ text: 'No bots yet.' }))
  assert.ok(!/danger|error/i.test(view.summary().join('\n')))
  await view.unmount()
})

test('unavailable: says so and shows no rows', async () => {
  const host = mockHost({
    requests: {
      'status.get': () => ({ state: 'unavailable' as const, checkedAt: 1, reason: 'The Orca CLI was not found', bots: [], unknown: [], unknownIds: [] })
    }
  })
  const view = await mount(panel, { host })
  assert.ok(view.find({ type: 'EmptyState', text: /^Bot status unavailable/ }))
  assert.equal(view.findAll({ type: 'ListItem' }).length, 0)
  await view.unmount()
})

test('a closed chat leaves a short note instead of opening', async () => {
  const host = mockHost({
    requests: {
      'status.get': () => snapshotOf(BOTS),
      'bot.open': () => ({ opened: false, reason: 'Its chat is closed' })
    }
  })
  const view = await mount(panel, { host })
  await view.press({ type: 'ListItem', label: 'Delta' })
  assert.ok(view.find({ text: 'Delta: Its chat is closed' }))
  await view.unmount()
})

test('a worker post makes the panel read the snapshot again', async () => {
  let current = snapshotOf([])
  const host = mockHost({ requests: { 'status.get': () => current } })
  const view = await mount(panel, { host })
  current = snapshotOf(BOTS)
  await view.post('status.changed', { at: 2 })
  assert.equal(view.findAll({ type: 'Badge' }).length, 3)
  await view.unmount()
})
