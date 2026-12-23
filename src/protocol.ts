// The panel <-> worker contract, declared once: src/panel.tsx and src/worker.ts both read it.

export type BotGroup = 'needs' | 'running' | 'idle'

/** One bot's row. `detail` is plain text taken from the bot's items; never markup. */
export type BotRow = {
  id: string
  name: string
  group: BotGroup
  detail: string
  /** Newest activity of the item the row shows (sorts Needs you); 0 when not used. */
  at: number
}

/**
 * What the panel draws. `ok` only after a poll that succeeded; a failed poll is `unavailable`
 * with no rows, so the panel never shows old status as current.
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

declare module 'orca' {
  interface PluginRequests {
    /** The latest snapshot the worker holds. */
    'status.get': { output: Snapshot }
    /** Polls now (joining a poll already running) and answers the new snapshot. */
    'status.refresh': { output: Snapshot }
    /** Opens the bot's home chat if it is open; the worker looks the bot up by id. */
    'bot.open': { input: { botId: string }; output: { opened: boolean; reason?: string } }
  }
  interface PluginPanelEvents {
    /** The snapshot changed; the panel asks for it again with `status.get`. */
    'status.changed': { at: number }
  }
}
