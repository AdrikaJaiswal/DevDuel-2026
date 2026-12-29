/**
 * Wire types, transcribed from frontend/CONTRACT.md "Exact shapes".
 *
 * The contract is frozen and byte-identical to backend/CONTRACT.md. Do not add
 * fields here that the contract does not declare: the server rejects unknown
 * fields, and inventing a field is how a frontend silently compensates for a
 * server bug. If a response carries something this file does not model, that is
 * a contract question for Karthikk, not something to patch around.
 *
 * All ids are UUID strings. All timestamps are UTC ISO 8601 with a Z suffix.
 */

export type Uuid = string
export type Timestamp = string

export interface User {
  id: Uuid
  alias: string
}

export interface Session {
  user: User | null
  csrfToken: string
}

export interface Location {
  id: Uuid
  name: string
  openRuns: number
  openSlots: number
}

export type RunStatus = 'OPEN' | 'LOCKED' | 'EXPIRED' | 'ABORTED' | 'CLOSED'

export interface Run {
  id: Uuid
  runner: User
  locationId: Uuid
  capacity: number
  available: number
  status: RunStatus
  expiresAt: Timestamp
}

export type QuestSize = 'SMALL' | 'MEDIUM'

export type QuestStatus =
  | 'PENDING'
  | 'HELD'
  | 'ACCEPTED'
  | 'COLLECTED'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'EXPIRED'

export interface Quest {
  id: Uuid
  requester: User
  locationId: Uuid
  size: QuestSize
  status: QuestStatus
  runId: Uuid | null
  runner: User | null
  expiresAt: Timestamp
  /** Set only while status is HELD. Not a dispute deadline. */
  holdUntil: Timestamp | null
  /** Present from acceptance through completion. Required by collect and verify. */
  assignmentId: Uuid | null
  /** Overrides ordinary actions regardless of status. The server decides. */
  onHold: boolean
  updatedAt: Timestamp
}

/** Contract name is `Detail`. Only participants ever receive this. */
export interface Detail {
  quest: Quest
  /** Synthetic label. Null for anyone who is not the requester or current runner. */
  parcelRef: string | null
  canChat: boolean
}

export interface Message {
  id: Uuid
  assignmentId: Uuid
  sender: User
  body: string
  createdAt: Timestamp
}

export type NoticeKind =
  | 'HELD'
  | 'RELEASED'
  | 'ACCEPTED'
  | 'COLLECTED'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'EXPIRED'
  | 'MESSAGE'
  | 'REPORTED'
  | 'RESOLVED'
  | 'RUN_ENDED'

export interface Notice {
  id: Uuid
  questId: Uuid | null
  kind: NoticeKind
  createdAt: Timestamp
  read: boolean
}

/** Newest 30 in descending (createdAt, id). `next` is an opaque older-page cursor. */
export interface Page<T> {
  items: T[]
  next: string | null
}

export type ReportReason = 'UNRESPONSIVE' | 'UNSAFE' | 'WRONG_PARCEL'

export interface ReportReceipt {
  id: Uuid
  status: 'OPEN'
}

/** POST /quests/{q}/code */
export interface HandoverCode {
  code: string
  expiresAt: Timestamp
}

// --- Request bodies -------------------------------------------------------
// Every field is declared by the contract. Empty POST bodies are literal {}.

export interface LoginBody {
  username: string
  password: string
}

export interface CreateRunBody {
  locationId: Uuid
  capacity: number
  durationMinutes: 5 | 10 | 15
}

export interface CreateQuestBody {
  locationId: Uuid
  size: QuestSize
  parcelRef: string
  prepaid: true
  authorized: true
  /** Omit entirely for an open request. Sending null is not the same thing. */
  runId?: Uuid
}

export interface AcceptBody {
  runId: Uuid
  /** The status as this client last saw it: HELD for a targeted request, PENDING otherwise. */
  expectedStatus: 'HELD' | 'PENDING'
}

export interface SkipBody {
  runId: Uuid
}

export interface CollectBody {
  assignmentId: Uuid
  authorized: true
}

export interface VerifyBody {
  assignmentId: Uuid
  /** Six characters, leading zeros significant. Never parse as a number. */
  code: string
}

export interface MessageBody {
  assignmentId: Uuid
  body: string
}

export interface ReportBody {
  reason: ReportReason
}

// --- Filters --------------------------------------------------------------

export type QuestsMineFilter = 'requester' | 'runner'

export interface Envelope<T> {
  data: T
  serverTime: Timestamp
}

export interface ErrorEnvelope {
  error: {
    code: string
    message: string
    fields: Record<string, string>
  }
  serverTime: Timestamp
}