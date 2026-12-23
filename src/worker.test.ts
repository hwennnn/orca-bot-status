// The worker over a mock host, with src/cli.ts replaced by an in-memory source.
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { fakeSource, ITEMS } from './fixtures'
import { startWorker } from './worker'

async function mountWith(source: ReturnType<typeof fakeSource>) {
  const host = mockHost({ capabilities: ['notifications:show'] })
  let stop = () => {}
  const worker = await mountWorker(
    {
      default: (orca: Parameters<typeof startWorker>[0]) => {
        stop = startWorker(orca, { source, intervalMs: 0, now: () => 1000 }).stop
      },
      deactivate: () => stop()
    },
    { host }
  )
  return { worker, host }
}

const notes = (host: ReturnType<typeof mockHost>) =>
  (host.callsOf('notifications.show') as { title: string }[]).map((c) => c.title)
const lastBar = (host: ReturnType<typeof mockHost>) =>
  host.callsOf('statusBar.update').at(-1) as { text: string; tone: string }

test('first poll: rows and status bar, but no notification for bots already waiting', async () => {
  const source = fakeSource()
  const { worker, host } = await mountWith(source)
  assert.equal((await worker.request('status.get')).state, 'loading')

  const snap = await worker.request('status.refresh')
  assert.equal(snap.state, 'ok')
  assert.deepEqual(snap.bots.map((b) => b.group), ['needs', 'needs', 'running', 'idle', 'idle', 'idle'])
  assert.equal(lastBar(host).text, '2 need you · 1 running')
  assert.equal(lastBar(host).tone, 'warning')
  assert.deepEqual(notes(host), [])
  assert.ok(worker.posts.some((p) => p.event === 'status.changed'))
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('a bot newly needing you notifies once, and not again while it stays', async () => {
  const source = fakeSource()
  const { worker, host } = await mountWith(source)
  await worker.request('status.refresh')
  source.items['b-comet'] = [{ title: 'Approve the plan', status: 'needs_you', lastActivityAt: 5, question: { text: 'Go ahead?' } }]
  await worker.request('status.refresh')
  await worker.request('status.refresh')
  assert.deepEqual(notes(host), ['Comet needs you'])
  assert.equal((host.callsOf('notifications.show')[0] as { body: string }).body, 'Go ahead?')

  // Leaves Needs you, then comes back: that is a new move, so one more notification.
  source.items['b-comet'] = ITEMS['b-comet']
  await worker.request('status.refresh')
  source.items['b-comet'] = [{ title: 'Approve the plan', status: 'needs_you', lastActivityAt: 6 }]
  await worker.request('status.refresh')
  assert.deepEqual(notes(host), ['Comet needs you', 'Comet needs you'])
  await worker.deactivate()
})

test('a restart is a first poll again: no notification for bots that already needed you', async () => {
  const source = fakeSource()
  const first = await mountWith(source)
  await first.worker.request('status.refresh')
  await first.worker.deactivate()

  const again = await mountWith(source)
  await again.worker.request('status.refresh')
  await again.worker.request('status.refresh')
  assert.deepEqual(notes(again.host), [])
  await again.worker.deactivate()
})

test('CLI failure: unavailable, no rows, no notification; the next good poll is still a baseline', async () => {
  const source = fakeSource()
  source.fail = true
  const { worker, host } = await mountWith(source)
  const down = await worker.request('status.refresh')
  assert.equal(down.state, 'unavailable')
  assert.deepEqual(down.bots, [])
  assert.equal(lastBar(host).text, 'Bot status unavailable')
  assert.equal(lastBar(host).tone, 'neutral')

  source.fail = false
  const up = await worker.request('status.refresh')
  assert.equal(up.state, 'ok')
  assert.deepEqual(notes(host), [])
  await worker.deactivate()
})

test('a failed poll after a good one drops the old rows instead of showing them as current', async () => {
  const source = fakeSource()
  const { worker } = await mountWith(source)
  await worker.request('status.refresh')
  source.fail = true
  const down = await worker.request('status.refresh')
  assert.equal(down.state, 'unavailable')
  assert.deepEqual(down.bots, [])
  await worker.deactivate()
})

test('one unreadable bot is marked unknown; the others still show', async () => {
  const source = fakeSource()
  source.failBot = 'b-atlas'
  const { worker } = await mountWith(source)
  const snap = await worker.request('status.refresh')
  assert.equal(snap.state, 'ok')
  assert.deepEqual(snap.unknown, ['Atlas'])
  assert.ok(!snap.bots.some((b) => b.name === 'Atlas'))
  await worker.deactivate()
})

test('opening a bot: by id from the last poll; a closed chat or unknown id opens nothing', async () => {
  const source = fakeSource()
  source.closedChats.add('b-delta')
  const { worker } = await mountWith(source)
  await worker.request('status.refresh')
  assert.deepEqual(await worker.request('bot.open', { botId: 'b-atlas' }), { opened: true })
  assert.equal((await worker.request('bot.open', { botId: 'b-delta' })).opened, false)
  assert.equal((await worker.request('bot.open', { botId: 'nope' })).opened, false)
  assert.deepEqual(source.opened, ['b-atlas'])
  await worker.deactivate()
})

test('polls never overlap: a refresh during a poll joins it', async () => {
  const source = fakeSource()
  let calls = 0
  const list = source.listBots.bind(source)
  source.listBots = async () => {
    calls += 1
    return list()
  }
  const { worker } = await mountWith(source)
  await Promise.all([worker.request('status.refresh'), worker.request('status.refresh')])
  assert.equal(calls, 1)
  await worker.deactivate()
})
