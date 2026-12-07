"use client"

import Circle from "@rahoot/web/components/icons/Circle"
import CircleCheck from "@rahoot/web/components/icons/CricleCheck"
import Rhombus from "@rahoot/web/components/icons/Rhombus"
import Square from "@rahoot/web/components/icons/Square"
import Triangle from "@rahoot/web/components/icons/Triangle"
import clsx from "clsx"
import { motion, useReducedMotion } from "motion/react"
import { useEffect, useState } from "react"

const TILES = [
  { color: "#e21b3c", Shape: Triangle },
  { color: "#1368ce", Shape: Rhombus },
  { color: "#d89e00", Shape: Circle },
  { color: "#26890c", Shape: Square },
]
const EMOJI = ["🎉", "🔥", "👏", "😮", "💡"]
const PICK_INTERVAL_MS = 2500
const REACTION_DURATION_MS = 1600

type Selection = { tile: number; emoji: string }

export default function BrandTiles() {
  const reducedMotion = useReducedMotion()
  const [selection, setSelection] = useState<Selection | null>(null)

  useEffect(() => {
    if (reducedMotion) {
      return undefined
    }

    let clearSelection = 0
    const interval = setInterval(() => {
      setSelection({
        tile: Math.floor(Math.random() * TILES.length),
        emoji: EMOJI[Math.floor(Math.random() * EMOJI.length)],
      })
      clearSelection = window.setTimeout(() => setSelection(null), REACTION_DURATION_MS)
    }, PICK_INTERVAL_MS)

    return () => {
      clearInterval(interval)
      window.clearTimeout(clearSelection)
    }
  }, [reducedMotion])

  return (
    <div role="img" aria-label="Animated quiz answer tiles" className="mt-8 grid max-w-sm grid-cols-2 gap-3">
      {TILES.map(({ color, Shape }, index) => {
        const picked = !reducedMotion && selection?.tile === index ? selection : null

        return (
          <motion.div
            key={color}
            className={clsx("relative", picked && "z-10")}
            initial={false}
            animate={{ y: reducedMotion ? 0 : [0, -4, 0, 4, 0] }}
            transition={reducedMotion ? { duration: 0 } : { duration: 3.2, delay: 0.4 * index, repeat: Infinity, ease: "easeInOut" }}
          >
            <motion.div initial={false} animate={{ scale: picked ? 1.06 : 1 }} transition={{ duration: 0.18, ease: "easeOut" }}>
              <div
                style={{ backgroundColor: color }}
                className={clsx(
                  "grid h-16 place-items-center rounded-[14px] shadow-[inset_0_-5px_0_#0003] active:shadow-[inset_0_-2px_0_#0003] motion-safe:transition-[rotate,translate,box-shadow] motion-safe:hover:rotate-2 motion-safe:active:translate-y-0.5",
                  picked && "ring-2 ring-white",
                )}
              >
                <Shape className="size-8 drop-shadow-[0_1px_1px_#0003]" />
              </div>
              {picked && (
                <motion.span
                  className="pointer-events-none absolute top-1.5 right-1.5"
                  initial={{ scale: 0 }}
                  animate={{ scale: [0, 1.25, 1] }}
                  transition={{ duration: 0.3, ease: "easeOut" }}
                >
                  <CircleCheck className="size-7" />
                </motion.span>
              )}
            </motion.div>
            {picked && (
              <motion.span
                className="pointer-events-none absolute top-0 left-1/2 grid size-11 -translate-x-1/2 place-items-center rounded-full bg-white text-2xl shadow-lg"
                initial={{ y: 0, opacity: 0, scale: 0.7 }}
                animate={{ y: -80, opacity: [0, 1, 1, 0], scale: [0.7, 1, 1, 0.9] }}
                transition={{
                  duration: REACTION_DURATION_MS / 1000,
                  ease: "easeOut",
                  opacity: { duration: REACTION_DURATION_MS / 1000, times: [0, 0.15, 0.6, 1] },
                }}
              >
                {picked.emoji}
              </motion.span>
            )}
          </motion.div>
        )
      })}
    </div>
  )
}
