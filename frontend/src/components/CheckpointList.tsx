import { useEffect, useRef } from 'react'
import type { RouteOption } from '../api/types'
import { formatMiles, formatTime } from '../lib/format'
import { useTripStore } from '../store/tripStore'
import { RiskBadge } from './ui/RiskBadge'

export function CheckpointList({ route, timeZone }: { route: RouteOption; timeZone: string }) {
  const selected = useTripStore((s) => s.selectedCheckpoint)
  const selectCheckpoint = useTripStore((s) => s.selectCheckpoint)
  const listRef = useRef<HTMLOListElement>(null)
  const selectedIndex = selected?.routeId === route.id ? selected.index : null

  // Bring a checkpoint picked on the map into view in the list.
  useEffect(() => {
    if (selectedIndex === null) return
    listRef.current?.querySelector(`[data-index="${selectedIndex}"]`)?.scrollIntoView?.({ block: 'nearest' })
  }, [selectedIndex])

  return (
    <section aria-label={`Checkpoints for ${route.name}`}>
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
        {route.name} checkpoints ({route.checkpoint_count})
      </h3>
      <ol ref={listRef} className="max-h-80 divide-y divide-slate-100 overflow-auto rounded-xl border border-slate-200 bg-white">
        {route.checkpoints.map((cp) => {
          const isSelected = selectedIndex === cp.index
          return (
            <li key={cp.index} data-index={cp.index}>
              <button
                type="button"
                aria-current={isSelected}
                onClick={() => selectCheckpoint({ routeId: route.id, index: cp.index })}
                className={`grid w-full grid-cols-[2.5rem_1fr_auto] items-center gap-2 px-3 py-1.5 text-left text-xs transition hover:bg-slate-50 ${
                  isSelected ? 'bg-brand-50' : ''
                }`}
              >
                <span className="font-mono text-slate-400">#{cp.index}</span>
                <span className="text-slate-700">
                  <span className="font-semibold">{formatMiles(cp.distance_mi)}</span>
                  <span className="text-slate-400"> · </span>
                  {formatTime(cp.eta_utc, timeZone)}
                </span>
                <RiskBadge level={cp.risk?.overall ?? null} />
              </button>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
