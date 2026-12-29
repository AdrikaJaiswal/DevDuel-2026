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
import { sortOldest } from '../api/pages'
import { useFeed } from '../state/useFeed'
import { ApiError } from '../api/errors'
import { Button, Field, LiveRegion, TextInput } from './ui'
import { formatAgo } from '../state/serverClock'
import { useSession } from '../state/SessionContext'
import { useNow } from '../state/useNow'
import { useRetry } from '../state/useRetry'

/** The contract caps a message at 300 plain text characters. */
const MAX_BODY = 300
const POLL_INTERVAL_MS = 2000

// Mirror the server's common contact and code checks before sending.
const NUMERIC_RUN = /\p{Nd}(?:[\s().+-]*\p{Nd}){3}|\p{Nd}(?:[^\p{L}\p{N}]*\p{Nd}){5}/u
const CONTACT = /@|:\/\/|\b(?:tel|sms|mailto|whatsapp):|\b[\w-]+\.[a-z]{2,}\b/i

function rejection(body: string): string | null {
  const normalized = body.normalize('NFKC')
  if (NUMERIC_RUN.test(normalized)) {
    return 'Keep codes out of chat. Use the handover screen in person.'
  }
  if (CONTACT.test(normalized)) {
    return 'No phone numbers, email addresses or links. This handover stays inside PINGO.'
  }
  return null
}

export function Chat({
  questId,
  assignmentId,
  onClosed,
}: {
  questId: string
  assignmentId: string
  onClosed: () => void
}) {
  const { api, user } = useSession()
  const now = useNow()

  // Two lists on purpose. `latest` is replaced by every poll; `older` is frozen
  // history the user asked for. Replacing one array with both would make a poll
  // throw away whatever older pages were open.
  const retry = useRetry()
  const feed = useFeed((before) => api.messages(questId, assignmentId, before), POLL_INTERVAL_MS, onClosed)
  const { polling, loadingOlder, loadOlder } = feed
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState<string | null>(null)
  const [announcement, setAnnouncement] = useState('')

  const visible = useMemo(() => sortOldest(feed.items), [feed.items])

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

  const send = async () => {
    if (sending || retry.seconds || !polling.isOnline || feed.closed) return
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
      feed.merge([message])
      stickToBottom.current = true
      setAnnouncement('Message sent.')
      polling.refresh()
    } catch (cause) {
      retry.record(cause)
      if (cause instanceof ApiError && [403, 404, 409, 410].includes(cause.status ?? 0)) onClosed()
      setSendError(
        cause instanceof ApiError
          ? cause.fields.body ?? cause.message
          : 'Message unconfirmed. Check the conversation before retrying.',
      )
    } finally {
      setSending(false)
    }
  }

  if (feed.closed) return <p role="status">This conversation has closed.</p>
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

      {feed.next ? (
        <Button variant="ghost" busy={loadingOlder} disabled={offline} onClick={() => void loadOlder()}>
          {loadingOlder ? 'Loading…' : 'Load older messages'}
        </Button>
      ) : null}

      {feed.olderError ? (
        <p className="field__error" role="alert">
          Could not load older messages. Try again.
        </p>
      ) : null}

      <div className="panel chat__list" ref={listRef} onScroll={onScroll} tabIndex={0}>
        {!feed.ready ? <p>Checking messages…</p> : visible.length === 0 ? (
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
        hint="Use plain text. Keep codes and contact details private."
      >
        {({ inputId, hintId, errorId }) => (
          <TextInput
            id={inputId}
            value={draft}
            autoComplete="off"
            disabled={sending}
            maxLength={MAX_BODY}
            placeholder="Meet by the gate"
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
        {remaining} characters left · Chat closes at handover.
      </p>

      <Button variant="primary" busy={sending} disabled={offline || !!retry.seconds || remaining < 0 || !draft.trim()} onClick={() => void send()}>
        {retry.seconds ? `Retry in ${retry.seconds}s` : sending ? 'Sending…' : 'Send'}
      </Button>

    </div>
  )
}