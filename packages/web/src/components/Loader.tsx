"use client"

import clsx from "clsx"
import { motion, useReducedMotion } from "motion/react"

export type StatusKind = "loading" | "empty" | "error"
type Tone = "dark" | "light"

type MascotProps = {
  kind: StatusKind
  tone?: Tone
  emoji?: string
  compact?: boolean
  className?: string
}

const EXPRESSIONS = {
  loading: { face: "🤖", accent: "✨", tile: "bg-[#e1f5fe]", border: "outline-[#b7e8fa]" },
  empty: { face: "🤖", accent: "🔎", tile: "bg-[#fff5cf]", border: "outline-[#ffe180]" },
  error: { face: "😅", accent: "🔧", tile: "bg-[#ffedea]", border: "outline-[#ffc5c2]" },
}

export function StatusMascot({ kind, tone = "light", emoji, compact = false, className }: MascotProps) {
  const reduceMotion = useReducedMotion()
  const loading = kind === "loading"
  const floating = loading && !reduceMotion
  const expression = EXPRESSIONS[kind]

  return (
    <div
      aria-hidden="true"
      className={clsx("relative isolate grid shrink-0 place-items-center", compact ? "size-[4.5rem]" : "size-28", className)}
    >
      <span className={clsx("absolute inset-x-[23%] bottom-[8%] h-[10%] rounded-full blur-sm", tone === "dark" ? "bg-black/30" : "bg-[#003f5c]/15")} />
      <motion.span
        className={clsx(
          "card-pop relative grid size-[68%] place-items-center rounded-[28%] leading-none outline-2",
          expression.tile, expression.border, compact ? "text-[1.7rem]" : "text-[2.65rem]",
        )}
        initial={reduceMotion || loading ? false : { y: 8, scale: 0.84, rotate: -10 }}
        animate={floating ? { y: [0, -7, 0], rotate: [-5, 3, -5] } : { y: 0, scale: 1, rotate: -5 }}
        transition={reduceMotion ? { duration: 0 } : floating
          ? { duration: 2, repeat: Infinity, ease: "easeInOut" }
          : { type: "spring", stiffness: 320, damping: 19 }}
      >
        {emoji ?? expression.face}
      </motion.span>
      <span className="absolute bottom-[17%] left-[8%] size-[15%] -rotate-12 rounded-[30%] bg-[#009edf] shadow-sm" />
      <span className={clsx(
        "absolute top-[6%] right-[4%] grid size-[31%] rotate-12 place-items-center rounded-full bg-white leading-none shadow-md",
        compact ? "text-sm" : "text-xl",
      )}>
        {expression.accent}
      </span>
    </div>
  )
}

const Loader = ({ className, tone = "dark" }: { className?: string; tone?: Tone }) => (
  <StatusMascot kind="loading" className={className} tone={tone} />
)

export default Loader
