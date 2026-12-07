"use client"

import { motion, useReducedMotion } from "motion/react"

// Full-screen confetti rain for a player who finished in the top 3.
const PALETTES = {
  gold: ["#ffd60a", "#f5b700", "#fff3b0", "#ffffff", "#e9a800"],
  silver: ["#e5e9ee", "#c0c8d2", "#ffffff", "#9aa6b2", "#dfe7ee"],
  bronze: ["#e3a06a", "#cd7f32", "#a05a2c", "#ffe1c4", "#ffffff"],
} as const

export type PodiumTier = keyof typeof PALETTES

export default function PodiumConfetti({ tier }: { tier: PodiumTier }) {
  const reducedMotion = useReducedMotion()
  if (reducedMotion) return null
  const colors = PALETTES[tier]
  const count = tier === "gold" ? 140 : 90
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[130] overflow-hidden">
      {Array.from({ length: count }, (_, i) => {
        const left = (i * 37.3) % 100
        const size = 6 + (i % 4) * 3
        const delay = (i % 20) * 0.12 + Math.floor(i / 20) * 0.35
        const duration = 2.6 + (i % 7) * 0.35
        const sway = ((i % 9) - 4) * 18
        return (
          <motion.span
            key={i}
            className="absolute top-0"
            style={{
              left: `${left}%`, width: size, height: size * (i % 3 === 0 ? 1 : 1.8),
              background: colors[i % colors.length], borderRadius: i % 3 === 0 ? "50%" : 2,
            }}
            initial={{ y: -40, opacity: 0, rotate: 0 }}
            animate={{ y: "105vh", opacity: [0, 1, 1, 0.9], x: [0, sway, -sway / 2, sway], rotate: 360 + (i % 5) * 140 }}
            transition={{ delay, duration, ease: "linear", repeat: tier === "gold" ? 2 : 1, repeatDelay: 0.4 }}
          />
        )
      })}
    </div>
  )
}
