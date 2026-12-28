import type { RiskLevel } from '../../api/types'
import { riskStyle } from '../../lib/risk'

interface Props {
  level: RiskLevel | null
  size?: 'sm' | 'md'
  unavailableLabel?: string
}

export function RiskBadge({ level, size = 'sm', unavailableLabel = 'No data' }: Props) {
  const style = riskStyle(level)
  const pad = size === 'sm' ? 'px-1.5 py-0.5 text-[11px]' : 'px-2 py-1 text-xs'
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md font-semibold ring-1 ring-inset ${pad} ${style.badge}`}
      data-risk={level ?? 'unavailable'}
    >
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: style.color }} aria-hidden />
      {level ?? unavailableLabel}
    </span>
  )
}
