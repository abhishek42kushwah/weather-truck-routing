import { Suspense, lazy, useEffect, useRef, useState } from 'react'
import type { TripAnalysis } from '../../api/types'
import { useAssistantChat } from './useAssistantChat'

// Loaded on first use: the Markdown renderer isn't needed to plan a trip.
const AssistantPanel = lazy(() => import('./AssistantPanel').then((m) => ({ default: m.AssistantPanel })))

const placeName = (label: string) => label.split(',')[0]

interface Props {
  analysis: TripAnalysis | undefined
  routeId: string | null
}

export function RouteSafeAssistant({ analysis, routeId }: Props) {
  const [open, setOpen] = useState(false)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const wasOpen = useRef(false)
  const tripName = analysis
    ? `${placeName(analysis.request.origin.label)} → ${placeName(analysis.request.destination.label)}`
    : null
  // Kept here rather than in the panel, so closing the window doesn't lose the conversation.
  const chat = useAssistantChat(analysis?.id ?? null, tripName, routeId)

  useEffect(() => {
    if (wasOpen.current && !open) buttonRef.current?.focus()
    wasOpen.current = open
  }, [open])

  if (open) {
    return (
      <Suspense fallback={null}>
        <AssistantPanel
          chat={chat}
          tripName={tripName}
          routeCount={analysis?.routes.length ?? 0}
          onClose={() => setOpen(false)}
        />
      </Suspense>
    )
  }
  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={() => setOpen(true)}
      aria-label="Open RouteSafe Assistant"
      title="RouteSafe Assistant"
      // Raised above the map's attribution line, which must stay readable.
      className="fixed right-4 bottom-8 z-[1200] flex h-14 w-14 items-center justify-center rounded-full bg-brand-600 text-white shadow-lg ring-2 ring-white transition hover:bg-brand-700 focus:outline-none focus-visible:ring-4 focus-visible:ring-brand-500"
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6">
        <path d="M20 11.5a7.5 7.5 0 0 1-11 6.6L4 19.5l1.4-4.6A7.5 7.5 0 1 1 20 11.5Z" />
        <path d="M9 11.5h.01M12.5 11.5h.01M16 11.5h.01" />
      </svg>
    </button>
  )
}
