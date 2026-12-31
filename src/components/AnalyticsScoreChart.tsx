type ChartPoint = {
  label: string
  value: number
}

export function AnalyticsScoreChart({
  points,
  min,
  max,
}: {
  points: ChartPoint[]
  min: number
  max: number
}) {
  const width = 560
  const height = 220
  const padX = 36
  const padY = 24
  const innerW = width - padX * 2
  const innerH = height - padY * 2
  const span = Math.max(1, max - min)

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

  if (!points.length) {
    return (
      <p className="mt-6 text-sm text-[#7a6e66]">
        Score history appears after at least one confirmed score.
      </p>
    )
  }

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="mt-4 h-56 w-full"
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
        <g key={`${point.label}-${point.value}-${point.x}`}>
          <circle cx={point.x} cy={point.y} r="4.5" fill="#5f7f6a" />
          <text
            x={point.x}
            y={point.y - 10}
            textAnchor="middle"
            className="fill-[#2c2825]"
            fontSize="11"
            fontWeight="600"
          >
            {point.value}
          </text>
          <text
            x={point.x}
            y={height - 4}
            textAnchor="middle"
            className="fill-[#9a8b7e]"
            fontSize="11"
          >
            {point.label}
          </text>
        </g>
      ))}
    </svg>
  )
}
