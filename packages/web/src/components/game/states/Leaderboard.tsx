"use client"
import { abbreviateName } from "@rahoot/web/utils/abbreviateName"
import { Avatar, StageCard, useSurface } from "@rahoot/web/components/game/ui"
import { useManagerStore } from "@rahoot/web/stores/manager"
import { useQuestionStore } from "@rahoot/web/stores/question"
import clsx from "clsx"
import { AnimatePresence, motion, useReducedMotion } from "motion/react"
import { useEffect, useMemo, useState } from "react"

const keyOf = (p: any) => p?.clientId || p?.id || p?.username

// Right answers in a row, per player, worked out on the host from the score
// going up between two leaderboards (display only: points are not touched).
// Each leaderboard payload is counted once (the question number is not used:
// it moves on while the old board is still on screen).
const streakBook: { gameId: string | null; seen: any; streak: Map<string, number> } = {
  gameId: null, seen: null, streak: new Map(),
}
const updateStreaks = (gameId: string | null, oldList: any[], list: any[]) => {
  if (streakBook.gameId !== gameId) { streakBook.gameId = gameId; streakBook.seen = null; streakBook.streak = new Map() }
  if (!list || streakBook.seen === list) return streakBook.streak
  streakBook.seen = list
  const before = new Map<string, number>((oldList || []).map((p: any) => [keyOf(p), p.points || 0]))
  ;(list || []).forEach((p: any) => {
    const k = keyOf(p)
    const was = before.get(k)
    const scored = was === undefined ? (p.points || 0) > 0 : (p.points || 0) > was
    streakBook.streak.set(k, scored ? (streakBook.streak.get(k) || 0) + 1 : 0)
  })
  ;(oldList || []).forEach((p: any) => {
    if (!(list || []).some((q: any) => keyOf(q) === keyOf(p))) streakBook.streak.set(keyOf(p), 0)
  })
  return streakBook.streak
}

const MoveChip = ({ d, onSun, reducedMotion }: { d: number; onSun?: boolean; reducedMotion: boolean | null }) => {
  if (d === 0) return <span className={clsx("w-14 shrink-0 text-center text-lg font-black", onSun ? "text-[#0c2233]/30" : "text-white/30")}>–</span>
  return (
    <motion.span
      initial={reducedMotion ? false : { opacity: 0, scale: 0.75 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ delay: 0.7, type: "spring", stiffness: 400, damping: 18 }}
      className={clsx(
        "chip min-w-14 shrink-0 justify-center gap-1 px-2 py-1 text-sm font-black tabular-nums shadow",
        d > 0 ? "bg-[#c8f7c8] text-[#175b20]" : "bg-[#ffe3e7] text-[#941e38]",
      )}
    >
      <span aria-hidden="true">{d > 0 ? "🚀" : "↓"}</span>
      <span>{d > 0 ? "+" : "−"}{Math.abs(d)}</span>
    </motion.span>
  )
}

const Leaderboard = ({ data, isFinal = false }: any) => {
  const { oldLeaderboard, leaderboard } = data || {}
  const tv = useSurface() === "tv"
  const reducedMotion = useReducedMotion()
  const { gameId } = useManagerStore()
  const { questionStates } = useQuestionStore()
  const [phase, setPhase] = useState<"old" | "new">("old")
  const [displayList, setDisplayList] = useState<any[]>([])

  useEffect(() => {
    if (!leaderboard) return
    if (!reducedMotion && oldLeaderboard && oldLeaderboard.length && !isFinal) {
      setDisplayList(oldLeaderboard)
      setPhase("old")
      const timer = setTimeout(() => { setDisplayList(leaderboard); setPhase("new") }, 1400)
      return () => clearTimeout(timer)
    }
    setDisplayList(leaderboard)
    setPhase("new")
  }, [leaderboard, oldLeaderboard, isFinal, reducedMotion])

  const streaks = useMemo(
    () => (tv ? updateStreaks(gameId, oldLeaderboard, leaderboard) : new Map<string, number>()),
    [tv, gameId, oldLeaderboard, leaderboard],
  )
  // After the first question the "old" order is just the join order: no arrows yet.
  const firstBoard = !(oldLeaderboard || []).some((p: any) => (p.points || 0) > 0)

  const oldIndex = new Map<string, number>((oldLeaderboard || []).map((p: any, i: number) => [keyOf(p), i]))
  const oldPoints = new Map<string, number>((oldLeaderboard || []).map((p: any) => [keyOf(p), p.points || 0]))
  const moveOf = (p: any, i: number) => {
    if (firstBoard) return 0
    const o = oldIndex.get(keyOf(p))
    return o === undefined ? 0 : o - i
  }
  const rows = (leaderboard || []).map((p: any, i: number) => ({
    p, d: moveOf(p, i), gain: oldPoints.has(keyOf(p)) ? (p.points || 0) - (oldPoints.get(keyOf(p)) || 0) : 0,
    s: streaks.get(keyOf(p)) || 0,
  }))
  const climb = rows.reduce((a: any, b: any) => (b.d > (a?.d || 0) ? b : a), null)
  const gain = rows.reduce((a: any, b: any) => (b.gain > (a?.gain || 0) ? b : a), null)
  const hot = rows.reduce((a: any, b: any) => (b.s > (a?.s || 0) ? b : a), null)
  const highlights = [
    hot && hot.s >= 2 && { icon: "🔥", text: `${hot.s} in a row`, who: hot.p.username },
    climb && climb.d > 0 && { icon: "🚀", text: `Biggest climb · +${climb.d} ${climb.d === 1 ? "place" : "places"}`, who: climb.p.username },
    gain && gain.gain > 0 && { icon: "★", text: `Best round · +${gain.gain} pts`, who: gain.p.username },
  ].filter(Boolean) as { icon: string; text: string; who: string }[]

  const list = (
    <div className="relative flex w-full flex-col gap-3">
      <AnimatePresence initial={false} mode="popLayout">
        {displayList.map((player: any, rank: number) => {
          const k = keyOf(player)
          const first = rank === 0
          const s = streaks.get(k) || 0
          return (
            <motion.div
              key={k}
              layout={!reducedMotion}
              initial={reducedMotion ? false : { opacity: 0, x: -22 }}
              animate={{ opacity: 1, x: 0 }}
              exit={reducedMotion ? undefined : { opacity: 0, x: 14 }}
              transition={{ layout: { type: "spring", stiffness: 90, damping: 17, mass: 1.1 }, opacity: { duration: 0.3 } }}
              className={clsx(
                "flex w-full items-center gap-5 rounded-2xl px-6 py-4 font-extrabold",
                first ? "bg-[#ffd60a] text-[#0c2233] shadow-[0_18px_40px_-18px_rgba(255,214,10,.7)]" : "bg-white/10 text-white",
              )}
              style={{ fontSize: "clamp(1.3rem,1.55vw,2rem)" }}
            >
              <span className="w-10 text-center tabular-nums opacity-80">{rank + 1}</span>
              <div className="relative">
                <Avatar name={player.username || "?"} url={player.avatarUrl} size={first ? 58 : 50} />
                {first && phase === "new" && (
                  <motion.span
                    aria-hidden="true"
                    initial={reducedMotion ? false : { scale: 0.6, rotate: -22, y: -8 }}
                    animate={{ scale: 1, rotate: -10, y: 0 }}
                    transition={{ type: "spring", stiffness: 400, damping: 19 }}
                    className="absolute -top-3 -right-2 text-2xl leading-none"
                  >
                    👑
                  </motion.span>
                )}
              </div>
              <span className="min-w-0 flex-1 truncate">
                {abbreviateName(player.username || "")}
                {player.team && (
                  <span className={clsx("ml-2 rounded-full px-2 py-0.5 text-sm", player.team === "A" ? "bg-[#1368ce] text-white" : "bg-[#e21b3c] text-white")}>{player.team}</span>
                )}
              </span>
              {tv && phase === "new" && s >= 2 && (
                <span className={clsx("inline-flex items-center gap-1 text-lg font-black", first ? "text-[#b3470b]" : "text-[#ffb020]")}>🔥{s}</span>
              )}
              {phase === "new" && !isFinal && <MoveChip d={moveOf(player, rank)} onSun={first} reducedMotion={reducedMotion} />}
              <span className="w-[7.5rem] text-right tabular-nums">{player.points || 0}</span>
            </motion.div>
          )
        })}
      </AnimatePresence>
    </div>
  )

  const teams = data?.teamMode && data?.teamScores && (
    <div className="mb-5 flex w-full gap-3">
      {(["A", "B"] as const).map((t) => {
        const lead = t === "A" ? data.teamScores.A >= data.teamScores.B : data.teamScores.B > data.teamScores.A
        return (
          <div key={t} className={clsx("flex flex-1 items-center justify-between rounded-2xl px-6 py-3 font-black text-white",
            t === "A" ? "bg-[#1368ce]" : "bg-[#e21b3c]", !lead && "opacity-60")}>
            <span className="text-lg tracking-widest">TEAM {t}</span>
            <span className="text-3xl tabular-nums">{data.teamScores[t]} <span className="text-sm opacity-70">avg</span></span>
          </div>
        )
      })}
    </div>
  )

  if (!tv) {
    return (
      <section className="mx-auto flex w-full max-w-4xl flex-1 flex-col justify-center px-6 pb-10">
        <StageCard className="p-8">
          <p className="mb-5 text-center text-sm font-extrabold tracking-[.25em] text-white/70">LEADERBOARD</p>
          {teams}
          {list}
          {climb && phase === "new" && (
            <p className="mt-4 text-center text-sm font-semibold text-white/85">
              <span aria-hidden="true" className="mr-1">🚀</span>
              {abbreviateName(climb.p.username || "")} moved up {climb.d} {climb.d === 1 ? "spot" : "spots"}!
            </p>
          )}
        </StageCard>
      </section>
    )
  }

  return (
    <section className="flex w-full flex-1 items-center gap-[3vw] px-[3vw] pb-[3vw]">
      <div className="flex flex-[1.4] flex-col">
        <p className="mb-4 text-lg font-extrabold tracking-[.25em] text-white/70">
          {isFinal ? "FINAL SCORES" : `LEADERBOARD${questionStates?.current ? ` AFTER QUESTION ${questionStates.current}` : ""}`}
        </p>
        {teams}
        {list}
      </div>
      {!isFinal && (
        <div className="flex flex-1 flex-col gap-6 self-center rounded-3xl border border-white/15 bg-white/8 p-[2vw]">
          <p className="text-base font-extrabold tracking-[.2em] text-white/70">ROUND HIGHLIGHTS</p>
          {phase === "new" && highlights.length > 0 ? highlights.map((h, i) => (
            <motion.div
              key={h.text}
              initial={reducedMotion ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.9 + i * 0.25 }}
              className="flex items-center gap-4"
            >
              <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-[#ffd60a] text-2xl font-black text-[#0c2233]">{h.icon}</span>
              <div className="min-w-0">
                <p className="truncate text-[clamp(1.2rem,1.5vw,1.9rem)] font-extrabold">{abbreviateName(h.who || "")}</p>
                <p className="text-lg font-semibold text-white/75">{h.text}</p>
              </div>
            </motion.div>
          )) : (
            <p className="text-lg font-semibold text-white/60">{phase === "new" ? "Everyone held their place this round." : "Counting…"}</p>
          )}
        </div>
      )}
    </section>
  )
}

export default Leaderboard
