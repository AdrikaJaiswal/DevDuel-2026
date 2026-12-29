/**
 * Shared UI primitives.
 *
 * Small, unglamorous and accessibility-first, because the handoff's corrections
 * are all about the next action being obvious: labels above inputs, status as
 * text next to colour, 44px targets, wrapping instead of clipping.
 */

import {
  forwardRef,
  useEffect,
  useId,
  useRef,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react'
import type { QuestStatus } from '../api/types'
import { formatCountdown, secondsUntil } from '../state/serverClock'

// --- buttons --------------------------------------------------------------

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'default' | 'primary' | 'danger' | 'ghost'
  block?: boolean
  /** Shows a spinner and blocks a second tap. Also guards the caller. */
  busy?: boolean
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'default', block = false, busy = false, disabled, children, ...rest },
  ref,
) {
  const classes = ['button']
  if (variant !== 'default') classes.push(`button--${variant}`)
  if (block) classes.push('button--block')
  return (
    <button
      ref={ref}
      type="button"
      className={classes.join(' ')}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      {...rest}
    >
      {busy ? <span className="spinner" aria-hidden="true" /> : null}
      {children}
    </button>
  )
})

// --- fields ---------------------------------------------------------------

interface FieldIds {
  inputId: string
  hintId?: string | undefined
  errorId?: string | undefined
}

interface FieldProps {
  label: string
  hint?: string | undefined
  error?: string | null | undefined
  /** Rendered control. Receives the ids it must reference. */
  children: (ids: FieldIds) => ReactNode
}

export function Field({ label, hint, error, children }: FieldProps) {
  const uid = useId()
  const inputId = `${uid}-input`
  const hintId = hint ? `${uid}-hint` : undefined
  const errorId = error ? `${uid}-error` : undefined

  return (
    <div className="field">
      {/* Label above the input, never inside it. */}
      <label className="field__label" htmlFor={inputId}>
        {label}
      </label>
      {hint ? (
        <span className="field__hint" id={hintId}>
          {hint}
        </span>
      ) : null}
      {children({ inputId, hintId, errorId })}
      {error ? (
        <span className="field__error" id={errorId} role="alert">
          <span aria-hidden="true">!</span>
          {error}
        </span>
      ) : null}
    </div>
  )
}

type TextInputProps = InputHTMLAttributes<HTMLInputElement> & {
  invalid?: boolean
  /** Six-digit handover code entry: numeric keyboard, never parsed as a number. */
  code?: boolean
}

export const TextInput = forwardRef<HTMLInputElement, TextInputProps>(function TextInput(
  { invalid, code = false, className, ...rest },
  ref,
) {
  const base = code ? 'input input--code' : 'input'
  return (
    <input
      ref={ref}
      className={[base, className].filter(Boolean).join(' ')}
      aria-invalid={invalid || undefined}
      {...rest}
    />
  )
})

type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean }

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { invalid, className, children, ...rest },
  ref,
) {
  return (
    <select
      ref={ref}
      className={['select', className].filter(Boolean).join(' ')}
      aria-invalid={invalid || undefined}
      {...rest}
    >
      {children}
    </select>
  )
})

export function Checkbox({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: ReactNode
  checked: boolean
  onChange: (next: boolean) => void
  disabled?: boolean
}) {
  const uid = useId()
  return (
    <label className="checkbox" htmlFor={uid}>
      <input
        id={uid}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>{label}</span>
    </label>
  )
}

// --- status ---------------------------------------------------------------

export const STATUS_LABEL: Record<QuestStatus, string> = {
  PENDING: 'Waiting for a runner',
  HELD: 'Slot held',
  ACCEPTED: 'Runner assigned',
  COLLECTED: 'Parcel collected',
  COMPLETED: 'Handed over',
  CANCELLED: 'Cancelled',
  EXPIRED: 'Expired',
}

export function StatusBadge({ status }: { status: QuestStatus }) {
  return (
    <span className={`badge badge--${status.toLowerCase()}`}>
      {/* Text carries the meaning; colour only reinforces it. */}
      {status}
    </span>
  )
}

export function Countdown({
  timestamp,
  label,
  now,
}: {
  timestamp: string
  label: string
  now: number
}) {
  const seconds = secondsUntil(timestamp, now)
  return (
    <span className="countdown">
      {label} {formatCountdown(seconds)}
      {/* Screen readers get the word, not just the digits ticking. */}
      <span className="sr-only"> remaining</span>
    </span>
  )
}

export type BannerTone = 'error' | 'warn' | 'info'

export function Banner({
  tone = 'info',
  title,
  children,
  action,
}: {
  tone?: BannerTone
  title: string
  children?: ReactNode
  action?: ReactNode
}) {
  return (
    <div className={`banner banner--${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      <strong>{title}</strong>
      {children ? <div>{children}</div> : null}
      {action}
    </div>
  )
}

/** Polite announcements for changes that happen without a click. */
export function LiveRegion({ message }: { message: string }) {
  return (
    <div className="sr-only" role="status" aria-live="polite">
      {message}
    </div>
  )
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="panel">
      <p className="muted">{title}</p>
      {children}
    </div>
  )
}

export function Spinner({ label = 'Loading' }: { label?: string }) {
  return (
    <p className="row">
      <span className="spinner" aria-hidden="true" />
      <span className="muted">{label}…</span>
    </p>
  )
}

// --- confirmation ---------------------------------------------------------

/**
 * Every destructive action passes through here, and the sheet says what the
 * consequence actually is. Cancellation is never automatic.
 */
export function ConfirmSheet({
  open,
  title,
  consequence,
  confirmLabel,
  cancelLabel = 'Keep it',
  busy = false,
  disabled = false,
  onConfirm,
  onCancel,
}: {
  open: boolean
  title: string
  consequence: ReactNode
  confirmLabel: string
  cancelLabel?: string
  busy?: boolean
  disabled?: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const node = ref.current
    if (!node) return
    if (open && !node.open) node.showModal()
    if (!open && node.open) node.close()
  }, [open])

  if (!open) return null

  return (
    <dialog
      className="sheet"
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) onCancel()
      }}
    >
      <div className="sheet__inner">
        <h2 id={titleId}>{title}</h2>
        <div className="muted">{consequence}</div>
        <div className="row row--end">
          <Button variant="ghost" onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </Button>
          <Button variant="danger" onClick={onConfirm} busy={busy} disabled={disabled}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </dialog>
  )
}