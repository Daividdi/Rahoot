"use client"

import clsx from "clsx"
import { PropsWithChildren, useLayoutEffect, useRef } from "react"

type Props = PropsWithChildren & {
  className?: string
  /** Smallest scale allowed; below it the box scrolls instead. */
  min?: number
  enabled?: boolean
}

// Keeps a game screen inside the window: when long questions, images or many
// answers make it taller than the space it has, the whole screen is zoomed down
// so nobody has to scroll to read a question or see the podium.
const FitBox = ({ children, className, min = 0.55, enabled = true }: Props) => {
  const outer = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const o = outer.current
    const i = inner.current
    if (!o || !i) return
    const reset = () => {
      i.style.zoom = ""
      i.style.width = ""
      i.style.height = ""
      i.style.overflowY = ""
    }
    if (!enabled) { reset(); return }

    let raf = 0
    const fit = () => {
      const W = o.clientWidth
      const H = o.clientHeight
      if (!W || !H) return
      let z = 1
      const apply = () => {
        i.style.zoom = String(z)
        i.style.width = `${W / z}px`
        i.style.height = `${H / z}px`
      }
      i.style.overflowY = "hidden"
      apply()
      for (let k = 0; k < 8; k++) {
        const need = i.scrollHeight
        const have = i.clientHeight
        if (need <= have + 1) break
        const next = Math.max(min, z * (have / need) * 0.99)
        if (next === z) break
        z = next
        apply()
      }
      // Still too tall at the smallest scale: let it scroll rather than cut.
      i.style.overflowY = i.scrollHeight > i.clientHeight + 1 ? "auto" : "hidden"
    }
    const schedule = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(fit)
    }

    fit()
    const ro = new ResizeObserver(schedule)
    ro.observe(o)
    const mo = new MutationObserver(schedule)
    mo.observe(i, { childList: true, subtree: true, characterData: true })
    i.addEventListener("load", schedule, true)
    document.fonts?.ready.then(schedule).catch(() => {})
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      mo.disconnect()
      i.removeEventListener("load", schedule, true)
      reset()
    }
  }, [enabled, min])

  return (
    <div ref={outer} className={clsx("relative min-h-0 w-full flex-1 overflow-hidden", !enabled && "overflow-visible")}>
      <div ref={inner} className={clsx("flex w-full flex-col", !enabled && "min-h-full", className)}>
        {children}
      </div>
    </div>
  )
}

export default FitBox
