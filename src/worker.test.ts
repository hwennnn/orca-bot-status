// The worker over a mock host, with src/cli.ts replaced by an in-memory source.
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { fakeSource, ITEMS } from './fixtures'
import { OPEN_COMMAND, startWorker, type RunningWorker } from './worker'

async function mountWith(source: ReturnType<typeof fakeSource>) {
  const host = mockHost({ capabilities: ['notifications:show'] })
  let running: RunningWorker | null = null
  const worker = await mountWorker(
    {
      default: (orca: Parameters<typeof startWorker>[0]) => {
        running = startWorker(orca, { source, intervalMs: 0, now: () => 1000 })
      },
      deactivate: () => running?.stop()
    },
    { host, commands: [OPEN_COMMAND] }
  )
  const poll = () => (running as RunningWorker | null)!.poll()
  return { worker, host, poll }
}

const notes = (host: ReturnType<typeof mockHost>) =>
  (host.callsOf('notifications.show') as { title: string }[]).map((c) => c.title)
const lastBar = (host: ReturnType<typeof mockHost>) =>
  host.callsOf('statusBar.update').at(-1) as { text: string; tone: string; tooltip: string }

test('first poll: names the bots in the status bar, but no notification for bots already waiting', async () => {
  const source = fakeSource()
  const { worker, host, poll } = await mountWith(source)
  const snap = await poll()
  assert.equal(snap.state, 'ok')
  assert.equal(lastBar(host).text, 'Needs you: Beacon, Atlas')
  assert.equal(lastBar(host).tone, 'warning')
  assert.deepEqual(notes(host), [])
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('a bot newly needing you notifies once, and not again while it stays', async () => {
  const source = fakeSource()
  const { worker, host, poll } = await mountWith(source)
  await poll()
  source.items['b-comet'] = [{ title: 'Approve the plan', status: 'needs_you', lastActivityAt: 5, question: { text: 'Go ahead?' } }]
  await poll()
  await poll()
  assert.deepEqual(notes(host), ['Comet needs you'])
  assert.equal((host.callsOf('notifications.show')[0] as { body: string }).body, 'Go ahead?')

  // Leaves Needs you, then comes back: that is a new move, so one more notification.
  source.items['b-comet'] = ITEMS['b-comet']
  await poll()
  source.items['b-comet'] = [{ title: 'Approve the plan', status: 'needs_you', lastActivityAt: 6 }]
  await poll()
  assert.deepEqual(notes(host), ['Comet needs you', 'Comet needs you'])
  await worker.deactivate()
})

test('a restart is a first poll again: no notification for bots that already needed you', async () => {
  const source = fakeSource()
  const first = await mountWith(source)
  await first.poll()
  await first.worker.deactivate()

  const again = await mountWith(source)
  await again.poll()
  await again.poll()
  assert.deepEqual(notes(again.host), [])
  await again.worker.deactivate()
})

test('CLI failure: unavailable in a neutral tone, no notification; the next good poll is still a baseline', async () => {
  const source = fakeSource()
  source.fail = true
  const { worker, host, poll } = await mountWith(source)
  const down = await poll()
  assert.equal(down.state, 'unavailable')
  assert.deepEqual(down.bots, [])
  assert.equal(lastBar(host).text, 'Bot status unavailable')
  assert.equal(lastBar(host).tone, 'neutral')

  source.fail = false
  assert.equal((await poll()).state, 'ok')
  assert.deepEqual(notes(host), [])
  await worker.deactivate()
})

test('a failed poll after a good one drops the old status instead of showing it as current', async () => {
  const source = fakeSource()
  const { worker, host, poll } = await mountWith(source)
  await poll()
  source.fail = true
  const down = await poll()
  assert.equal(down.state, 'unavailable')
  assert.deepEqual(down.bots, [])
  assert.equal(lastBar(host).text, 'Bot status unavailable')
  await worker.deactivate()
})

test('one unreadable bot is listed as unavailable in the tooltip; the others still show', async () => {
  const source = fakeSource()
  source.failBot = 'b-atlas'
  const { worker, host, poll } = await mountWith(source)
  const snap = await poll()
  assert.deepEqual(snap.unknown, ['Atlas'])
  assert.equal(lastBar(host).text, 'Needs you: Beacon')
  assert.match(lastBar(host).tooltip, /Status unavailable: Atlas/)
  await worker.deactivate()
})

test('press: opens the home chat of the first bot that needs you', async () => {
  const source = fakeSource()
  const { worker, poll } = await mountWith(source)
  await poll()
  assert.equal(await worker.command(OPEN_COMMAND), undefined)
  assert.deepEqual(source.opened, ['b-beacon'])
  await worker.deactivate()
})

test('press: does nothing when no bot needs you, before the first poll, or after a failed poll', async () => {
  const source = fakeSource()
  source.items['b-atlas'] = []
  source.items['b-beacon'] = []
  const { worker, poll } = await mountWith(source)
  await worker.command(OPEN_COMMAND)
  await poll()
  await worker.command(OPEN_COMMAND)
  source.items['b-beacon'] = ITEMS['b-beacon']
  source.fail = true
  await poll()
  await worker.command(OPEN_COMMAND)
  assert.deepEqual(source.opened, [])
  await worker.deactivate()
})

test('press: a closed home chat is not opened, and nothing else is tried', async () => {
  const source = fakeSource()
  source.closedChats.add('b-beacon')
  const { worker, poll } = await mountWith(source)
  await poll()
  await worker.command(OPEN_COMMAND)
  assert.deepEqual(source.opened, [])
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('polls never overlap: a poll during a poll joins it', async () => {
  const source = fakeSource()
  let calls = 0
  const list = source.listBots.bind(source)
  source.listBots = async () => {
    calls += 1
    return list()
  }
  const { worker, poll } = await mountWith(source)
  await Promise.all([poll(), poll()])
  assert.equal(calls, 1)
  await worker.deactivate()
})
