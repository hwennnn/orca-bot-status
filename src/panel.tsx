// The sidebar panel: one row per bot in three groups, Needs you, Running, Idle. Each group has
// its own tone, icon and text label, so it never relies on colour alone. Pressing a row opens
// that bot's chat in Orca.
import {
  atom,
  Badge,
  Box,
  EmptyState,
  Heading,
  IconButton,
  List,
  ListItem,
  plugin,
  read,
  RelativeTime,
  Row,
  set,
  Skeleton,
  Stack,
  Text,
  type PanelContext
} from 'orca'
import type { BotGroup, BotRow, Snapshot } from './protocol'

const snapshot = atom<Snapshot | null>(null)
/** A short note after a press that could not open a chat; cleared on the next press. */
const note = atom<string | null>(null)

type GroupStyle = {
  label: string
  tone: 'warning' | 'accent' | 'neutral'
  icon: 'bell' | 'activity' | 'pause'
}

export const GROUPS: Record<BotGroup, GroupStyle> = {
  needs: { label: 'Needs you', tone: 'warning', icon: 'bell' },
  running: { label: 'Running', tone: 'accent', icon: 'activity' },
  idle: { label: 'Idle', tone: 'neutral', icon: 'pause' }
}

async function load(): Promise<void> {
  set(snapshot, await plugin.request('status.get'))
}

async function refresh(): Promise<void> {
  set(snapshot, await plugin.request('status.refresh'))
}

async function open(row: BotRow): Promise<void> {
  set(note, null)
  const answer = await plugin.request('bot.open', { botId: row.id })
  if (!answer.opened) set(note, `${row.name}: ${answer.reason ?? 'could not open its chat'}`)
}

export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(plugin.on('status.changed', () => void load()))
  void load()
}

function Group({ group, rows }: { group: BotGroup; rows: BotRow[] }) {
  if (rows.length === 0) return null
  const style = GROUPS[group]
  const list = (
    <List label={style.label}>
      {rows.map((row) => (
        <ListItem
          key={row.id}
          title={row.name}
          description={row.detail}
          icon={style.icon}
          onPress={() => open(row)}
        />
      ))}
    </List>
  )
  return (
    <Stack gap="xs">
      <Row gap="xs" align="center">
        <Badge tone={style.tone}>{style.label}</Badge>
        <Text muted size="xs">
          {String(rows.length)}
        </Text>
      </Row>
      {group === 'needs' ? (
        <Box border="warning" radius="md" padding="xs">
          {list}
        </Box>
      ) : (
        list
      )}
    </Stack>
  )
}

function Body({ value }: { value: Snapshot | null }) {
  if (value === null || value.state === 'loading') {
    return <Skeleton lines={3} label="Reading bot status" />
  }
  if (value.state === 'unavailable') {
    return (
      <EmptyState
        icon="info"
        title="Bot status unavailable"
        description={value.reason ?? 'The Orca CLI did not answer. Trying again shortly.'}
      />
    )
  }
  if (value.bots.length === 0 && value.unknown.length === 0) {
    return <Text muted size="sm">No bots yet.</Text>
  }
  return (
    <Stack gap="md">
      {(['needs', 'running', 'idle'] as const).map((group) => (
        <Group key={group} group={group} rows={value.bots.filter((row) => row.group === group)} />
      ))}
      {value.unknown.length > 0 ? (
        <Text muted size="xs">
          {`Status unavailable: ${value.unknown.join(', ')}`}
        </Text>
      ) : null}
    </Stack>
  )
}

export default function Panel() {
  const value = read(snapshot)
  const message = read(note)
  return (
    <Stack gap="md">
      <Row justify="between" align="center">
        <Heading level={3}>Bots</Heading>
        <Row gap="xs" align="center">
          {value?.checkedAt ? (
            <Text muted size="xs">
              <RelativeTime at={value.checkedAt} muted />
            </Text>
          ) : null}
          <IconButton icon="refresh" label="Refresh bot status" variant="ghost" size="sm" onPress={refresh} />
        </Row>
      </Row>
      <Body value={value} />
      {message ? (
        <Text muted size="xs">
          {message}
        </Text>
      ) : null}
    </Stack>
  )
}
