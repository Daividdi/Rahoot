import clsx from "clsx"
import { motion, LayoutGroup, useReducedMotion } from "motion/react"
import { useId } from "react"
import type { ComponentPropsWithoutRef, CSSProperties, ReactNode } from "react"
import styles from "./ui.module.css"

export function KpiCard({
  label,
  value,
  detail,
  icon,
  delta,
  series,
}: {
  label: string
  value: ReactNode
  detail?: ReactNode
  icon?: ReactNode
  delta?: { value: number; unit?: string; comparedWith: string }
  series?: readonly number[]
}) {
  const points = series?.slice(-12) ?? []
  const max = Math.max(...points, 1)


return (
    <div className={clsx(styles.card, "flex min-w-0 flex-col gap-2 p-5")}>
      <div className="flex min-h-7 items-center justify-between gap-2">
        <span className="text-[11px] leading-tight font-extrabold tracking-[.1em] text-[#5d7182] uppercase">{label}</span>
        {icon}
      </div>
      <div className="text-[40px] leading-none font-black tracking-[-.04em] text-[#0c2233] tabular-nums">{value}</div>
      {detail && <div className="text-xs leading-5 font-semibold text-[#5d7182]">{detail}</div>}
      {delta && (
        <span
          className={clsx(
            "w-fit rounded-full px-2 py-0.5 text-[11px] font-extrabold tabular-nums",
            {
              "bg-[#eaf8ef] text-[#17a34a]": delta.value > 0,
              "bg-[#fce8ed] text-[#e21b3c]": delta.value < 0,
              "bg-[#f5f8fb] text-[#5d7182]": delta.value === 0,
            },
          )}
          title={delta.comparedWith}
        >
          {delta.value > 0 ? "+" : ""}{delta.value}{delta.unit ?? ""} {delta.comparedWith}
        </span>
      )}
      {points.length > 0 && (
        <div className="mt-auto flex h-8 items-end gap-1 pt-1" aria-hidden="true">
          {points.map((point, index) => (
            <span
              key={index}
              className={clsx("max-w-4 min-w-0 flex-1 rounded-t-sm", index === points.length - 1 ? "bg-[#009edf]" : "bg-[#bfe6f7]")}
              style={{ height: `${Math.max(6, point / max * 100)}%` }}
            />
          ))}
        </div>
      )}
    </div>
  )
}

export function ChartCard({
  title,
  description,
  aside,
  className,
  children,
}: {
  title: ReactNode
  description?: ReactNode
  aside?: ReactNode
  className?: string
  children: ReactNode
}) {
  return (
    <section className={clsx(styles.card, "min-w-0 p-5", className)}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div>
          <h3 className="text-base font-extrabold text-[#0c2233]">{title}</h3>
          {description && <p className="mt-1 text-xs text-[#5d7182]">{description}</p>}
        </div>
        {aside}
      </div>
      {children}
    </section>
  )
}

export function DataTable({ className, ...props }: ComponentPropsWithoutRef<"div">) {
  return <div {...props} className={clsx("card-pop", styles.card, styles.table, className)} />
}

export function DataTableHeader({ className, ...props }: ComponentPropsWithoutRef<"div">) {
  return <div {...props} className={clsx(styles.tableHeader, className)} />
}

export function DataTableRow({ className, ...props }: ComponentPropsWithoutRef<"div">) {
  return <div {...props} className={clsx(styles.tableRow, className)} />
}

const managerSpring = { type: "spring", stiffness: 470, damping: 33 } as const

export function SegmentedControl<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: readonly { id: T; label: string }[]
  value: T
  onChange: (value: T) => void
}) {
  const id = useId()
  const reducedMotion = useReducedMotion()
  return (
    <LayoutGroup id={id}>
      <div className={styles.segmented} role="group" aria-label={label}>
        {options.map(option => (
          <button
            type="button"
            key={option.id}
            aria-pressed={option.id === value}
            onClick={() => onChange(option.id)}
            className={styles.segment}
          >
            {option.id === value && (
              <motion.span
                aria-hidden="true"
                className={styles.segmentThumb}
                layoutId={reducedMotion ? undefined : "segment-thumb"}
                transition={managerSpring}
              />
            )}
            {option.label}
          </button>
        ))}
      </div>
    </LayoutGroup>
  )
}

const avatarColors = [
  ["#d9f3ff", "#005285"],
  ["#fff0ae", "#6d4d00"],
  ["#e2f5d8", "#286015"],
  ["#fde1eb", "#922142"],
  ["#eae5ff", "#4d3692"],
]

export function InitialsAvatar({ name }: { name: string }) {
  const words = name.trim().split(/\s+/)
  const first = Array.from(words[0] || "")[0] || "?"
  const last = words.length > 1 ? Array.from(words[words.length - 1])[0] || "" : ""
  const colorIndex = Array.from(name).reduce((sum, char) => sum + (char.codePointAt(0) ?? 0), 0) % avatarColors.length
  const [bg, ink] = avatarColors[colorIndex]
  return (
    <span aria-hidden="true" className={styles.avatar} style={{ "--avatar-bg": bg, "--avatar-ink": ink } as CSSProperties}>
      {`${first}${last}`.toUpperCase()}
    </span>
  )
}

export function RankMedal({ rank }: { rank: number }) {
  const medal = ["🥇", "🥈", "🥉"][rank - 1]
  return medal ? <span aria-label={`Rank ${rank}`} role="img" className="text-base">{medal}</span> : <span>{rank}</span>
}

export function ProgressPill({ value, track = true }: { value: number; track?: boolean }) {
  const [bg, ink] = value >= 70 ? ["#e2f5d8", "#286015"] : value >= 50 ? ["#d9f3ff", "#005285"]
    : value >= 35 ? ["#fff0ae", "#6d4d00"] : ["#fde1eb", "#922142"]
  return (
    <span className={styles.progressPill} style={{ "--progress-bg": bg, "--progress-ink": ink } as CSSProperties}>
      {track && <span className={styles.progressTrack} aria-hidden="true">
        <span style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
      </span>}
      {value}%
    </span>
  )
}

export function ManagerEmptyState({ emoji, title, detail }: { emoji: string; title: string; detail?: string }) {
  const reducedMotion = useReducedMotion()
  return (
    <div className="mx-auto max-w-sm px-4 py-7 text-center">
      <motion.div
        aria-hidden="true"
        className={styles.emptyIllustration}
        initial={reducedMotion ? false : { scale: .85, rotate: -8 }}
        animate={{ scale: 1, rotate: 0 }}
        transition={managerSpring}
      >
        {emoji}
      </motion.div>
      <p className="text-sm font-extrabold text-[#003f5c]">{title}</p>
      {detail && <p className="mt-1 text-xs leading-5 font-semibold text-[#496375]">{detail}</p>}
    </div>
  )
}

const quizGradients = [
  "linear-gradient(135deg, #0a78b0, #003f5c 80%)",
  "linear-gradient(135deg, #26890c, #16502b 82%)",
  "linear-gradient(135deg, #d89e00, #6c4500 88%)",
  "linear-gradient(135deg, #e21b3c, #7a1434 80%)",
  "linear-gradient(135deg, #1368ce, #243482 84%)",
]

const quizCategoryColors: Record<string, number> = {
  general: 0,
  "tooth anatomy": 1,
  orthodontics: 4,
  "rule refresh": 2,
  "weekly review": 0,
  "quality check": 3,
  "dental anatomy": 1,
  introduction: 4,
  reinforcement: 2,
  custom: 3,
}

export function quizCoverStyle(category?: string) {
  const key = category?.trim().toLowerCase() || "general"
  const index = quizCategoryColors[key] ?? Array.from(key).reduce((sum, char) => sum + (char.codePointAt(0) ?? 0), 0) % quizGradients.length
  return { index, background: quizGradients[index] }
}
