import { useEffect, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import { useAssistantStatus } from '../../api/hooks'
import type { AssistantChat } from './useAssistantChat'

const DEFAULT_MAX_MESSAGE = 2000 // until the server reports its own limit
const GREETING =
  "Hello! I'm RouteSafe Assistant. I can help you understand your routes, weather conditions, truck safety risks, and trip recommendations. How can I help you?"

const HELP_QUESTIONS = [
  'How do I generate a trip?',
  'How are routes ranked?',
  'How do I use the forecast slider?',
  'What do the risk levels mean?',
]

function tripQuestions(routeCount: number): string[] {
  return [
    'Which route is safest?',
    'Why was this route recommended?',
    'Explain the weather risks.',
    'Which checkpoints have the highest risk?',
    'How does my truck load affect route safety?',
    ...(routeCount > 1 ? [routeCount === 3 ? 'Compare all three routes.' : 'Compare all routes.'] : []),
  ]
}

// Text formatting only. Links and images from model output could be used to send data elsewhere.
const ALLOWED = ['p', 'strong', 'em', 'ul', 'ol', 'li', 'code', 'pre', 'br', 'blockquote', 'h1', 'h2', 'h3', 'h4']

const iconButton =
  'rounded-md p-1.5 text-slate-300 transition hover:bg-white/10 hover:text-white outline-none focus-visible:ring-2 focus-visible:ring-brand-500'

interface Props {
  chat: AssistantChat
  tripName: string | null
  routeCount: number
  onClose: () => void
}

export function AssistantPanel({ chat, tripName, routeCount, onClose }: Props) {
  const { messages, pending, error, send, retry, clear } = chat
  const [draft, setDraft] = useState('')
  const status = useAssistantStatus()
  const maxMessage = status.data?.max_message_length ?? DEFAULT_MAX_MESSAGE
  const unavailable = status.data?.available === false
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const lastRef = useRef<HTMLDivElement>(null)

  useEffect(() => inputRef.current?.focus(), [])

  // Show the start of a new answer; for anything else, the end of the conversation.
  const last = messages[messages.length - 1]
  useEffect(() => {
    const box = scrollRef.current
    if (!box) return
    box.scrollTop = last?.role === 'assistant' && lastRef.current ? lastRef.current.offsetTop - 12 : box.scrollHeight
  }, [last, pending, error])

  const submit = (text: string) => {
    if (pending || unavailable || !text.trim()) return
    send(text)
    setDraft('')
    inputRef.current?.focus()
  }

  return (
    <section
      role="dialog"
      aria-label="RouteSafe Assistant"
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
      className="fixed inset-0 z-[1200] flex flex-col overflow-hidden bg-white sm:inset-auto sm:right-4 sm:bottom-4 sm:h-[640px] sm:max-h-[calc(100dvh-5.5rem)] sm:w-[400px] sm:rounded-2xl sm:shadow-2xl sm:ring-1 sm:ring-slate-900/10"
    >
      <header className="flex shrink-0 items-center gap-2 bg-ink-900 px-4 py-3 text-white">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">RouteSafe Assistant</h2>
          <p className="truncate text-[11px] text-teal-200/80">{tripName ?? 'No trip open · general help'}</p>
        </div>
        {messages.length > 0 && (
          <button type="button" onClick={clear} className={`${iconButton} text-xs font-medium`}>
            Clear
          </button>
        )}
        <button type="button" onClick={onClose} aria-label="Close assistant" className={iconButton}>
          <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" className="h-4 w-4">
            <path d="m5 5 10 10M15 5 5 15" />
          </svg>
        </button>
      </header>

      <div ref={scrollRef} className="relative flex-1 space-y-3 overflow-y-auto overscroll-contain bg-slate-50 p-4">
        <Bubble>
          <p>{GREETING}</p>
        </Bubble>
        <div role="log" aria-label="Conversation" className="space-y-3">
          {messages.map((m) => (
            <div key={m.id} ref={m === last ? lastRef : undefined}>
              {m.role === 'notice' ? (
                <p className="text-center text-[11px] text-slate-500">{m.text}</p>
              ) : m.role === 'user' ? (
                <p className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-brand-700 px-3 py-2 text-sm break-words whitespace-pre-wrap text-white">
                  {m.text}
                </p>
              ) : (
                <Bubble>
                  <Markdown allowedElements={ALLOWED} unwrapDisallowed>
                    {m.text}
                  </Markdown>
                </Bubble>
              )}
            </div>
          ))}
        </div>

        {pending && (
          <div role="status" className="flex w-fit items-center gap-1 rounded-2xl rounded-bl-sm bg-white px-3 py-3 shadow-sm ring-1 ring-slate-200">
            <span className="sr-only">RouteSafe Assistant is typing…</span>
            {[0, 150, 300].map((delay) => (
              <span
                key={delay}
                className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400 motion-reduce:animate-none"
                style={{ animationDelay: `${delay}ms` }}
              />
            ))}
          </div>
        )}
        {error && (
          <div role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-800 ring-1 ring-red-200">
            {error.message}{' '}
            {error.retryable && (
              <button type="button" onClick={retry} className="font-semibold underline">
                Try again
              </button>
            )}
          </div>
        )}
        {unavailable && (
          <p role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-amber-300/60">
            The assistant is not available because no AI provider is configured on this server. Routes, weather and
            recommendations work as usual.
          </p>
        )}
        {messages.length === 0 && !unavailable && (
          <ul aria-label="Suggested questions" className="flex flex-wrap gap-2">
            {(tripName ? tripQuestions(routeCount) : HELP_QUESTIONS).map((q) => (
              <li key={q}>
                <button
                  type="button"
                  onClick={() => submit(q)}
                  className="rounded-full border border-slate-300 bg-white px-3 py-1.5 text-left text-xs font-medium text-slate-700 transition hover:border-brand-500 hover:text-brand-700"
                >
                  {q}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <form
        className="shrink-0 border-t border-slate-200 bg-white p-3"
        onSubmit={(e) => {
          e.preventDefault()
          submit(draft)
        }}
      >
        <div className="flex items-end gap-2">
          <textarea
            ref={inputRef}
            rows={2}
            value={draft}
            maxLength={maxMessage}
            disabled={unavailable}
            aria-label="Message"
            placeholder={tripName ? 'Ask about this trip…' : 'Ask how RouteSafe works…'}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
              e.preventDefault()
              submit(draft)
            }}
            // 16px on phones: iOS zooms the page when a smaller field gets focus.
            className="min-w-0 flex-1 resize-none rounded-lg border border-slate-300 px-3 py-2 text-base outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100 disabled:bg-slate-100 sm:text-sm"
          />
          <button
            type="submit"
            disabled={pending || unavailable || !draft.trim()}
            className="rounded-lg bg-brand-600 px-3 py-2 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:opacity-50"
          >
            Send
          </button>
        </div>
        <p className="mt-2 text-[11px] text-slate-500">
          {draft.length > maxMessage - 100
            ? `${maxMessage - draft.length} characters left`
            : 'AI can make mistakes. Check the route cards before you drive.'}
        </p>
      </form>
    </section>
  )
}

function Bubble({ children }: { children: React.ReactNode }) {
  return (
    <div className="assistant-md w-fit max-w-[92%] rounded-2xl rounded-bl-sm bg-white px-3 py-2 text-sm break-words text-slate-800 shadow-sm ring-1 ring-slate-200">
      {children}
    </div>
  )
}
