/**
 * Assignment chat.
 *
 * The contract is specific about when chat exists: only while the quest is
 * ACCEPTED or COLLECTED, with no dispute, and "end chat closes UI". That is why
 * this is a component its parent unmounts rather than a section with a hidden
 * conditional — unmounting is what actually discards the conversation, instead
 * of leaving loaded messages in the tree behind a `false`.
 *
 * Every message is rendered as plain text. No markdown, no link preview, no
 * dangerouslySetInnerHTML anywhere in here: a message body is somebody else's
 * string, and turning it into markup is how a chat becomes an injection point.
 *
 * Polling is 2s, the chat rate the contract fixes, not the 5s used for activity.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { mergeNewest, sortOldest } from '../api/pages'
import type { Message } from '../api/types'
import { ApiError } from '../api/errors'
import { Button, Field, LiveRegion, TextInput } from './ui'
import { formatAgo } from '../state/serverClock'
import { useSession } from '../state/SessionContext'
import { useNow } from '../state/useNow'
import { usePolling } from '../state/usePolling'

/** The contract caps a message at 300 plain text characters. */
const MAX_BODY = 300
const POLL_INTERVAL_MS = 2000

/**
 * A handover code is six digits and a phone number is seven or more. Four or
 * more digits in a row is one of those two, and neither belongs in chat.
 */
const NUMERIC_RUN = /\d{4,}/

/** Links, email addresses and anything that reads like a phone number. */
const CONTACT = /(https?:\/\/|www\.|[\w.+-]+@[\w-]+\.[\w.]{2,}|\+\d[\d\s().-]{6,})/i

/**
 * Client-side screen for what the server also rejects. This exists to save the
 * sender a round trip and to explain the rule, not to be the authority.
 */
function rejection(body: string): string | null {
  if (NUMERIC_RUN.test(body)) {
    return 'No numbers here. A handover code belongs in the code exchange, not in chat.'
  }
  if (CONTACT.test(body)) {
    return 'No phone numbers, email addresses or links. This handover stays inside PINGO.'
  }
  return null
}

export function Chat({
  questId,
  assignmentId,
}: {
  questId: string
  assignmentId: string
}) {
  const { api, user } = useSession()
  const now = useNow()

  // Two lists on purpose. `latest` is replaced by every poll; `older` is frozen
  // history the user asked for. Replacing one array with both would make a poll
  // throw away whatever older pages were open.
  const [latest, setLatest] = useState<Message[]>([])
  const [older, setOlder] = useState<Message[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [hasOlder, setHasOlder] = useState(false)

  const [loadingOlder, setLoadingOlder] = useState(false)
  const [historyError, setHistoryError] = useState<string | null>(null)

  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState<string | null>(null)
  const [announcement, setAnnouncement] = useState('')

  const loadLatest = useCallback(async () => {
    const page = await api.messages(questId, assignmentId)
    setLatest(page.items)
    setCursor(page.next)
    setHasOlder(page.next !== null)
  }, [api, questId, assignmentId])

  const polling = usePolling(loadLatest, { intervalMs: POLL_INTERVAL_MS })

  const visible = useMemo(
    () => sortOldest(mergeNewest(older, latest)),
    [older, latest],
  )

  // --- scroll -------------------------------------------------------------

  const listRef = useRef<HTMLDivElement>(null)
  /** Follow the conversation only while the reader is already at the bottom. */
  const stickToBottom = useRef(true)

  const onScroll = useCallback(() => {
    const element = listRef.current
    if (!element) return
    const distance = element.scrollHeight - element.scrollTop - element.clientHeight
    stickToBottom.current = distance < 40
  }, [])

  useEffect(() => {
    const element = listRef.current
    if (element && stickToBottom.current) element.scrollTop = element.scrollHeight
  }, [visible.length])

  // --- history ------------------------------------------------------------

  const loadOlder = async () => {
    if (!cursor || loadingOlder) return
    setLoadingOlder(true)
    setHistoryError(null)
    try {
      const page = await api.messages(questId, assignmentId, cursor)
      setOlder((current) => mergeNewest(current, page.items))
      setCursor(page.next)
      setHasOlder(page.next !== null)
    } catch (cause) {
      setHistoryError(
        cause instanceof ApiError ? cause.message : 'Older messages did not load.',
      )
    } finally {
      setLoadingOlder(false)
    }
  }

  // --- sending ------------------------------------------------------------

  const send = async () => {
    const body = draft.trim()
    if (body.length === 0) {
      setSendError('Write something first.')
      return
    }
    if (body.length > MAX_BODY) {
      setSendError(`Keep it under ${MAX_BODY} characters.`)
      return
    }
    const problem = rejection(body)
    if (problem) {
      setSendError(problem)
      return
    }

    setSending(true)
    setSendError(null)
    try {
      // The server's copy is the one that counts. Nothing is shown as sent until
      // this resolves, and then the poll reconciles against it.
      const message = await api.sendMessage(questId, { assignmentId, body })
      setDraft('')
      setLatest((current) => mergeNewest(current, [message]))
      setAnnouncement('Message sent.')
      polling.refresh()
    } catch (cause) {
      setSendError(
        cause instanceof ApiError
          ? cause.message
          : 'That message was not sent. Nothing was saved.',
      )
    } finally {
      setSending(false)
    }
  }

  const remaining = MAX_BODY - draft.trim().length
  const offline = !polling.isOnline

  return (
    <div className="stack stack--tight">
      <LiveRegion message={announcement} />

      {offline ? (
        <p className="field__error" role="status">
          Offline. Messages you send now will not be delivered.
        </p>
      ) : null}

      {polling.hasError ? (
        <p className="faint">
          Could not refresh this conversation.{' '}
          <Button variant="ghost" onClick={polling.refresh}>
            Retry
          </Button>
        </p>
      ) : null}

      {hasOlder ? (
        <Button variant="ghost" busy={loadingOlder} onClick={() => void loadOlder()}>
          {loadingOlder ? 'Loading…' : 'Load older messages'}
        </Button>
      ) : null}

      {historyError ? (
        <p className="field__error" role="alert">
          {historyError}
        </p>
      ) : null}

      <div className="panel chat__list" ref={listRef} onScroll={onScroll} tabIndex={0}>
        {visible.length === 0 ? (
          <p className="muted">
            No messages yet. Say where you will be — nothing more is needed to find each other.
          </p>
        ) : (
          <ul className="chat__thread">
            {visible.map((message) => {
              const mine = user ? message.sender.id === user.id : false
              return (
                <li key={message.id} className={mine ? 'chat__bubble chat__bubble--mine' : 'chat__bubble'}>
                  <p style={{ margin: 0 }}>{message.body}</p>
                  <p className="faint" style={{ margin: '2px 0 0' }}>
                    {mine ? 'You' : message.sender.alias} · {formatAgo(message.createdAt, now)}
                  </p>
                </li>
              )
            })}
          </ul>
        )}
      </div>

      <Field
        label="Message"
        error={sendError}
        hint={`Plain text only, up to ${MAX_BODY} characters. Never post codes, numbers or contact details.`}
      >
        {({ inputId, hintId, errorId }) => (
          <TextInput
            id={inputId}
            value={draft}
            maxLength={MAX_BODY}
            placeholder="At the main gate, next to the lockers"
            invalid={Boolean(sendError)}
            aria-describedby={[hintId, errorId].filter(Boolean).join(' ') || undefined}
            onChange={(event) => {
              setDraft(event.target.value)
              setSendError(null)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault()
                void send()
              }
            }}
          />
        )}
      </Field>

      <p className="faint">
        {remaining} characters left. Anyone who is not part of this handover cannot read this,
        and it closes when the handover ends.
      </p>

      <Button variant="primary" busy={sending} disabled={offline || remaining < 0} onClick={() => void send()}>
        {sending ? 'Sending…' : 'Send'}
      </Button>

    </div>
  )
}