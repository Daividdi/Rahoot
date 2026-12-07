import clsx from "clsx"
import { useId, useState } from "react"
import type { ReactNode } from "react"
import NotoEmoji from "@rahoot/web/components/NotoEmoji"
import { ChartCard, ManagerEmptyState } from "./ui"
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


// Modern chart kit: HTML layout (fonts never shrink with the plot), bars capped
// at 56px and centred, a soft palette, value pills, and a summary instead of a
// lone giant bar when there is only one period.
export const CHART = {
  correct: "#22b07d",
  correctTop: "#3fd19b",
  wrong: "#ff8a7a",
  wrongTop: "#ffb1a6",
  brand: "#009edf",
  brandTop: "#4cc3f0",
  accuracy: "#ffd60a",
  retention: "#22b07d",
  ink: "#0c2233",
  muted: "#5d7182",
  grid: "#e6edf3",
}

function ChartLegend({ emoji, color, children }: { emoji: string; color: string; children: ReactNode }) {
  return (
    <span className={styles.chartLegend}>
      <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ background: color }} />
      <NotoEmoji emoji={emoji} size={16} />
      {children}
    </span>
  )
}

function ChartTooltip({ id, x, title, children }: { id: string; x: number; title: string; children: ReactNode }) {
  return (
    <div id={id} role="tooltip" className={styles.chartTooltip}
      style={{ left: `clamp(7.5rem, ${x}%, calc(100% - 7.5rem))` }}>
      <p className="font-extrabold">{title}</p>
      <p className="font-semibold text-white/90">{children}</p>
    </div>
  )
}

function niceMax(value: number) {
  if (value <= 4) return 4
  const step = Math.pow(10, Math.floor(Math.log10(value)))
  const n = value / step
  const nice = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10
  return nice * step
}

type Segment = { value: number; color: string; top: string; label: string }
type Column = { key: string; label: string; aria: string; segments: Segment[]; pill?: string; line?: number | null; sub?: ReactNode; tooltip: ReactNode }

function ColumnPlot({ columns, lineColor, lineLabel, height = 240 }: {
  columns: Column[]; lineColor: string; lineLabel: string; height?: number
}) {
  const tooltipId = useId()
  const [active, setActive] = useState<number | null>(null)
  const totals = columns.map(c => c.segments.reduce((sum, seg) => sum + seg.value, 0))
  const max = niceMax(Math.max(...totals, 1))
  const ticks = [0, .25, .5, .75, 1].map(f => Math.round(max * f * 10) / 10)
  const linePoints = columns.flatMap((c, i) => typeof c.line === "number" ? [{ i, v: c.line }] : [])
  const xPct = (i: number) => ((i + .5) / columns.length) * 100
  // Room under the plot for the column label, plus a second row when columns carry a sub value.
  const labelArea = columns.some(c => c.sub != null) ? 60 : 28

  return (
    <div className="relative flex gap-3 pt-7">
      <div className="flex w-8 shrink-0 flex-col-reverse justify-between text-right text-xs font-semibold text-[#8aa0b0] tabular-nums" style={{ height, paddingBottom: labelArea }}>
        {ticks.map(t => <span key={t} className="-translate-y-1/2 leading-none">{t}</span>)}
      </div>
      <div className="relative min-w-0 flex-1">
        <div className="absolute inset-x-0 top-0" style={{ height: height - labelArea }} aria-hidden="true">
          {ticks.map((t, i) => (
            <div key={t} className="absolute inset-x-0 border-t" style={{ bottom: `${(i / (ticks.length - 1)) * 100}%`, borderColor: CHART.grid, borderStyle: i === 0 ? "solid" : "dashed" }} />
          ))}
        </div>
        <div className="relative flex" style={{ height }} role="group" aria-label={lineLabel}>
          {columns.map((c, i) => {
            const total = totals[i]
            const pct = (total / max) * 100
            return (
              <div key={c.key} tabIndex={0} role="img" aria-label={c.aria}
                aria-describedby={active === i ? tooltipId : undefined}
                onPointerEnter={() => setActive(i)} onPointerLeave={() => setActive(null)}
                onFocus={() => setActive(i)} onBlur={() => setActive(null)}
                className="group relative flex min-w-0 flex-1 flex-col items-center outline-none">
                <div className="relative flex w-full flex-1 items-end justify-center rounded-xl transition-colors group-hover:bg-[#009edf0d] group-focus-visible:bg-[#009edf14]" style={{ marginBottom: 0 }}>
                  {total > 0 && (
                    <div className={clsx(styles.columnBar, "relative flex w-[56%] max-w-14 min-w-3 flex-col-reverse overflow-hidden rounded-t-[10px] rounded-b-[4px]")}
                      style={{ height: `${Math.max(pct, 2)}%`, animationDelay: `${i * 40}ms` }}>
                      {c.segments.map(seg => seg.value > 0 && (
                        <div key={seg.label} style={{ height: `${(seg.value / total) * 100}%`, background: `linear-gradient(180deg, ${seg.top}, ${seg.color})` }} />
                      ))}
                    </div>
                  )}
                  {total > 0 && c.pill && (
                    <span className="absolute left-1/2 -translate-x-1/2 -translate-y-full rounded-full bg-white px-2 py-0.5 text-[13px] font-extrabold text-[#0c2233] tabular-nums shadow-[0_0_0_1px_#dfe7ee,0_2px_6px_rgba(12,34,51,.08)]"
                      style={{ bottom: `calc(${Math.max(pct, 2)}% + 6px)` }}>{c.pill}</span>
                  )}
                </div>
                <span className="mt-2 h-5 truncate text-xs font-semibold text-[#5d7182]">{c.label}</span>
                {c.sub != null && <span className="mt-1.5 flex h-6 items-center">{c.sub}</span>}
              </div>
            )
          })}
        </div>
        {linePoints.length > 0 && (
          <div className="pointer-events-none absolute inset-x-0 top-0" style={{ height: height - labelArea }} aria-hidden="true">
            {linePoints.length > 1 && (
              <svg className="absolute inset-0 size-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none">
                <polyline fill="none" stroke={lineColor} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke"
                  points={linePoints.map(p => `${xPct(p.i)},${100 - p.v}`).join(" ")} />
              </svg>
            )}
            {linePoints.map(p => (
              <span key={p.i} className="absolute flex flex-col items-center" style={{ left: `${xPct(p.i)}%`, top: `${100 - p.v}%`, transform: "translate(-50%, calc(-100% + 6px))" }}>
                <span className="mb-1 rounded-full bg-[#0c2233] px-2 py-0.5 text-xs font-extrabold tabular-nums" style={{ color: lineColor }}>{p.v}%</span>
                <span className="size-3 rounded-full border-[3px] bg-white" style={{ borderColor: lineColor }} />
              </span>
            ))}
          </div>
        )}
        {active !== null && columns[active] && (
          <ChartTooltip id={tooltipId} x={xPct(active)} title={columns[active].label}>{columns[active].tooltip}</ChartTooltip>
        )}
      </div>
    </div>
  )
}

function SummaryStat({ emoji, label, value, tone }: { emoji: string; label: string; value: ReactNode; tone: string }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-[#f5f8fb] px-4 py-3.5">
      <span className="grid size-11 shrink-0 place-items-center rounded-xl" style={{ background: tone }}>
        <NotoEmoji emoji={emoji} size={26} />
      </span>
      <div className="min-w-0">
        <p className="text-[22px] leading-none font-black text-[#0c2233] tabular-nums">{value}</p>
        <p className="mt-1 text-xs font-bold tracking-wide text-[#5d7182] uppercase">{label}</p>
      </div>
    </div>
  )
}

function SplitBar({ correct, wrong }: { correct: number; wrong: number }) {
  const total = Math.max(correct + wrong, 1)
  return (
    <div>
      <div className="flex h-4 overflow-hidden rounded-full bg-[#eef3f7]">
        <div className={styles.rowBar} style={{ width: `${(correct / total) * 100}%`, background: `linear-gradient(90deg, ${CHART.correct}, ${CHART.correctTop})` }} />
        <div style={{ width: `${(wrong / total) * 100}%`, background: `linear-gradient(90deg, ${CHART.wrongTop}, ${CHART.wrong})` }} />
      </div>
      <div className="mt-2 flex justify-between text-xs font-bold text-[#5d7182] tabular-nums">
        <span style={{ color: "#138a5e" }}>{correct.toLocaleString()} right</span>
        <span style={{ color: "#d6503f" }}>{wrong.toLocaleString()} wrong</span>
      </div>
    </div>
  )
}

export function AccuracyBar({ value, detail }: { value: number; detail?: string }) {
  const v = Math.min(100, Math.max(0, value))
  const low = v < 50
  return (
    <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#eef3f7]" role="img" aria-label={detail ?? `${value}% accuracy`} title={detail ?? `${value}% accuracy`}>
      <div className={clsx(styles.rowBar, "h-full rounded-full")}
        style={{ width: `${v}%`, background: low ? `linear-gradient(90deg, ${CHART.wrongTop}, ${CHART.wrong})` : `linear-gradient(90deg, ${CHART.brand}, ${CHART.brandTop})` }} />
    </div>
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
  void compact
  const withData = bars.filter(bar => bar.total > 0)
  const single = withData.length === 1 ? withData[0] : null

  return (
    <ChartCard
      title="Activity & Accuracy Trend"
      description={subtitle}
      aside={
        <div className="flex flex-wrap items-center gap-1.5">
          <ChartLegend emoji="✅" color={CHART.correct}>Correct</ChartLegend>
          <ChartLegend emoji="💪" color={CHART.wrong}>Wrong</ChartLegend>
          <ChartLegend emoji="🎯" color={CHART.accuracy}>Accuracy</ChartLegend>
        </div>
      }
    >
      {withData.length === 0 ? (
        <ManagerEmptyState emoji="📊" title="No activity in this period" detail="Try a wider date range to see the trend." />
      ) : single ? (
        <div className="grid gap-5 lg:grid-cols-[1.1fr_1fr] lg:items-center">
          <div className="grid grid-cols-2 gap-3">
            <SummaryStat emoji="👋" label="Players" value={single.players.toLocaleString()} tone="#e6f5fc" />
            <SummaryStat emoji="🎉" label="Sessions" value={single.quizzes.toLocaleString()} tone="#fff6cc" />
            <SummaryStat emoji="✅" label="Right answers" value={single.correct.toLocaleString()} tone="#e3f7ee" />
            <SummaryStat emoji="🎯" label="Accuracy" value={`${single.acc}%`} tone="#fff6cc" />
          </div>
          <div className="rounded-2xl border border-[#e6edf3] p-5">
            <p className="text-sm font-extrabold text-[#0c2233]">{single.label}: only one period so far</p>
            <p className="mt-1 mb-4 text-[13px] font-medium text-[#5d7182]">The trend line appears once a second {/weekday|daily/i.test(subtitle) ? "day" : /weekly/i.test(subtitle) ? "week" : "month"} has answers.</p>
            <SplitBar correct={single.correct} wrong={single.wrong} />
          </div>
        </div>
      ) : (
        <ColumnPlot
          lineColor={CHART.accuracy}
          lineLabel="Activity and accuracy by period"
          columns={bars.map(bar => ({
            key: bar.label,
            label: bar.label,
            aria: bar.total > 0
              ? `${bar.label}: ${bar.players} players, ${bar.quizzes} sessions, ${bar.correct} correct, ${bar.wrong} wrong, ${bar.acc}% accuracy`
              : `${bar.label}: no answers recorded`,
            pill: bar.total > 0 ? bar.total.toLocaleString() : undefined,
            line: bar.total > 0 ? bar.acc : null,
            segments: [
              { value: bar.correct, color: CHART.correct, top: CHART.correctTop, label: "correct" },
              { value: bar.wrong, color: CHART.wrong, top: CHART.wrongTop, label: "wrong" },
            ],
            tooltip: bar.total > 0 ? <>
              {bar.players} {bar.players === 1 ? "player" : "players"} · {bar.quizzes} {bar.quizzes === 1 ? "session" : "sessions"}<br />
              {bar.correct} right · {bar.wrong} wrong · {bar.acc}% accuracy
            </> : "No answers recorded.",
          }))}
        />
      )}
    </ChartCard>
  )
}

export function EngagementChart({ weeks }: { weeks: EngagementWeek[] }) {
  return (
    <ChartCard
      title="Weekly Engagement"
      description="Who played each week, and how many came back."
      aside={
        <div className="flex flex-wrap items-center gap-1.5">
          <ChartLegend emoji="👋" color={CHART.brand}>Active players</ChartLegend>
          <ChartLegend emoji="🔥" color={CHART.retention}>Came back</ChartLegend>
        </div>
      }
    >
      <ColumnPlot
        lineColor={CHART.retention}
        lineLabel="Weekly engagement"
        height={250}
        columns={weeks.map(week => ({
          key: week.week,
          label: `W${(week.week || "").split("-W")[1] || week.week}`,
          aria: `${week.week}: ${week.active} active players${typeof week.retention === "number" ? `, ${week.retention}% came back` : ""}`,
          pill: week.active > 0 ? week.active.toLocaleString() : undefined,
          sub: typeof week.retention === "number"
            ? <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-extrabold tabular-nums"
                style={{ background: "#22b07d1f", color: "#138a5e" }}>🔥 {week.retention}%</span>
            : <span className="text-xs font-semibold text-[#9fb1bf]">first week</span>,
          segments: [{ value: week.active, color: CHART.brand, top: CHART.brandTop, label: "active" }],
          tooltip: <>
            {week.active.toLocaleString()} active {week.active === 1 ? "player" : "players"}<br />
            {week.retention == null ? "No previous week to compare." : `${week.retention}% of last week's players came back`}
          </>,
        }))}
      />
    </ChartCard>
  )
}

export function AccuracyDonut({ correct, total }: { correct: number; total: number }) {
  const gradient = useId()
  const size = 176
  const stroke = 20
  const radius = (size - stroke) / 2
  const circumference = 2 * Math.PI * radius
  const incorrect = total - correct
  const accuracy = total > 0 ? Math.round(correct / total * 100) : 0
  const gap = correct > 0 && incorrect > 0 ? 10 : 0
  const correctLen = total > 0 ? Math.max(correct / total * circumference - gap, 0) : 0
  const wrongLen = total > 0 ? Math.max(incorrect / total * circumference - gap, 0) : 0
  const mood = accuracy >= 80 ? "🔥" : accuracy >= 60 ? "😎" : accuracy >= 40 ? "💪" : "🤔"

  return (
    <ChartCard title="Accuracy Breakdown" description="Every answer in the selected period.">
      {total === 0 ? (
        <ManagerEmptyState emoji="🎯" title="No answers yet" detail="Play a quiz to see how the answers went." />
      ) : (
        <div className="flex flex-col items-center gap-5">
          <div className="relative" style={{ width: size, height: size }}>
            <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className={styles.donut} role="group" aria-label={`${accuracy}% accuracy`}>
              <defs>
                <linearGradient id={gradient} x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor={CHART.correctTop} /><stop offset="100%" stopColor={CHART.correct} />
                </linearGradient>
              </defs>
              <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
                <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="#eef3f7" strokeWidth={stroke} />
                {correctLen > 0 && (
                  <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={`url(#${gradient})`} strokeWidth={stroke} strokeLinecap="round"
                    strokeDasharray={`${correctLen} ${circumference}`} strokeDashoffset={-gap / 2} role="img" aria-label={`${correct.toLocaleString()} correct`}>
                    <title>{correct.toLocaleString()} correct</title>
                  </circle>
                )}
                {wrongLen > 0 && (
                  <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={CHART.wrong} strokeWidth={stroke} strokeLinecap="round"
                    strokeDasharray={`${wrongLen} ${circumference}`} strokeDashoffset={-(correctLen + gap * 1.5)} role="img" aria-label={`${incorrect.toLocaleString()} incorrect`}>
                    <title>{incorrect.toLocaleString()} incorrect</title>
                  </circle>
                )}
              </g>
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <NotoEmoji emoji={mood} size={26} />
              <span className="mt-1 text-[34px] leading-none font-black tracking-tight text-[#0c2233] tabular-nums">{accuracy}%</span>
              <span className="mt-1 text-xs font-bold tracking-wide text-[#5d7182] uppercase">accuracy</span>
            </div>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <ChartLegend emoji="✅" color={CHART.correct}>{correct.toLocaleString()} correct</ChartLegend>
            <ChartLegend emoji="💪" color={CHART.wrong}>{incorrect.toLocaleString()} wrong</ChartLegend>
          </div>
        </div>
      )}
    </ChartCard>
  )
}
