"use client"

import clsx from "clsx"
import { useEffect, useState } from "react"

// Google Noto emoji served from /public/emoji-animado (CC BY 4.0, see LICENCA.md
// there). At rest it shows the still SVG; a gesture plays the WebP once.
// Nothing is fetched from Google at runtime.
const CODES: Record<string, string> = {
  "📊": "1f4ca", "📈": "1f4c8", "👋": "1f44b", "🤝": "1f91d", "🏆": "1f3c6",
  "📚": "1f4da", "💡": "1f4a1", "🎉": "1f389", "🎯": "1f3af", "🧠": "1f9e0",
  "⚡": "26a1", "✅": "2705", "💪": "1f4aa", "✨": "2728", "👀": "1f440",
  "🔥": "1f525", "🚀": "1f680", "😎": "1f60e", "🤔": "1f914", "⏳": "23f3",
  "💯": "1f4af", "🙌": "1f64c", "⭐": "2b50", "🌟": "1f31f",
  "🇧🇷": "1f1e7_1f1f7", "🇲🇾": "1f1f2_1f1fe", "🇨🇳": "1f1e8_1f1f3",
}
// Noto draws these but does not animate them: still SVG only.
const STILL_ONLY = new Set(["1f1e7_1f1f7", "1f1f2_1f1fe", "1f1e8_1f1f3"])

export const hasNotoEmoji = (emoji: string) => Object.hasOwn(CODES, emoji)

export default function NotoEmoji({
  emoji,
  size = 24,
  play = 0,
  hoverPlay = true,
  label,
  className,
}: {
  emoji: string
  size?: number
  /** Change this number to play the animation once (e.g. parent hover). */
  play?: number
  hoverPlay?: boolean
  label?: string
  className?: string
}) {
  const code = CODES[emoji]
  const [run, setRun] = useState(0)

  useEffect(() => {
    if (play > 0) start()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [play])

  function start() {
    if (STILL_ONLY.has(code)) return
    try { if (matchMedia("(prefers-reduced-motion: reduce)").matches) return } catch {}
    setRun(n => n + 1)
  }

  if (!code) {
    return (
      <span aria-hidden={label ? undefined : true} aria-label={label} role={label ? "img" : undefined}
        className={clsx("inline-block leading-none", className)} style={{ fontSize: size * 0.9 }}>
        {emoji}
      </span>
    )
  }

  const live = run > 0
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      key={live ? `live-${run}` : "still"}
      src={`/emoji-animado/${code}.${live ? "webp" : "svg"}`}
      alt={label ?? ""}
      aria-hidden={label ? undefined : true}
      width={size}
      height={size}
      draggable={false}
      onPointerEnter={hoverPlay ? start : undefined}
      className={clsx("inline-block shrink-0 select-none", className)}
      style={{ width: size, height: size }}
    />
  )
}
