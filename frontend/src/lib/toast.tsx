import toast from 'react-hot-toast'
import { ApiError } from '../api/client'
import { ErrorToast } from '../components/ui/ErrorToast'

const DURATION_MS = 10_000

const TITLES: Record<string, string> = {
  no_route: 'No route available',
  invalid_trip: 'Check your trip details',
  validation_error: 'Check your trip details',
  network_error: 'Connection problem',
  upstream_unavailable: 'Service temporarily unavailable',
  throttled: 'Too many requests',
}

interface ErrorToastOptions {
  /** Overrides the title derived from the error code. */
  title?: string
  message?: string
  /** Offered only when the same request could succeed on another attempt. */
  onRetry?: () => void
}

let currentId: string | undefined

/** Shows an error toast. A new error replaces the previous one instead of stacking. */
export function showError(error: Error, { title, message, onRetry }: ErrorToastOptions = {}) {
  const api = error instanceof ApiError ? error : null
  const retryable = !api || api.status === 0 || api.status === 429 || api.status >= 500
  if (currentId) toast.remove(currentId)
  currentId = toast.custom(
    (t) => (
      <ErrorToast
        title={title ?? TITLES[api?.code ?? ''] ?? 'Something went wrong'}
        message={message ?? error.message}
        visible={t.visible}
        durationMs={DURATION_MS}
        onDismiss={() => toast.dismiss(t.id)}
        onRetry={retryable ? onRetry : undefined}
      />
    ),
    { duration: DURATION_MS, removeDelay: 200 },
  )
}

export function dismissError() {
  if (currentId) toast.dismiss(currentId)
}
