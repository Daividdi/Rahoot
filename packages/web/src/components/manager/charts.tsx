import { useId } from "react"
import { ChartCard } from "./ui"
import styles from "./ui.module.css"

type ActivityDay = {
  day: string
  players: number
  participations: number
  sessions: number
  correct: number
  total: number
}

type ActivityBar = {
  label: string
  players: number
  participations: number
  quizzes: number
  correct: number
  wrong: number
  total: number
  acc: number
}

type EngagementWeek = { week: string; active: number; retention: number | null }

export function groupActivity(
  days: readonly ActivityDay[],
  filter: "all" | "month" | "week",
  from: string | null,
  periodLabel: string,
) {
  const mkBar = (label: string, rows: readonly ActivityDay[]): ActivityBar => {
    const correct = rows.reduce((sum, row) => sum + (row.correct || 0), 0)
    const total = rows.reduce((sum, row) => sum + (row.total || 0), 0)


return {
      label,
      players: rows.reduce((sum, row) => sum + (row.players || 0), 0),
      participations: rows.reduce((sum, row) => sum + (row.participations || 0), 0),
      quizzes: rows.reduce((sum, row) => sum + (row.sessions || 0), 0),
      correct,
      wrong: total - correct,
      total,
      acc: total > 0 ? Math.round(correct / total * 100) : 0,
    }
  }

  if (filter === "week") {
    const start = from ? new Date(from) : new Date()
    const bars = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((name, index) => {
      const date = new Date(start)
      date.setDate(date.getDate() + index)
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`


return mkBar(name, days.filter(row => row.day === key))
    })


return { bars, subtitle: `Activity by weekday · ${periodLabel}` }
  }

  if (filter === "month") {
    const bars = [1, 2, 3, 4, 5].map(week => mkBar(`Wk ${week}`, days.filter(row => {
      const dayOfMonth = Number((row.day || "").slice(8, 10))


return Math.floor((dayOfMonth - 1) / 7) + 1 === week
    }))).filter((bar, index) => index < 4 || bar.total > 0)


return { bars, subtitle: `Weekly breakdown · ${periodLabel}` }
  }

  const names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
  const months = [...new Set(days.map(row => (row.day || "").slice(0, 7)))].sort()
  const bars = months.map(month => mkBar(
    `${names[Number(month.slice(5, 7)) - 1]} ${month.slice(2, 4)}`,
    days.filter(row => (row.day || "").startsWith(month)),
  ))


return { bars, subtitle: `Monthly activity · ${bars.length} month${bars.length !== 1 ? "s" : ""}` }
}

function BarGradient({ id }: { id: string }) {
  return (
    <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stopColor="#009edf" />
      <stop offset="100%" stopColor="#007ab8" />
    </linearGradient>
  )
}

function PlotGrid({ width, padding, top, height }: { width: number; padding: number; top: number; height: number }) {
  return [0.25, 0.5, 0.75, 1].map(fraction => {
    const y = top + (1 - fraction) * height


return <line key={fraction} x1={padding} y1={y} x2={width - padding} y2={y} stroke="#dfe7ee" strokeDasharray="4 4" />
  })
}

export function AccuracyBar({ value, detail }: { value: number; detail?: string }) {
  const gradient = useId()


return (
    <svg
      viewBox="0 0 100 10"
      preserveAspectRatio="none"
      className="h-2.5 w-full"
      role="img"
      aria-label={detail ?? `${value}% accuracy`}
    >
      <title>{detail ?? `${value}% accuracy`}</title>
      <defs><BarGradient id={gradient} /></defs>
      <rect width="100" height="10" rx="6" fill="#edf3f8" />
      <rect
        width={value}
        height="10"
        rx="6"
        fill={value < 50 ? "#e21b3c" : `url(#${gradient})`}
        className={styles.horizontalBar}
      />
    </svg>
  )
}

export function ActivityAccuracyChart({
  bars,
  subtitle,
  compact,
}: {
  bars: ActivityBar[]
  subtitle: string
  compact: boolean
}) {
  const gradient = useId()
  const width = 600; const height = 220; const padding = 40; const top = 24; const bottom = 36
  const gap = compact && bars.length > 8 ? 3 : 6
  const chartHeight = height - top - bottom
  const slot = bars.length > 0 ? (width - 2 * padding) / bars.length : 40
  const barWidth = Math.max(slot - gap, 4)
  const baseline = height - bottom
  const maxTotal = Math.max(...bars.map(bar => bar.total), 1)
  const points = bars.flatMap((bar, index) => bar.total > 0 ? [{
    ...bar,
    x: padding + index * slot + (gap + barWidth) / 2,
    y: top + (1 - bar.acc / 100) * chartHeight,
  }] : [])
  const path = points.map(({ x, y }, index) => `${index === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ")

  return (
    <ChartCard
      title="Activity & Accuracy Trend"
      description={subtitle}
      aside={
        <div className="flex items-center gap-4 text-xs text-[#5d7182]">
          <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-[#009edf]" />Correct</span>
          <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-[#e21b3c]" />Wrong</span>
          <span className="flex items-center gap-1.5"><span className="w-5 border-t-2 border-dashed border-[#d89e00]" />Accuracy %</span>
        </div>
      }
    >
      {points.length === 0 ? (
        <p className="grid h-36 place-items-center text-sm text-[#5d7182]">No activity in this period</p>
      ) : (
        <svg viewBox={`0 0 ${width} ${height}`} className="h-[220px] w-full" role="group" aria-label="Activity and accuracy by period">
          <defs><BarGradient id={gradient} /></defs>
          <PlotGrid width={width} padding={padding} top={top} height={chartHeight} />
          {bars.map((bar, index) => {
            const x = padding + index * slot + gap / 2
            const hasData = bar.total > 0
            const totalHeight = hasData ? Math.max(bar.total / maxTotal * chartHeight, 3) : 0
            const correctHeight = hasData ? bar.correct / bar.total * totalHeight : 0
            const y = baseline - totalHeight
            const clip = `${gradient}-bar-${index}`
            const label = `${bar.label}: ${bar.players} players · ${bar.quizzes} sessions · ${bar.correct} correct · ${bar.wrong} wrong · ${bar.acc}% accuracy`


return (
              <g key={bar.label} role={hasData ? "img" : undefined} aria-label={hasData ? label : undefined} tabIndex={hasData ? 0 : undefined}>
                <title>{label}</title>
                {hasData && (
                  <>
                    <clipPath id={clip}><rect x={x} y={y} width={barWidth} height={totalHeight} rx="6" /></clipPath>
                    <g className={styles.verticalBar} clipPath={`url(#${clip})`}>
                      <rect x={x} y={y} width={barWidth} height={totalHeight} fill="#e21b3c" />
                      <rect x={x} y={y} width={barWidth} height={correctHeight} fill={`url(#${gradient})`} />
                    </g>
                    {bar.players > 0 && <text x={x + barWidth / 2} y={y - 6} textAnchor="middle" fontSize="10" fill="#0c2233" fontWeight="600">{bar.players}</text>}
                  </>
                )}
                <text x={x + barWidth / 2} y={height - 8} textAnchor="middle" fontSize={bars.length > 10 ? 9 : 11} fill="#5d7182">{bar.label}</text>
              </g>
            )
          })}
          <g pointerEvents="none">
            {points.length > 1 && <path d={path} fill="none" stroke="#d89e00" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="5 3" />}
            {points.length > 1 && points.map(bar => {
              const color = bar.acc < 50 ? "#e21b3c" : "#a56700"


return (
                <g key={bar.label}>
                  <circle cx={bar.x} cy={bar.y} r="3.5" fill="white" stroke={color} strokeWidth="2" />
                  <text x={bar.x} y={bar.y - 8} textAnchor="middle" fontSize="9" fill={color} fontWeight="700">{bar.acc}%</text>
                </g>
              )
            })}
          </g>
        </svg>
      )}
    </ChartCard>
  )
}

export function EngagementChart({ weeks }: { weeks: EngagementWeek[] }) {
  const gradient = useId()
  const width = 600; const height = 200; const padding = 36; const top = 26; const bottom = 30
  const gap = weeks.length > 8 ? 4 : 8
  const chartHeight = height - top - bottom
  const slot = (width - 2 * padding) / weeks.length
  const barWidth = Math.max(slot - gap, 4)
  const maxActive = Math.max(...weeks.map(week => week.active), 1)
  const points = weeks.flatMap((week, index) => typeof week.retention !== "number" ? [] : [{
    week: week.week,
    retention: week.retention,
    x: padding + index * slot + (gap + barWidth) / 2,
    y: top + (1 - week.retention / 100) * chartHeight,
  }])
  const path = points.map(({ x, y }, index) => `${index === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ")

  return (
    <ChartCard
      title="Weekly Engagement"
      description="Active players per week · retention = % of previous week's players who came back"
      aside={
        <div className="flex items-center gap-4 text-xs text-[#5d7182]">
          <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-[#009edf]" />Active players</span>
          <span className="flex items-center gap-1.5"><span className="w-5 border-t-2 border-dashed border-[#17a34a]" />Retention %</span>
        </div>
      }
    >
      <svg viewBox={`0 0 ${width} ${height}`} className="h-[200px] w-full" role="group" aria-label="Weekly engagement">
        <defs><BarGradient id={gradient} /></defs>
        <PlotGrid width={width} padding={padding} top={top} height={chartHeight} />
        {weeks.map((week, index) => {
          const x = padding + index * slot + gap / 2
          const barHeight = Math.max(week.active / maxActive * chartHeight, week.active > 0 ? 3 : 0)
          const y = height - bottom - barHeight
          const label = `${week.week}: ${week.active} active${typeof week.retention === "number" ? ` · ${week.retention}% retention` : ""}`


return (
            <g key={week.week} role="img" aria-label={label} tabIndex={0}>
              <title>{label}</title>
              {barHeight > 0 && <rect x={x} y={y} width={barWidth} height={barHeight} rx="6" fill={`url(#${gradient})`} className={styles.verticalBar} />}
              {week.active > 0 && <text x={x + barWidth / 2} y={y - 5} textAnchor="middle" fontSize="10" fill="#0c2233" fontWeight="600">{week.active}</text>}
              <text x={x + barWidth / 2} y={height - 8} textAnchor="middle" fontSize={weeks.length > 10 ? 9 : 10} fill="#5d7182">W{(week.week || "").split("-W")[1] || week.week}</text>
            </g>
          )
        })}
        <g pointerEvents="none">
          {points.length >= 2 && <path d={path} fill="none" stroke="#17a34a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="5 3" />}
          {points.map(point => {
            const color = point.retention < 50 ? "#e21b3c" : "#17823c"


return (
              <g key={point.week}>
                <circle cx={point.x} cy={point.y} r="3.5" fill="white" stroke={color} strokeWidth="2" />
                <text x={point.x} y={point.y - 7} textAnchor="middle" fontSize="9" fill={color} fontWeight="700">{point.retention}%</text>
              </g>
            )
          })}
        </g>
      </svg>
    </ChartCard>
  )
}

export function AccuracyDonut({ correct, total }: { correct: number; total: number }) {
  const gradient = useId()
  const radius = 49
  const circumference = 2 * Math.PI * radius
  const correctArc = total > 0 ? correct / total * circumference : 0
  const incorrect = total - correct
  const accuracy = total > 0 ? Math.round(correct / total * 100) : 0


return (
    <ChartCard title="Accuracy Breakdown">
      {total === 0 ? (
        <p className="py-8 text-center text-sm text-[#5d7182]">No data yet</p>
      ) : (
        <div className="flex flex-col items-center gap-4">
          <svg width="120" height="120" viewBox="0 0 120 120" role="group" aria-label={`${accuracy}% accuracy`}>
            <defs><BarGradient id={gradient} /></defs>
            <g className={styles.donut}>
              <g transform="rotate(-90 60 60)">
                <circle cx="60" cy="60" r={radius} fill="none" stroke="#f5f8fb" strokeWidth="12" />
                {correct > 0 && (
                  <circle
                    cx="60" cy="60" r={radius} fill="none" stroke={`url(#${gradient})`} strokeWidth="12"
                    strokeDasharray={`${correctArc} ${circumference - correctArc}`} tabIndex={0} role="img"
                    aria-label={`${correct.toLocaleString()} correct`}
                  >
                    <title>{correct.toLocaleString()} correct</title>
                  </circle>
                )}
                {incorrect > 0 && (
                  <circle
                    cx="60" cy="60" r={radius} fill="none" stroke="#e21b3c" strokeWidth="12"
                    strokeDasharray={`${circumference - correctArc} ${correctArc}`} strokeDashoffset={-correctArc}
                    tabIndex={0} role="img" aria-label={`${incorrect.toLocaleString()} incorrect`}
                  >
                    <title>{incorrect.toLocaleString()} incorrect</title>
                  </circle>
                )}
              </g>
            </g>
            <text x="60" y="62" textAnchor="middle" fontSize="22" fontWeight="900" fill={accuracy < 50 ? "#e21b3c" : "#0c2233"}>{accuracy}%</text>
            <text x="60" y="77" textAnchor="middle" fontSize="9" fill="#5d7182">accuracy</text>
          </svg>
          <div className="flex flex-wrap justify-center gap-x-3 gap-y-1 text-xs font-bold tabular-nums">
            <span className="text-[#007ab8]">{correct.toLocaleString()} correct</span>
            <span className="text-[#e21b3c]">{incorrect.toLocaleString()} incorrect</span>
          </div>
        </div>
      )}
    </ChartCard>
  )
}
