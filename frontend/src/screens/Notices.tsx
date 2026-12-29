import { useState } from 'react'
import { ApiError } from '../api/errors'
import type { Notice, NoticeKind } from '../api/types'
import { Banner, Button, EmptyState, Spinner } from '../components/ui'
import { useSession } from '../state/SessionContext'
import { useFeed } from '../state/useFeed'
import { formatAgo } from '../state/serverClock'
import { useNow } from '../state/useNow'
import type { Nav } from '../state/useNav'

const titles: Record<NoticeKind, string> = {
  HELD: 'A slot was reserved',
  RELEASED: 'Reservation or assignment released',
  ACCEPTED: 'A runner accepted',
  COLLECTED: 'Parcel collected',
  COMPLETED: 'Handover completed',
  CANCELLED: 'Request cancelled',
  EXPIRED: 'Request expired',
  MESSAGE: 'New message',
  REPORTED: 'Parcel under review',
  RESOLVED: 'Review resolved',
  RUN_ENDED: 'Run ended',
}

export function Notices({ nav }: { nav: Nav }) {
  const { api } = useSession()
  const now = useNow()
  const feed = useFeed(api.notifications, 5000)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [read, setRead] = useState(new Set<string>())
  const acknowledge = async (notice: Notice) => {
    if (busy || !feed.polling.isOnline) return
    setBusy(notice.id)
    setError('')
    try {
      const saved = await api.markNoticeRead(notice.id)
      if (saved.read) setRead((current) => new Set(current).add(saved.id))
      feed.merge([saved])
      await feed.polling.refresh()
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : 'Read status unconfirmed.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="app">
      <header className="app__header">
        <Button variant="ghost" onClick={nav.back}>← Back</Button>
      </header>
      <h1>Notices</h1>
      {feed.polling.hasError || error ? (
        <Banner tone="error" title={error || 'Notices could not refresh'}>
          <Button variant="ghost" onClick={feed.polling.refresh}>Retry</Button>
        </Banner>
      ) : !feed.ready ? <Spinner label="Checking notices" /> : null}
      {feed.ready && !feed.items.length && <EmptyState title="No notices yet." />}
      {feed.items.map((notice) => {
        const questId = notice.kind === 'HELD' ? null : notice.questId
        const seen = notice.read || read.has(notice.id)
        return (
          <article key={notice.id} className={seen ? 'card' : 'card card--active'}>
            <h3>{titles[notice.kind]}</h3>
            <p className="muted">{seen ? 'Read' : 'Unread'} · {formatAgo(notice.createdAt, now)}</p>
            <div className="row">
              {questId && (
                <Button onClick={() => nav.go({ name: 'quest', questId })}>
                  Open parcel
                </Button>
              )}
              {!questId && (
                <Button onClick={() => nav.go({ name: 'runs' })}>Your runs</Button>
              )}
              {!seen && (
                <Button variant="ghost" disabled={!feed.polling.isOnline || !!busy}
                  busy={busy === notice.id} onClick={() => void acknowledge(notice)}>
                  Mark read
                </Button>
              )}
            </div>
          </article>
        )
      })}
      {feed.olderError && <p role="alert">Older notices could not load. Try again.</p>}
      {feed.next && (
        <Button disabled={!feed.polling.isOnline} busy={feed.loadingOlder} onClick={feed.loadOlder}>
          Load older notices
        </Button>
      )}
    </div>
  )
}
