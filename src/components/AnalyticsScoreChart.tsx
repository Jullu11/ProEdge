import { useState } from 'react'

export type ChartPoint = {
  id: string
  label: string
  dateLabel: string
  name: string
  value: number
  change: number | null
  reportId: string | null
}

export function AnalyticsScoreChart({
  points,
  min,
  max,
  target,
  emptyLabel = 'Score history appears after at least one confirmed score.',
  onPointClick,
}: {
  points: ChartPoint[]
  min: number
  max: number
  target?: number | null
  emptyLabel?: string
  onPointClick?: (point: ChartPoint) => void
}) {
  const width = 560
  const height = 240
  const padX = 36
  const padY = 28
  const innerW = width - padX * 2
  const innerH = height - padY * 2
  const span = Math.max(1, max - min)
  const [activeId, setActiveId] = useState<string | null>(null)

  const coords = points.map((point, index) => {
    const x =
      points.length === 1
        ? padX + innerW / 2
        : padX + (index / (points.length - 1)) * innerW
    const y = padY + ((max - point.value) / span) * innerH
    return { ...point, x, y }
  })

  const line = coords.map((point) => `${point.x},${point.y}`).join(' ')
  const area =
    coords.length > 0
      ? `${padX},${padY + innerH} ${line} ${coords[coords.length - 1].x},${padY + innerH}`
      : ''
  const ticks = [max, Math.round((max + min) / 2), min]
  const targetY =
    target != null && target >= min && target <= max
      ? padY + ((max - target) / span) * innerH
      : null
  const active = coords.find((point) => point.id === activeId) ?? null

  if (!points.length) {
    return (
      <p className="mt-6 text-sm text-[#7a6e66]">{emptyLabel}</p>
    )
  }

  return (
    <div className="relative mt-4">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-56 w-full sm:h-64"
        role="img"
        aria-label="Score history chart"
      >
        {ticks.map((tick) => {
          const y = padY + ((max - tick) / span) * innerH
          return (
            <g key={tick}>
              <line
                x1={padX}
                x2={width - padX}
                y1={y}
                y2={y}
                stroke="#e8dfd4"
                strokeDasharray="4 4"
              />
              <text x={4} y={y + 4} className="fill-[#9a8b7e]" fontSize="11">
                {tick}
              </text>
            </g>
          )
        })}
        {targetY != null ? (
          <g>
            <line
              x1={padX}
              x2={width - padX}
              y1={targetY}
              y2={targetY}
              stroke="#2f5d4e"
              strokeDasharray="6 4"
              strokeWidth="1.5"
            />
            <text x={width - padX} y={targetY - 6} textAnchor="end" className="fill-[#2f5d4e]" fontSize="10">
              Target {target}
            </text>
          </g>
        ) : null}
        {coords.length > 1 && area ? (
          <polygon points={area} fill="rgba(95,127,106,0.14)" />
        ) : null}
        {coords.length > 1 ? (
          <polyline
            points={line}
            fill="none"
            stroke="#5f7f6a"
            strokeWidth="3"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        ) : null}
        {coords.map((point) => (
          <g
            key={point.id}
            className={point.reportId ? 'cursor-pointer' : undefined}
            onMouseOver={() => setActiveId(point.id)}
            onMouseOut={() => setActiveId((current) => (current === point.id ? null : current))}
            onFocus={() => setActiveId(point.id)}
            onBlur={() => setActiveId((current) => (current === point.id ? null : current))}
            onClick={() => onPointClick?.(point)}
          >
            <circle
              cx={point.x}
              cy={point.y}
              r="8"
              fill="#5f7f6a"
              tabIndex={0}
              role="button"
              aria-label={`${point.name}, ${point.dateLabel}, ${point.value}`}
            />
            <text
              x={point.x}
              y={point.y - 12}
              textAnchor="middle"
              className="fill-[#2c2825]"
              fontSize="11"
              fontWeight="600"
            >
              {point.value}
            </text>
            <text
              x={point.x}
              y={height - 6}
              textAnchor="middle"
              className="fill-[#9a8b7e]"
              fontSize="11"
            >
              {point.label}
            </text>
          </g>
        ))}
      </svg>
      {active ? (
        <div className="pointer-events-none absolute left-3 top-3 max-w-[16rem] rounded-xl border border-[#e8dfd4] bg-white/95 px-3 py-2 text-xs text-[#2c2825] shadow-sm">
          <p className="font-semibold">{active.name}</p>
          <p className="mt-1 text-[#7a6e66]">{active.dateLabel}</p>
          <p className="mt-1">
            Score {active.value}
            {active.change == null
              ? ''
              : ` · ${active.change > 0 ? '+' : ''}${active.change} from previous`}
          </p>
        </div>
      ) : null}
    </div>
  )
}
