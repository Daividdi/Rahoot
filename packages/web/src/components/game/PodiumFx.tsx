"use client"

import { animate, motion, useReducedMotion } from "motion/react"
import { useEffect, useMemo, useRef, useState } from "react"
import { ANSWER_HEX } from "@rahoot/web/components/game/ui"

// Podium effects shared by the TV and player podiums. Everything is absolutely
// positioned and clipped by its parent, so none of it can add scrollbars.

const COLORS = ["#ffd60a", "#009edf", "#ffffff", ...ANSWER_HEX]

/** Slow rotating light rays behind the winner. */
export const WinnerRays = ({ show, color = "#ffd60a", className = "left-1/2 top-[38%] -z-10 w-[220%]" }: { show: boolean; color?: string; className?: string }) => {
  const reduce = useReducedMotion()
  if (!show) return null
  return (
    <motion.div
      aria-hidden="true"
      className={`pointer-events-none absolute aspect-square -translate-x-1/2 -translate-y-1/2 ${className}`}
      initial={reduce ? false : { opacity: 0, scale: 0.4 }}
      animate={{ opacity: 0.55, scale: 1 }}
      transition={{ duration: 1.2, ease: "easeOut" }}
    >
      <motion.div
        className="size-full rounded-full"
        style={{
          background: `repeating-conic-gradient(from 0deg, ${color}66 0deg 7deg, transparent 7deg 22deg)`,
          WebkitMask: "radial-gradient(circle, #000 18%, transparent 68%)",
          mask: "radial-gradient(circle, #000 18%, transparent 68%)",
        }}
        animate={reduce ? {} : { rotate: 360 }}
        transition={{ duration: 40, repeat: Infinity, ease: "linear" }}
      />
    </motion.div>
  )
}

/** Crown that drops onto the winner's avatar. */
export const Crown = ({ show, size = 56 }: { show: boolean; size?: number }) => {
  const reduce = useReducedMotion()
  if (!show) return null
  return (
    <motion.span
      aria-hidden="true"
      className="pointer-events-none absolute left-1/2 z-10 -translate-x-1/2 select-none leading-none drop-shadow-[0_4px_10px_rgba(0,0,0,.35)]"
      style={{ fontSize: size, top: -size * 0.78 }}
      initial={reduce ? false : { y: -160, opacity: 0, rotate: -30 }}
      animate={{ y: 0, opacity: 1, rotate: [-30, 8, -4, 0] }}
      transition={{
        y: { type: "spring", stiffness: 220, damping: 11, delay: 1.4 },
        opacity: { duration: 0.2, delay: 1.4 },
        rotate: { duration: 0.9, times: [0, 0.5, 0.75, 1], delay: 1.4 },
      }}
    >
      👑
    </motion.span>
  )
}

/** Soft pulsing halo, used on the empty first place during the drum roll. */
export const SuspenseGlow = ({ show }: { show: boolean }) => {
  const reduce = useReducedMotion()
  if (!show || reduce) return null
  return (
    <motion.div
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 bottom-0 mx-auto h-[55%] w-[18vw] rounded-t-full"
      style={{ background: "radial-gradient(ellipse at bottom, rgba(255,214,10,.55), transparent 70%)" }}
      initial={{ opacity: 0 }}
      animate={{ opacity: [0.25, 0.8, 0.25] }}
      transition={{ duration: 0.9, repeat: Infinity, ease: "easeInOut" }}
    />
  )
}

/** One bright flash at the moment the winner is revealed. */
export const RevealFlash = ({ show }: { show: boolean }) => {
  const reduce = useReducedMotion()
  if (!show || reduce) return null
  return (
    <motion.div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[110]"
      style={{ background: "radial-gradient(circle at 50% 45%, #fff6c9, rgba(255,214,10,.35) 60%, transparent)" }}
      initial={{ opacity: 0.35 }}
      animate={{ opacity: 0 }}
      transition={{ duration: 0.8, ease: "easeOut" }}
    />
  )
}

/** Counts up to the final score when it appears. */
export const CountUp = ({ value, run, duration = 1.6 }: { value: number; run: boolean; duration?: number }) => {
  const reduce = useReducedMotion()
  const [n, setN] = useState(reduce ? value : 0)
  const cur = useRef(0)
  cur.current = n
  useEffect(() => {
    if (!run) return
    if (reduce) { setN(value); return }
    const c = animate(cur.current, value, { duration, ease: "easeOut", onUpdate: v => setN(Math.round(v)) })
    return () => c.stop()
  }, [run, value, duration, reduce])
  return <>{run ? n : 0}</>
}

/** Confetti falling from the top for a few seconds. */
export const ConfettiRain = ({ count = 70, seconds = 6 }: { count?: number; seconds?: number }) => {
  const reduce = useReducedMotion()
  const pieces = useMemo(() => Array.from({ length: count }, (_, i) => ({
    id: i,
    x: Math.random() * 100,
    w: 6 + Math.random() * 7,
    h: 8 + Math.random() * 10,
    delay: Math.random() * (seconds * 0.6),
    dur: 2.6 + Math.random() * 2.2,
    sway: (Math.random() - 0.5) * 120,
    spin: (Math.random() < 0.5 ? -1 : 1) * (360 + Math.random() * 540),
    color: COLORS[i % COLORS.length],
    round: i % 4 === 0,
  })), [count, seconds])
  const [done, setDone] = useState(false)
  useEffect(() => { const t = setTimeout(() => setDone(true), (seconds + 5) * 1000); return () => clearTimeout(t) }, [seconds])
  if (reduce || done) return null
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[105] overflow-hidden">
      {pieces.map(p => (
        <motion.span
          key={p.id}
          className="absolute top-0 block"
          style={{ willChange: "transform", left: `${p.x}%`, width: p.w, height: p.round ? p.w : p.h, background: p.color, borderRadius: p.round ? "50%" : 2 }}
          initial={{ y: "-5vh", x: 0, rotate: 0, opacity: 1 }}
          animate={{ y: "105vh", x: p.sway, rotate: p.spin, opacity: [1, 1, 0.9, 0] }}
          transition={{ duration: p.dur, delay: p.delay, ease: "easeIn" }}
        />
      ))}
    </div>
  )
}
