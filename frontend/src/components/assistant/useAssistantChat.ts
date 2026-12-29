import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, api } from '../../api/client'

export interface ChatMessage {
  id: number
  role: 'user' | 'assistant' | 'notice'
  text: string
}

export interface ChatError {
  message: string
  retryable: boolean
}

/** Codes where sending the same question again cannot help. */
const FINAL_CODES = new Set(['assistant_unavailable', 'assistant_refused', 'assistant_quota', 'not_found', 'validation_error'])

/** Conversation state for one browser session. Trip facts are looked up by the server from `tripId`. */
export function useAssistantChat(tripId: string | null, tripName: string | null, routeId: string | null) {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<ChatError | null>(null)
  const nextId = useRef(0)
  const conversation = useRef('')
  const question = useRef('')
  const request = useRef<AbortController | null>(null) // also the guard against double submits

  const add = useCallback((role: ChatMessage['role'], text: string) => {
    const id = nextId.current++
    setMessages((m) => [...m, { id, role, text }])
  }, [])

  const cancel = useCallback(() => {
    request.current?.abort()
    request.current = null
    setPending(false)
  }, [])

  const ask = async () => {
    const controller = new AbortController()
    request.current = controller
    setError(null)
    setPending(true)
    try {
      const answer = await api.askAssistant(
        { message: question.current, trip_id: tripId, route_id: routeId ?? '', conversation: conversation.current },
        controller.signal,
      )
      if (request.current !== controller) return
      conversation.current = answer.conversation
      if (answer.conversation_expired) add('notice', 'Earlier messages expired, so this answer does not use them.')
      add('assistant', answer.reply)
    } catch (err) {
      if (request.current !== controller) return
      setError({
        message: err instanceof Error ? err.message : 'Something went wrong.',
        retryable: !(err instanceof ApiError && FINAL_CODES.has(err.code)),
      })
    }
    request.current = null
    setPending(false)
  }

  const send = (text: string) => {
    const trimmed = text.trim()
    if (!trimmed || request.current) return
    question.current = trimmed
    add('user', trimmed)
    void ask()
  }

  const retry = () => {
    if (question.current && !request.current) void ask()
  }

  const clear = () => {
    cancel()
    setMessages([])
    setError(null)
    conversation.current = ''
    question.current = ''
  }

  // Another trip means other facts: drop the old context and say so in the transcript.
  const shownTrip = useRef(tripId)
  useEffect(() => {
    if (shownTrip.current === tripId) return
    shownTrip.current = tripId
    conversation.current = ''
    setError(request.current ? { message: 'The trip changed before the answer arrived.', retryable: true } : null)
    cancel()
    const id = nextId.current++
    const text = tripId ? `Now discussing: ${tripName ?? 'new trip'}` : 'No trip is open'
    setMessages((m) => (m.length ? [...m, { id, role: 'notice', text }] : m))
  }, [tripId, tripName, cancel])

  useEffect(() => cancel, [cancel])

  return { messages, pending, error, send, retry, clear }
}

export type AssistantChat = ReturnType<typeof useAssistantChat>
