// Draws the mocked status bar images in docs/ from the plugin's own statusBarState, fed with
// made-up bots. No dependencies: Node 22.18+ runs this TypeScript file directly.
//
//   node scripts/screenshots.ts
//
// Orca never loads this file.
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { groupRows, statusBarState, type RawBot, type RawItem, type Snapshot, type StatusBarState } from '../src/status.ts'

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs')
const T = 1_798_000_000_000

const GREEK = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta', 'Eta', 'Theta', 'Iota', 'Kappa']
const QUESTIONS = [
  'Open the release pull request now?',
  'Which name should the new export use?',
  'Can I delete the old staging bucket?',
  'Merge the dependency update?',
  'Retry the failed nightly run?',
  'Keep the feature flag on?',
  'Archive last month’s reports?',
  'Approve the copy change?'
]

const bot = (name: string): RawBot => ({ id: `b-${name.toLowerCase()}`, name })
const needs = (i: number): RawItem => ({
  title: 'Waiting on you',
  status: 'needs_you',
  lastActivityAt: T - i,
  question: { text: QUESTIONS[i % QUESTIONS.length] }
})
const running: RawItem = { title: 'Working', status: 'in_progress', lastActivityAt: T, links: [] }

function snapshot(entries: [RawBot, RawItem[]][]): Snapshot {
  const { rows, unknown } = groupRows(entries.map(([b, items]) => ({ bot: b, items })))
  return { state: 'ok', checkedAt: T, bots: rows, unknown, unknownIds: [] }
}

const SCENES: { file: string; state: StatusBarState; tooltip?: boolean }[] = [
  {
    file: 'status-one-needs-you.svg',
    state: statusBarState(snapshot([[bot('Alpha'), [needs(0)]], [bot('Beta'), [running]], [bot('Gamma'), []]]))
  },
  {
    file: 'status-several-need-you.svg',
    tooltip: true,
    state: statusBarState(snapshot(GREEK.map((name, i) => [bot(name), [needs(i)]])))
  },
  {
    file: 'status-running.svg',
    state: statusBarState(
      snapshot([[bot('Alpha'), [running]], [bot('Beta'), [running]], [bot('Gamma'), [running]], [bot('Delta'), []]])
    )
  },
  {
    file: 'status-unavailable.svg',
    state: statusBarState({ state: 'unavailable', checkedAt: T, reason: 'the Orca CLI did not answer', bots: [], unknown: [], unknownIds: [] })
  }
]

// Look: a plain dark strip with only this plugin's item on the left.
const WIDTH = 560
const BAR_H = 26
const PAD = 12
const FONT = `-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif`
const COLORS = {
  bar: '#1f2125',
  border: '#3b3f46',
  hover: '#2c2f35',
  warning: '#f0b429',
  neutral: '#a3a8b0',
  tipBg: '#25282d',
  tipText: '#d6d9de'
}

const escape = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Rough width of 12px sans text; only used to size the item highlight and the tooltip. */
const textWidth = (text: string, size: number) => Math.ceil(text.length * size * 0.5)

/** A small robot head drawn for this mock (14 x 14), stroked in the item's colour. */
const botIcon = (x: number, y: number, color: string) => `
  <g transform="translate(${x} ${y})" fill="none" stroke="${color}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">
    <rect x="2" y="4.5" width="10" height="8" rx="2"/>
    <path d="M7 4.5V1.5"/><circle cx="7" cy="1.2" r="0.6" fill="${color}"/>
    <path d="M0.8 8.5h1.2M12 8.5h1.2"/>
    <path d="M5 7.8v1.4M9 7.8v1.4"/>
  </g>`

function render({ state, tooltip }: (typeof SCENES)[number]): string {
  const color = state.tone === 'warning' ? COLORS.warning : COLORS.neutral
  const lines = tooltip ? state.tooltip.split('\n') : []
  const lineH = 17
  const tipW = Math.min(WIDTH - 2 * PAD, Math.max(...lines.map((l) => textWidth(l, 12)), 0) + 20)
  const tipH = lines.length * lineH + 14
  const top = tooltip ? tipH + 10 : 0
  const height = top + BAR_H
  const itemW = 8 + 14 + 6 + textWidth(state.text, 12) + 8

  const tip = tooltip
    ? `
  <rect x="${PAD}" y="0.5" width="${tipW}" height="${tipH}" rx="5" fill="${COLORS.tipBg}" stroke="${COLORS.border}"/>
  ${lines
    .map(
      (line, i) =>
        `<text x="${PAD + 10}" y="${0.5 + 7 + lineH * i + 12.5}" font-size="12" fill="${COLORS.tipText}">${escape(line)}</text>`
    )
    .join('\n  ')}`
    : ''

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}" font-family="${FONT}">
  <title>${escape(`Mocked status bar: ${state.text}`)}</title>${tip}
  <rect x="0.5" y="${top + 0.5}" width="${WIDTH - 1}" height="${BAR_H - 1}" rx="4" fill="${COLORS.bar}" stroke="${COLORS.border}"/>
  ${tooltip ? `<rect x="${PAD - 4}" y="${top + 3}" width="${itemW}" height="${BAR_H - 6}" rx="3" fill="${COLORS.hover}"/>` : ''}
  ${botIcon(PAD, top + 6, color)}
  <text x="${PAD + 14 + 6}" y="${top + 17.5}" font-size="12" fill="${color}">${escape(state.text)}</text>
</svg>
`
}

mkdirSync(OUT, { recursive: true })
for (const scene of SCENES) {
  writeFileSync(join(OUT, scene.file), render(scene))
  console.log(`docs/${scene.file}: ${scene.state.tone} "${scene.state.text}"`)
}
