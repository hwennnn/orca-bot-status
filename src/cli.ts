// The ONLY place this plugin runs anything. Orca's plugin host API has no method that reads bots
// or their items, so the worker asks the public `orca` CLI for its --json output.
//
// Allow-list: exactly these four commands, built here and nowhere else.
//   orca bot list --json
//   orca bot item list --bot <name> --limit 100 --json
//   orca bot chats --bot <name> --json
//   orca bot chats open <chat-id> --bot <name> --focus --json
// Each runs with execFile and an argument array (never a shell), one timeout per call. Bot names
// and chat ids come only from the CLI's own JSON. Item text is never passed to a command.
import { execFile } from 'node:child_process'
import { dirname, join } from 'node:path'
import type { RawBot, RawItem } from './status'

export interface BotSource {
  listBots(): Promise<RawBot[]>
  listItems(bot: RawBot): Promise<RawItem[]>
  /** Opens the bot's home chat only when it is not closed; never reopens a closed chat. */
  openHomeChat(bot: RawBot): Promise<{ opened: boolean; reason?: string }>
}

export type CliErrorCode = 'cli_missing' | 'cli_timeout' | 'cli_failed' | 'bad_output'

export class CliError extends Error {
  readonly code: CliErrorCode
  constructor(code: CliErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

const CALL_TIMEOUT_MS = 15_000
const MAX_OUTPUT = 8 * 1024 * 1024

/** Where to find the CLI: ORCA_CLI_COMMAND, the CLI inside the running Orca app, then `orca`. */
export function cliCandidates(env: Record<string, string | undefined>, execPath: string): string[] {
  const list: string[] = []
  const fromEnv = env.ORCA_CLI_COMMAND?.trim()
  if (fromEnv) list.push(fromEnv)
  // macOS app bundle: <App>.app/Contents/MacOS/<exe> ships the CLI at Contents/Resources/bin/orca.
  const macos = dirname(execPath)
  if (macos.endsWith('/Contents/MacOS')) list.push(join(dirname(macos), 'Resources', 'bin', 'orca'))
  list.push('orca')
  return [...new Set(list)]
}

/** A value from the CLI's JSON that may become one argument: a plain name or id, never a flag. */
export function safeArg(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > 200 ||
    value.startsWith('-') ||
    /[\u0000-\u001f\u007f]/.test(value)
  ) {
    throw new CliError('bad_output', 'The Orca CLI returned a name this plugin will not pass on')
  }
  return value
}

type Exec = (file: string, args: readonly string[]) => Promise<string>

const nodeExec: Exec = (file, args) =>
  new Promise((resolve, reject) => {
    execFile(
      file,
      [...args],
      { timeout: CALL_TIMEOUT_MS, maxBuffer: MAX_OUTPUT, windowsHide: true, shell: false },
      (error, stdout) => {
        if (!error) return resolve(String(stdout))
        const e = error
        if (e.code === 'ENOENT' || e.code === 'EACCES') {
          return reject(new CliError('cli_missing', 'The Orca CLI was not found'))
        }
        if (e.killed || e.signal === 'SIGTERM') {
          return reject(new CliError('cli_timeout', 'The Orca CLI did not answer in time'))
        }
        // The CLI prints its JSON error on stdout with a non-zero exit; keep only its code.
        const code = errorCode(String(stdout ?? ''))
        reject(new CliError('cli_failed', `The Orca CLI failed${code ? ` (${code})` : ''}`))
      }
    )
  })

function errorCode(stdout: string): string | null {
  try {
    const parsed = JSON.parse(stdout) as { error?: { code?: unknown } }
    const code = parsed?.error?.code
    return typeof code === 'string' && /^[a-z_]{1,40}$/.test(code) ? code : null
  } catch {
    return null
  }
}

function resultOf(stdout: string): Record<string, unknown> {
  let parsed: unknown
  try {
    parsed = JSON.parse(stdout)
  } catch {
    throw new CliError('bad_output', 'The Orca CLI returned something that is not JSON')
  }
  const envelope = parsed as { ok?: unknown; result?: unknown; error?: { code?: unknown } }
  if (envelope?.ok !== true || typeof envelope.result !== 'object' || envelope.result === null) {
    const code = typeof envelope?.error?.code === 'string' ? ` (${envelope.error.code})` : ''
    throw new CliError('cli_failed', `The Orca CLI refused the request${code}`)
  }
  return envelope.result as Record<string, unknown>
}

export function createCliSource(options: { exec?: Exec; candidates?: string[] } = {}): BotSource {
  const exec = options.exec ?? nodeExec
  const candidates =
    options.candidates ?? cliCandidates(process.env, process.execPath)
  let found: string | null = null

  async function run(args: readonly string[]): Promise<Record<string, unknown>> {
    const order = found ? [found] : candidates
    let missing: CliError | null = null
    for (const file of order) {
      try {
        const out = await exec(file, args)
        found = file
        return resultOf(out)
      } catch (error) {
        if (error instanceof CliError && error.code === 'cli_missing') {
          missing = error
          continue
        }
        throw error
      }
    }
    found = null
    throw missing ?? new CliError('cli_missing', 'The Orca CLI was not found')
  }

  return {
    async listBots() {
      const result = await run(['bot', 'list', '--json'])
      const bots = Array.isArray(result.bots) ? result.bots : []
      return bots.flatMap((raw): RawBot[] => {
        const b = raw as { id?: unknown; name?: unknown; paused?: unknown }
        if (typeof b.id !== 'string' || typeof b.name !== 'string' || !b.name) return []
        return [{ id: b.id, name: b.name, paused: b.paused === true }]
      })
    },

    async listItems(bot) {
      const result = await run(['bot', 'item', 'list', '--bot', safeArg(bot.name), '--limit', '100', '--json'])
      return Array.isArray(result.items) ? (result.items as RawItem[]) : []
    },

    async openHomeChat(bot) {
      const name = safeArg(bot.name)
      const result = await run(['bot', 'chats', '--bot', name, '--json'])
      const chats = Array.isArray(result.chats) ? result.chats : []
      const home = chats.find((c) => (c as { home?: unknown }).home === true) as
        | { id?: unknown; closed?: unknown }
        | undefined
      if (!home) return { opened: false, reason: 'This bot has no home chat' }
      if (home.closed !== false) return { opened: false, reason: 'Its chat is closed' }
      const chatId = safeArg(home.id)
      if (!/^[A-Za-z0-9:_-]+$/.test(chatId)) {
        throw new CliError('bad_output', 'The Orca CLI returned a chat id this plugin will not pass on')
      }
      await run(['bot', 'chats', 'open', chatId, '--bot', name, '--focus', '--json'])
      return { opened: true }
    }
  }
}
