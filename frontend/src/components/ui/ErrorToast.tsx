interface Props {
  title: string
  message: string
  visible: boolean
  durationMs: number
  onDismiss: () => void
  onRetry?: () => void
}

const focusRing = 'outline-none focus-visible:ring-2 focus-visible:ring-brand-500'

export function ErrorToast({ title, message, visible, durationMs, onDismiss, onRetry }: Props) {
  return (
    <div
      role="alert"
      className={`pointer-events-auto relative w-[380px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl bg-white shadow-xl ring-1 ring-slate-900/10 ${
        visible ? 'toast-enter' : 'toast-leave'
      }`}
    >
      <div className="flex items-start gap-3 p-4">
        <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600">
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
            <path d="M10 3.2 17.6 16.4H2.4Z" />
            <path d="M10 8.2v3.6M10 14.1v.01" />
          </svg>
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-slate-900">{title}</p>
          <p className="mt-1 text-[13px] leading-5 break-words text-slate-600">{message}</p>
          {onRetry && (
            <button
              type="button"
              onClick={() => {
                onDismiss()
                onRetry()
              }}
              className={`mt-3 rounded-lg bg-ink-800 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-ink-900 focus-visible:ring-offset-2 ${focusRing}`}
            >
              Try again
            </button>
          )}
        </div>
        <button
          type="button"
          aria-label="Dismiss"
          onClick={onDismiss}
          className={`-mt-1 -mr-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 ${focusRing}`}
        >
          <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" className="h-4 w-4">
            <path d="m5 5 10 10M15 5 5 15" />
          </svg>
        </button>
      </div>
      {/* Time left before it closes. Hovering pauses this and react-hot-toast's own timer. */}
      <div aria-hidden="true" className="h-1 bg-red-50">
        <div
          className="toast-countdown h-full origin-left bg-red-500"
          style={{ animationDuration: `${durationMs}ms` }}
        />
      </div>
    </div>
  )
}
