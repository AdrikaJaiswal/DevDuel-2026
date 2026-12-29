// Guard values used for rendering and mutation acknowledgements. These run
// inside the transport before an uncertain write's key can be discarded.
type Check = (value: unknown) => boolean
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}
const text = (v: unknown) => typeof v === 'string' && v.length > 0
const time = (v: unknown) => typeof v === 'string' && Number.isFinite(Date.parse(v))
const user = (v: unknown) => record(v) && text(v.id) && text(v.alias)

export const list = (check: Check) => (v: unknown) => Array.isArray(v) && v.every(check)
export const page = (check: Check) => (v: unknown) =>
  record(v) && list(check)(v.items) && (v.next === null || text(v.next))

export const health = (v: unknown) => record(v) && v.ok === true
export const session = (v: unknown) =>
  record(v) && text(v.csrfToken) && (v.user === null || user(v.user))
export const location = (v: unknown) =>
  record(v) && text(v.id) && text(v.name) && Number.isInteger(v.openSlots) && Number.isInteger(v.openRuns)
export const run = (v: unknown) =>
  record(v) && text(v.id) && user(v.runner) && text(v.locationId) &&
  Number.isInteger(v.available) && Number.isInteger(v.capacity) && time(v.expiresAt) &&
  typeof v.status === 'string' && ['OPEN', 'LOCKED', 'ABORTED', 'EXPIRED', 'CLOSED'].includes(v.status)
export const quest = (v: unknown) =>
  record(v) && text(v.id) && user(v.requester) && text(v.locationId) &&
  (v.runner === null || user(v.runner)) && (v.runId === null || text(v.runId)) &&
  (v.assignmentId === null || text(v.assignmentId)) && typeof v.onHold === 'boolean' &&
  (v.size === 'SMALL' || v.size === 'MEDIUM') && time(v.expiresAt) && time(v.updatedAt) &&
  (v.holdUntil === null || time(v.holdUntil)) && typeof v.status === 'string' &&
  ['PENDING', 'HELD', 'ACCEPTED', 'COLLECTED', 'COMPLETED', 'CANCELLED', 'EXPIRED'].includes(v.status)
export const detail = (v: unknown) =>
  record(v) && quest(v.quest) && (v.parcelRef === null || text(v.parcelRef)) && typeof v.canChat === 'boolean'
export const handover = (v: unknown) =>
  record(v) && typeof v.code === 'string' && /^[0-9]{6}$/.test(v.code) && time(v.expiresAt)
export const message = (assignmentId: string) => (v: unknown) =>
  record(v) && text(v.id) && v.assignmentId === assignmentId && user(v.sender) &&
  time(v.createdAt) && text(v.body)
export const notice = (v: unknown) =>
  record(v) && text(v.id) && (v.questId === null || text(v.questId)) && text(v.kind) &&
  time(v.createdAt) && typeof v.read === 'boolean'
export const report = (v: unknown) => record(v) && text(v.id) && v.status === 'OPEN'
