"use client"

import clsx from "clsx"
import styles from "./XpBar.module.css"

type Props = {
  level: number
  xpIntoLevel: number
  xpNeededForNext: number
  /** Fraction from 0 to 1. */
  pct: number
  compact?: boolean
}

export default function XpBar({ level, xpIntoLevel, xpNeededForNext, pct, compact }: Props) {
  const pctClamped = Math.max(0, Math.min(1, pct))

  return (
    <div className={clsx("w-full", compact ? "gap-1" : "gap-2", "flex flex-col")}>
      <div className={clsx("flex items-center justify-between", compact ? "text-[10px]" : "text-xs")}>
        <span className="font-bold text-[#0c2233]">Level {level}</span>
        <span className="tabular-nums text-[#5d7182]">
          {xpIntoLevel.toLocaleString("en-US")} / {(xpIntoLevel + xpNeededForNext).toLocaleString("en-US")} XP
        </span>
      </div>
      <div
        className="relative h-2.5 overflow-hidden rounded-full bg-[#dfe7ee]"
        role="progressbar"
        aria-label="XP progress toward the next level"
        aria-valuenow={Math.round(pctClamped * 100)}
      >
        <div
          className={clsx("absolute inset-y-0 left-0 overflow-hidden rounded-full bg-[#ffd60a] transition-[width] duration-700", styles.fill)}
          style={{ width: `${pctClamped * 100}%` }}
        />
      </div>
      {!compact && (
        <p className="text-[10px] text-[#5d7182]">
          <span className="font-bold text-[#0c2233] tabular-nums">{xpNeededForNext.toLocaleString("en-US")}</span> XP to level {level + 1}
        </p>
      )}
    </div>
  )
}
