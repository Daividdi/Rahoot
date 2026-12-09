"use client"

// Shared building blocks of the 2.0 look: the TV "stage" and the player's PC
// "desk" use the same pieces with a different surface.
import Circle from "@rahoot/web/components/icons/Circle"
import Rhombus from "@rahoot/web/components/icons/Rhombus"
import Square from "@rahoot/web/components/icons/Square"
import Triangle from "@rahoot/web/components/icons/Triangle"
import clsx from "clsx"
import { createContext, createElement, PropsWithChildren, ReactNode, useContext } from "react"

export type Surface = "tv" | "pc"
const SurfaceContext = createContext<Surface>("tv")
export const SurfaceProvider = ({ surface, children }: PropsWithChildren<{ surface: Surface }>) => (
  <SurfaceContext.Provider value={surface}>{children}</SurfaceContext.Provider>
)
export const useSurface = () => useContext(SurfaceContext)

export const ANSWER_BG = ["bg-answer-red", "bg-answer-blue", "bg-answer-yellow", "bg-answer-green"]
export const ANSWER_HEX = ["#e21b3c", "#1368ce", "#d89e00", "#26890c"]

const ANSWERS_ICONS = [Triangle, Rhombus, Circle, Square]

export const Shape = ({ index, className }: { index: number; className?: string }) =>
  createElement(ANSWERS_ICONS[index % 4], { className: clsx("drop-shadow-sm", className) })

export const Kbd = ({ children, className }: PropsWithChildren<{ className?: string }>) => (
  <kbd className={clsx(
    "inline-flex min-w-[1.9em] items-center justify-center rounded-md border-2 border-current px-1.5 py-0.5 text-[0.7em] font-black leading-none opacity-80",
    className,
  )}>{children}</kbd>
)

export const Pill = ({ children, light, className }: PropsWithChildren<{ light?: boolean; className?: string }>) => (
  <span className={clsx(
    "chip gap-2 px-4 text-sm whitespace-nowrap",
    light ? "bg-white text-[#0c2233] shadow-[0_0_0_1px_#dfe7ee]" : "bg-white/12 text-white backdrop-blur-sm",
    className,
  )}>{children}</span>
)

export const Logo = ({ dark }: { dark?: boolean }) => (
  <span className={clsx("inline-flex items-center gap-2 text-2xl font-black tracking-tight", dark ? "text-[#005f8a]" : "text-white")}>
    <span aria-hidden="true" className="inline-block size-[1.15em] shrink-0 bg-current"
      style={{ WebkitMask: "url(/brand/wing-192.png) center / contain no-repeat", mask: "url(/brand/wing-192.png) center / contain no-repeat" }} />
    <span>angel<span className={dark ? "text-[#009edf]" : "text-[#ffd60a]"}>·</span>Rahoot</span>
  </span>
)

const AV_COLORS = ["#ff7a59", "#7b61ff", "#00a3a3", "#e0a100", "#ef476f", "#118ab2", "#06a77d", "#8d6e63"]
const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)
export const initials = (name: string) => {
  const p = (name || "?").trim().split(/\s+/).filter(Boolean)
  return ((p[0]?.[0] || "?") + (p.length > 1 ? p[p.length - 1][0] : "")).toUpperCase()
}
export const avatarColor = (name: string) => AV_COLORS[hash(name || "?") % AV_COLORS.length]

export const Avatar = ({ name, url, size = 40, ring, className }: {
  name: string; url?: string | null; size?: number; ring?: string; className?: string
}) => (
  <span
    className={clsx("relative inline-grid shrink-0 place-items-center overflow-hidden rounded-full font-extrabold text-white", className)}
    style={{
      width: size, height: size, fontSize: size * 0.38, background: url ? "#fff" : avatarColor(name),
      boxShadow: ring ? `0 0 0 ${Math.max(3, size * 0.06)}px ${ring}` : undefined,
    }}
  >
    {url ? (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={url} alt="" className="h-full w-full object-contain p-[6%]"
        onError={(e) => { e.currentTarget.style.display = "none"; (e.currentTarget.parentElement as HTMLElement).style.background = avatarColor(name) }} />
    ) : initials(name)}
  </span>
)

export const Ring = ({ value, max, size = 132, light }: { value: number; max: number; size?: number; light?: boolean }) => {
  const pct = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0
  const r = 44, c = 2 * Math.PI * r
  const color = pct > 0.5 ? (light ? "#009edf" : "#ffd60a") : pct > 0.25 ? "#ffb020" : "#ff5a6e"
  return (
    <div className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <svg className="absolute inset-0 -rotate-90" viewBox="0 0 100 100">
        <circle cx="50" cy="50" r={r} fill={light ? "#fff" : "#003a57"} stroke={light ? "#e3eaf0" : "rgba(255,255,255,.15)"} strokeWidth="9" />
        <circle cx="50" cy="50" r={r} fill="none" stroke={color} strokeWidth="9" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - pct)}
          style={{ transition: "stroke-dashoffset 1s linear, stroke .4s" }} />
      </svg>
      <span className={clsx("relative font-black tabular-nums", light ? "text-[#0c2233]" : "text-white")}
        style={{ fontSize: size * 0.34 }}>{value}</span>
    </div>
  )
}

export const ProgressDots = ({ current, total, light }: { current: number; total: number; light?: boolean }) => (
  <div className="flex gap-1.5">
    {Array.from({ length: Math.min(total, 30) }).map((_, i) => (
      <i key={i} className={clsx("block h-2 w-8 rounded-full",
        i + 1 < current ? (light ? "bg-[#009edf]" : "bg-[#ffd60a]")
          : i + 1 === current ? (light ? "bg-[#0c2233]" : "bg-white")
          : (light ? "bg-[#d6e2ea]" : "bg-white/20"))} />
    ))}
  </div>
)

// Big coloured answer tile: shape + text + key, used on the TV and the PC.
export const AnswerTile = ({ index, children, hotkey, state = "normal", onClick, big, selected, check }: {
  index: number; children: ReactNode; hotkey?: number; state?: "normal" | "dim" | "review" | "correct"
  onClick?: () => void; big?: boolean; selected?: boolean; check?: ReactNode
}) => {
  const Tag = onClick ? "button" : "div"
  return (
    <Tag
      onClick={onClick}
      className={clsx(
        "relative flex w-full items-center gap-5 rounded-2xl text-left font-bold text-white",
        onClick ? "btn-chunky" : "shadow-[var(--chunk-shadow)] transition-opacity duration-200",
        ANSWER_BG[index % 4],
        big ? "min-h-[7.5rem] px-7 py-6 text-[clamp(1.25rem,1.6vw,2.1rem)]" : "min-h-[5.5rem] px-6 py-5 text-[clamp(1.1rem,1.35vw,1.6rem)]",
        state === "dim" && "opacity-30 saturate-50",
        state === "review" && "opacity-60 saturate-75",
        state === "correct" && "ring-[6px] ring-white",
        selected && "outline-[5px] outline-offset-4 outline-white focus-visible:outline-accent",
      )}
    >
      <Shape index={index} className={big ? "h-11 w-11 shrink-0" : "h-9 w-9 shrink-0"} />
      <span className="flex-1 leading-tight [text-wrap:balance]">{children}</span>
      {check}
      {hotkey !== undefined && <Kbd className="text-xl">{hotkey}</Kbd>}
    </Tag>
  )
}

// Rounded navy card so TV-styled content reads on the player's light desk.
export const StageCard = ({ children, className }: PropsWithChildren<{ className?: string }>) => (
  <div className={clsx("stage-bg relative overflow-hidden rounded-3xl text-white shadow-[0_30px_60px_-30px_rgba(12,34,51,.6)]", className)}>
    {children}
  </div>
)
