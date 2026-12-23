// `orca plugin check` renders the panel once per scenario. `status.get` is stubbed with made-up
// bots, so no scenario shows real bot data even though the worker is mounted beside it.
import { defineCheck } from 'orca/testing'
import { BOTS, snapshotOf } from './fixtures'
import type { Snapshot } from './protocol'

const unavailable: Snapshot = {
  state: 'unavailable',
  checkedAt: 1_798_000_000_000,
  reason: 'The Orca CLI was not found',
  bots: [],
  unknown: [],
  unknownIds: []
}

export default defineCheck({
  'all-groups': { requests: { 'status.get': () => snapshotOf(BOTS) } },
  'only-idle': { requests: { 'status.get': () => snapshotOf([BOTS[3], BOTS[4], BOTS[5]]) } },
  'no-bots': { requests: { 'status.get': () => snapshotOf([]) } },
  unavailable: { requests: { 'status.get': () => unavailable } }
})
