// src/cli.ts with execFile replaced: checks the exact argument arrays it may run.
import { assert, test } from 'orca/testing'
import { cliCandidates, CliError, createCliSource, safeArg } from './cli'

const ok = (result: unknown) => JSON.stringify({ ok: true, result })

function recorder(answers: Record<string, string>) {
  const calls: { file: string; args: string[] }[] = []
  const exec = async (file: string, args: readonly string[]) => {
    calls.push({ file, args: [...args] })
    const key = args.filter((a) => a !== '--json').join(' ')
    const found = Object.entries(answers).find(([k]) => key.startsWith(k))
    if (!found) throw new Error(`unexpected command: ${key}`)
    return found[1]
  }
  return { calls, exec }
}

test('runs only the allow-listed commands, as argument arrays', async () => {
  const { calls, exec } = recorder({
    'bot list': ok({ bots: [{ id: 'b1', name: 'Some Bot', paused: false }, { id: 2 }] }),
    'bot item list': ok({ items: [{ title: 'x', status: 'needs_you' }] }),
    'bot chats open': ok({}),
    'bot chats': ok({ chats: [{ id: 'chat-1', home: true, closed: false }] })
  })
  const source = createCliSource({ exec, candidates: ['/x/orca'] })
  const bots = await source.listBots()
  assert.deepEqual(bots, [{ id: 'b1', name: 'Some Bot', paused: false }])
  assert.equal((await source.listItems(bots[0])).length, 1)
  assert.deepEqual(await source.openHomeChat(bots[0]), { opened: true })
  assert.deepEqual(
    calls.map((c) => c.args),
    [
      ['bot', 'list', '--json'],
      ['bot', 'item', 'list', '--bot', 'Some Bot', '--limit', '100', '--json'],
      ['bot', 'chats', '--bot', 'Some Bot', '--json'],
      ['bot', 'chats', 'open', 'chat-1', '--bot', 'Some Bot', '--focus', '--json']
    ]
  )
})

test('a closed home chat is never reopened', async () => {
  const { calls, exec } = recorder({ 'bot chats': ok({ chats: [{ id: 'c', home: true, closed: true }] }) })
  const source = createCliSource({ exec, candidates: ['orca'] })
  assert.equal((await source.openHomeChat({ id: 'b', name: 'B' })).opened, false)
  assert.equal(calls.length, 1)
})

test('names that look like flags or carry control characters are refused', () => {
  assert.throws(() => safeArg('--all'), /will not pass on/)
  assert.throws(() => safeArg('a\nb'), /will not pass on/)
  assert.throws(() => safeArg(''), /will not pass on/)
  assert.equal(safeArg('UX Bot'), 'UX Bot')
})

test('falls through to the next CLI when one is missing, and reports a missing CLI', async () => {
  const tried: string[] = []
  const exec = async (file: string) => {
    tried.push(file)
    if (file !== 'orca') throw new CliError('cli_missing', 'missing')
    return ok({ bots: [] })
  }
  assert.deepEqual(await createCliSource({ exec, candidates: ['/a/orca', 'orca'] }).listBots(), [])
  assert.deepEqual(tried, ['/a/orca', 'orca'])

  const none = createCliSource({ exec: async () => { throw new CliError('cli_missing', 'missing') }, candidates: ['orca'] })
  await assert.rejects(none.listBots(), (e: unknown) => e instanceof CliError && e.code === 'cli_missing')
})

test('an error envelope or non-JSON output is a failure, not an empty list', async () => {
  const bad = createCliSource({ exec: async () => JSON.stringify({ ok: false, error: { code: 'not_found' } }), candidates: ['orca'] })
  await assert.rejects(bad.listBots(), /not_found/)
  const junk = createCliSource({ exec: async () => 'hello', candidates: ['orca'] })
  await assert.rejects(junk.listBots(), /not JSON/)
})

test('CLI candidates: env first, then the app bundle CLI, then orca', () => {
  assert.deepEqual(cliCandidates({ ORCA_CLI_COMMAND: '/opt/orca' }, '/X.app/Contents/MacOS/X'), [
    '/opt/orca',
    '/X.app/Contents/Resources/bin/orca',
    'orca'
  ])
  assert.deepEqual(cliCandidates({}, '/usr/bin/node'), ['orca'])
})
