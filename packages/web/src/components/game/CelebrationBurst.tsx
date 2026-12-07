"use client"

import { motion, useReducedMotion } from "motion/react"
import { ANSWER_HEX } from "@rahoot/web/components/game/ui"

const COLORS = ["#ffd60a", "#009edf", ...ANSWER_HEX, "#fff"]

export default function CelebrationBurst({ size = 1 }: { size?: number }) {
  const reducedMotion = useReducedMotion()
  if (reducedMotion) return null

  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-10 grid place-items-center overflow-visible">
      {Array.from({ length: 28 }, (_, index) => {
        const angle = (index / 28) * 2 * Math.PI
        const distance = (95 + (index % 5) * 28) * size
        const x = Math.cos(angle) * distance
        const y = Math.sin(angle) * distance

        return (
          <motion.span
            key={index}
            className="absolute size-2.5"
            style={{ background: COLORS[index % COLORS.length], borderRadius: index % 3 === 0 ? "50%" : 2 }}
            initial={{ opacity: 0, scale: 0.5 }}
            animate={{ opacity: [0, 1, 1, 0], x: [0, x, x * 1.3], y: [0, y - 35, y + 65], rotate: index * 29, scale: [0.5, 1.1, 0.65] }}
            transition={{ delay: 0.09 + (index % 4) * 0.025, duration: 1.15, ease: "easeOut" }}
          />
        )
      })}
    </div>
  )
}
