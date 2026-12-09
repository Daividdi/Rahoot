"use client"

import StatusPanel from "@rahoot/web/components/StatusPanel"
import { CommonStatusDataMap } from "@rahoot/common/types/game/status"
import BrandLockup from "@rahoot/web/components/BrandLockup"
import { abbreviateName } from "@rahoot/web/utils/abbreviateName"
import FitBox from "@rahoot/web/components/game/FitBox"
import CelebrationBurst from "@rahoot/web/components/game/CelebrationBurst"
import PodiumConfetti from "@rahoot/web/components/game/PodiumConfetti"
import { ConfettiRain, CountUp, RevealFlash, WinnerRays } from "@rahoot/web/components/game/PodiumFx"
import { useSocket } from "@rahoot/web/contexts/socketProvider"
import { usePlayerStore } from "@rahoot/web/stores/player"
import {
  SFX_PODIUM_FIRST,
  SFX_PODIUM_SECOND,
  SFX_PODIUM_THREE,
  SFX_SNEAR_ROOL,
} from "@rahoot/web/utils/constants"
import clsx from "clsx"
import { useEffect, useState, useRef } from "react"
import useSound from "use-sound"
import { motion, AnimatePresence, useReducedMotion } from "motion/react"
// Inline icon components — no lucide-react dependency needed
const IconTrophy = ({ className }: { className?: string }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M8 21h8m-4-4v4M5 3h14l-1 6a5 5 0 01-10 0L5 3zM5 3H3m16 0h2" />
  </svg>
)
const IconX = ({ className }: { className?: string }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
  </svg>
)
const IconCheck = ({ className }: { className?: string }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
  </svg>
)
const IconXCircle = ({ className }: { className?: string }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z" />
  </svg>
)
const IconMinus = ({ className }: { className?: string }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M15 12H9m12 0a9 9 0 11-18 0 9 9 0 0118 0z" />
  </svg>
)

type Props = { data: CommonStatusDataMap["FINISHED"] }

// Cheering emojis (Noto-style PNGs) followed by round country flags (SVG).
// `flag: true` keeps the flag art inside a circle in both button and particle.
const REACTIONS = [
  { id: "heart", url: "/emojis/heart.png", label: "Love",     flag: false },
  { id: "clap",  url: "/emojis/clap.png",  label: "Applause", flag: false },
  { id: "laugh", url: "/emojis/laugh.png", label: "Laugh",    flag: false },
  { id: "wow",   url: "/emojis/wow.png",   label: "Wow",      flag: false },
  { id: "party", url: "/emojis/party.png", label: "Party",    flag: false },
  { id: "fire",  url: "/emojis/fire.png",  label: "Fire",     flag: false },
  { id: "br", url: "/emojis/flag-br-round.svg", label: "Brazil",   flag: true },
  { id: "my", url: "/emojis/flag-my-round.svg", label: "Malaysia", flag: true },
  { id: "cn", url: "/emojis/flag-cn-round.svg", label: "China",    flag: true },
]

type Particle = { id: number; url: string; x: number; size: number; drift: number }
type FullResults = { quizId: string; quizTitle: string; players: any[] }

// Apparition timing mirrors Podium.tsx (manager side) so both screens are in sync.
// delays[apparition] = ms to wait before advancing to next stage.
// Stage meanings:
//   0 → 1  : 3 s — 3rd place rises
//   1 → 2  : 4 s — 2nd place rises
//   2 → 3  : 3 s — spotlight flares, drum roll starts
//   3 → 4  : 7 s — drum roll, then 1st place rises + fanfare
//   4 → 5  : 4 s — confetti + bounce
//   5+     : done
const APPARITION_DELAYS = [3000, 4000, 3000, 7000, 4000, 99999]

const PodiumAvatar = ({ player, size, first }: { player: any; size: number; first: boolean }) => (
  <div className="relative">
    {first && <span aria-hidden="true" className="absolute z-10 -top-6 -right-3 rotate-12 text-4xl leading-none drop-shadow-lg">👑</span>}
    <div className="overflow-hidden rounded-2xl border-4 border-white bg-white shadow-xl" style={{ width: size, height: size }}>
      {player.avatarUrl ? (
        <div className="relative h-full w-full">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={player.avatarUrl} alt="" className="h-full w-full object-contain p-1"
            onError={(e) => { e.currentTarget.style.display = "none"; e.currentTarget.nextElementSibling?.classList.remove("hidden") }} />
          <div className="hidden absolute inset-0 flex items-center justify-center bg-primary/10 font-bold text-primary" style={{ fontSize: size * 0.4 }}>
            {(player.username || "?").charAt(0).toUpperCase()}
          </div>
        </div>
      ) : (
        <div className="flex h-full w-full items-center justify-center bg-primary/10 font-bold text-primary" style={{ fontSize: size * 0.4 }}>
          {(player.username || "?").charAt(0).toUpperCase()}
        </div>
      )}
    </div>
  </div>
)

type SortBy = "total" | "average" | "balanced"
type LeaderboardEntry = { realName: string; points: number; avgPoints: number; sessions: number; correct: number }

function ResultsPanel({
  results, currentUsername, onClose, socket, gameId,
}: {
  results: FullResults; currentUsername: string; onClose: () => void
  socket: any; gameId: string | null
}) {
  const reducedMotion = useReducedMotion()
  const [tab, setTab] = useState<"ranking" | "answers" | "monthly">("ranking")
  const [minSessions, setMinSessions] = useState(1)
  const [sortBy, setSortBy] = useState<SortBy>("total")
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([])
  const [lbLoading, setLbLoading] = useState(false)

  const me = results.players.find(p => (p.username || "").toLowerCase() === currentUsername.toLowerCase())
  const myRank      = me ? results.players.indexOf(me) + 1 : null
  const myAnswers   = (me?.answers as any[]) || []
  const myCorrect   = myAnswers.filter(a => a.isCorrect === true).length
  const myIncorrect = myAnswers.filter(a => !a.isCorrect && a.selectedAnswer !== "Não respondeu" && a.selectedAnswer !== "Not answered" && a.selectedAnswer !== -1).length
  const myUnanswered = myAnswers.filter(a => a.selectedAnswer === "Não respondeu" || a.selectedAnswer === "Not answered" || a.selectedAnswer === -1).length

  // Fetch monthly leaderboard whenever tab is active or filters change
  useEffect(() => {
    if (tab !== "monthly" || !socket) return
    setLbLoading(true)
    const handler = ({ leaderboard: lb }: { history: any[]; leaderboard: LeaderboardEntry[] }) => {
      setLeaderboard(lb)
      setLbLoading(false)
    }
    ;(socket as any).once("player:history", handler)
    ;(socket as any).emit("player:getHistory", { realName: currentUsername, minSessions, sortBy })
    return () => { (socket as any).off("player:history", handler) }
  }, [tab, minSessions, sortBy, socket, currentUsername])

  return (
    <motion.div
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      className="fixed inset-0 z-[200] flex flex-col justify-end bg-black/60 backdrop-blur-sm"
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <motion.div
        initial={reducedMotion ? false : { y: "100%" }} animate={{ y: 0 }} exit={reducedMotion ? undefined : { y: "100%" }}
        transition={{ type: "spring", stiffness: 300, damping: 30 }}
        className="flex flex-col rounded-t-3xl bg-gray-900 text-white"
        style={{ maxHeight: "88vh" }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10 shrink-0">
          <div>
            <p className="text-xs text-gray-400 font-semibold uppercase tracking-widest">Results</p>
            <h2 className="text-lg font-bold leading-tight">{results.quizTitle}</h2>
          </div>
          <button onClick={onClose} aria-label="Close results" className="btn-chunky rounded-full bg-white/10 p-2 hover:bg-white/20">
            <IconX className="h-5 w-5" />
          </button>
        </div>

        {/* My stats summary */}
        {me && (
          <div className="mx-4 mt-4 mb-2 rounded-2xl bg-primary/20 border border-primary/30 px-4 py-3 grid grid-cols-4 gap-2 text-center shrink-0">
            <div><p className="text-2xl font-bold text-primary">#{myRank}</p><p className="text-[10px] text-gray-400 font-semibold">Rank</p></div>
            <div><p className="text-2xl font-bold text-white">{me.points}</p><p className="text-[10px] text-gray-400 font-semibold">pts</p></div>
            <div><p className="text-2xl font-bold text-green-400">{myCorrect}</p><p className="text-[10px] text-gray-400 font-semibold">Correct</p></div>
            <div><p className="text-2xl font-bold text-red-400">{myIncorrect}</p><p className="text-[10px] text-gray-400 font-semibold">Incorrect</p></div>
          </div>
        )}

        {/* Tabs */}
        <div className="flex gap-1 px-4 py-2 shrink-0">
          {([
            { id: "ranking",  label: `Ranking (${results.players.length})` },
            { id: "answers",  label: "My answers" },
            { id: "monthly",  label: "Monthly top" },
          ] as const).map(t => (
            <button key={t.id} onClick={() => setTab(t.id)}
              className={clsx("btn-chunky flex-1 py-2 text-xs font-semibold",
                tab === t.id ? "bg-primary text-white" : "bg-white/10 text-gray-400 hover:bg-white/15"
              )}>
              {t.label}
            </button>
          ))}
        </div>

        {/* Monthly leaderboard filters */}
        {tab === "monthly" && (
          <div className="flex items-center gap-2 px-4 pb-2 shrink-0 flex-wrap">
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] text-gray-400 font-semibold uppercase tracking-wider">Min games</span>
              {[1, 2, 3, 5].map(n => (
                <button key={n} onClick={() => setMinSessions(n)}
                  className={clsx("btn-chunky px-2.5 py-1 text-xs font-bold",
                    minSessions === n ? "bg-primary text-white" : "bg-white/10 text-gray-400 hover:bg-white/20"
                  )}>
                  {n}+
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1.5 ml-auto">
              <span className="text-[10px] text-gray-400 font-semibold uppercase tracking-wider">Sort by</span>
              {([
                { id: "total",    label: "Total" },
                { id: "average",  label: "Average" },
                { id: "balanced", label: "Balanced" },
              ] as const).map(s => (
                <button key={s.id} onClick={() => setSortBy(s.id)}
                  className={clsx("btn-chunky px-2.5 py-1 text-xs font-bold",
                    sortBy === s.id ? "bg-primary text-white" : "bg-white/10 text-gray-400 hover:bg-white/20"
                  )}>
                  {s.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Scrollable content */}
        <div className="overflow-y-auto flex-1 px-4 pb-6">
          {tab === "ranking" && (
            <div className="flex flex-col gap-1 pt-1">
              {results.players.map((p, i) => {
                const isMe = (p.username || "").toLowerCase() === currentUsername.toLowerCase()
                return (
                  <div key={i} className={clsx("flex items-center gap-3 rounded-xl px-3 py-2.5",
                    isMe ? "bg-primary/25 border border-primary/40" : "bg-white/5"
                  )}>
                    <span className={clsx("w-7 text-center font-bold shrink-0",
                      i === 0 ? "text-amber-400 text-lg" : i === 1 ? "text-gray-300 text-base" : i === 2 ? "text-amber-700 text-base" : "text-gray-500 text-sm"
                    )}>{i + 1}</span>
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary/20 font-bold text-primary text-sm">
                      {(p.username || "?").charAt(0).toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className={clsx("font-semibold text-sm truncate", isMe ? "text-white" : "text-gray-200")}>
                        {p.username}{isMe && <span className="ml-2 text-[10px] text-primary font-bold">You</span>}
                      </p>
                      {p.answers?.length > 0 && (
                        <p className="text-[10px] text-gray-500">
                          {p.answers.filter((a: any) => a.isCorrect).length}/{p.answers.length} correct
                        </p>
                      )}
                    </div>
                    <span className="font-bold text-white shrink-0">{p.points} <span className="text-[10px] text-gray-400">pts</span></span>
                  </div>
                )
              })}
            </div>
          )}
          {tab === "answers" && (
            <div className="flex flex-col gap-2 pt-1">
              {myAnswers.length === 0 ? (
                <StatusPanel compact tone="dark" title="No answers recorded yet" />
              ) : myAnswers.map((a, i) => (
                <div key={i} className={clsx("rounded-xl p-3 border",
                  a.isCorrect ? "bg-green-900/30 border-green-700/40" :
                  (a.selectedAnswer === "Não respondeu" || a.selectedAnswer === "Not answered" || a.selectedAnswer === -1) ? "bg-gray-800/60 border-gray-700/40" :
                  "bg-red-900/30 border-red-700/40"
                )}>
                  <div className="flex items-start gap-2">
                    {a.isCorrect
                      ? <IconCheck className="h-4 w-4 text-green-400 shrink-0 mt-0.5" />
                      : (a.selectedAnswer === "Não respondeu" || a.selectedAnswer === "Not answered" || a.selectedAnswer === -1)
                        ? <IconMinus className="h-4 w-4 text-gray-400 shrink-0 mt-0.5" />
                        : <IconXCircle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
                    }
                    <div className="flex-1 min-w-0">
                      <p className="text-sm text-gray-200 font-medium leading-snug">{a.questionTitle}</p>
                      <p className={clsx("text-xs mt-0.5",
                        a.isCorrect ? "text-green-400" :
                        (a.selectedAnswer === "Não respondeu" || a.selectedAnswer === "Not answered" || a.selectedAnswer === -1) ? "text-gray-500" : "text-red-400"
                      )}>{a.selectedAnswer === "Não respondeu" || a.selectedAnswer === -1 ? "Not answered" : a.selectedAnswer}</p>
                    </div>
                  </div>
                </div>
              ))}
              {myAnswers.length > 0 && (
                <div className="flex justify-center gap-6 pt-3 pb-1 border-t border-white/10 mt-1">
                  <div className="text-center"><p className="text-2xl font-bold text-green-400">{myCorrect}</p><p className="text-xs text-gray-500">Correct</p></div>
                  <div className="text-center"><p className="text-2xl font-bold text-red-400">{myIncorrect}</p><p className="text-xs text-gray-500">Incorrect</p></div>
                  {myUnanswered > 0 && <div className="text-center"><p className="text-2xl font-bold text-gray-400">{myUnanswered}</p><p className="text-xs text-gray-500">Unanswered</p></div>}
                </div>
              )}
            </div>
          )}
          {tab === "monthly" && (
            <div className="flex flex-col gap-1 pt-1">
              {lbLoading ? (
                <StatusPanel compact kind="loading" tone="dark" title="Loading monthly ranking…" />
              ) : leaderboard.length === 0 ? (
                <StatusPanel compact tone="dark" title="No players match these filters" description="Try lowering the minimum games." />
              ) : (
                <>
                  <p className="text-[10px] text-gray-500 text-center pb-1">
                    {sortBy === "total" ? "Sorted by total points" :
                     sortBy === "average" ? "Sorted by average per game" :
                     "Sorted by average × participation"}
                  </p>
                  {leaderboard.map((e, i) => {
                    const isMe = norm(e.realName) === norm(currentUsername)
                    return (
                      <div key={i} className={clsx("flex items-center gap-3 rounded-xl px-3 py-2.5",
                        isMe ? "bg-primary/25 border border-primary/40" : "bg-white/5"
                      )}>
                        <span className={clsx("w-7 text-center font-bold shrink-0",
                          i === 0 ? "text-amber-400 text-lg" : i === 1 ? "text-gray-300 text-base" : i === 2 ? "text-amber-700 text-base" : "text-gray-500 text-sm"
                        )}>{i + 1}</span>
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary/20 font-bold text-primary text-sm">
                          {(e.realName || "?").charAt(0).toUpperCase()}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className={clsx("font-semibold text-sm truncate", isMe ? "text-white" : "text-gray-200")}>
                            {e.realName}{isMe && <span className="ml-2 text-[10px] text-primary font-bold">You</span>}
                          </p>
                          <p className="text-[10px] text-gray-500">
                            {e.sessions} {e.sessions === 1 ? "game" : "games"} · avg. {e.avgPoints} pts
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="font-bold text-white text-sm">{e.points} <span className="text-[10px] text-gray-400">pts</span></p>
                          {sortBy !== "total" && <p className="text-[10px] text-gray-400">~{e.avgPoints}/game</p>}
                        </div>
                      </div>
                    )
                  })}
                </>
              )}
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>
  )
}

// normalise helper used in ResultsPanel leaderboard
const norm = (s: string) => (s || "").toLowerCase().trim().replace(/\s+/g, ' ')

const PlayerPodium = ({ data: { subject, top } }: Props) => {
  const reducedMotion                            = useReducedMotion()
  const { socket }                              = useSocket()
  const { gameId, player }                       = usePlayerStore()
  const username                                 = player?.username ?? ""
  const [apparition, setApparition]             = useState(0)
  const [particles, setParticles]               = useState<Particle[]>([])
  const [fullResults, setFullResults]           = useState<FullResults | null>(null)
  const [resultsLoading, setResultsLoading]     = useState(false)
  const [showResultsBtn, setShowResultsBtn]     = useState(false)
  const [showResultsPanel, setShowResultsPanel] = useState(false)
  const [feedbackRating, setFeedbackRating]     = useState(0)
  const [hoverRating, setHoverRating]           = useState(0)
  const [feedbackSubmitted, setFeedbackSubmitted] = useState(false)
  useEffect(() => {
    if (!feedbackSubmitted) return
    const t = setTimeout(() => setShowFeedback(false), 2500)
    return () => clearTimeout(t)
  }, [feedbackSubmitted])
  const [showFeedback, setShowFeedback]         = useState(false)
  const particleCounter = useRef(0)
  const lastReactionAt  = useRef(0)
  const animationDone   = useRef(false)
  const MAX_PARTICLES   = 14
  const THROTTLE_MS     = 280

  // ── Podium sounds — same cues as the manager's Podium.tsx ────────────────────
  const [sfxThree]  = useSound(SFX_PODIUM_THREE,  { volume: 0.2 })
  const [sfxSecond] = useSound(SFX_PODIUM_SECOND, { volume: 0.2 })
  const [sfxRoll, { stop: sfxRollStop }] = useSound(SFX_SNEAR_ROOL, { volume: 0.2 })
  const [sfxFirst]  = useSound(SFX_PODIUM_FIRST,  { volume: 0.2 })

  useEffect(() => {
    switch (apparition) {
      case 4: sfxRollStop(); sfxFirst(); break
      case 3: sfxRoll(); break
      case 2: sfxSecond(); break
      case 1: sfxThree(); break
    }
  }, [apparition, sfxFirst, sfxSecond, sfxThree, sfxRoll, sfxRollStop])

  // ── Apparition sequence (same logic as manager's Podium.tsx) ─────────────────
  useEffect(() => {
    if (animationDone.current) return
    if (top.length < 3) {
      setApparition(5)
      animationDone.current = true
      return
    }
    const delay = APPARITION_DELAYS[apparition] ?? 4000
    const t = setTimeout(() => {
      setApparition(v => {
        const next = v + 1
        if (next >= 5) animationDone.current = true
        return next
      })
    }, delay)
    return () => clearTimeout(t)
  }, [apparition, top.length])

  // Show "View Results" only after the podium reveal finished (1st place up + confetti)
  useEffect(() => {
    if (apparition < 5) return
    const t = setTimeout(() => setShowResultsBtn(true), 800)
    return () => clearTimeout(t)
  }, [apparition])

  // Rating is an optional click on the final screen (it used to pop up by itself).

  const handleFeedbackSubmit = () => {
    const rating = feedbackRating || 5
    if (gameId) (socket as any)?.emit("player:submitFeedback", { gameId, rating })
    setFeedbackSubmitted(true)
  }

  const handleFeedbackSkip = () => {
    if (gameId) (socket as any)?.emit("player:submitFeedback", { gameId, rating: 5 })
    setFeedbackSubmitted(true)
  }

  // ── Socket: receive full results ─────────────────────────────────────────────
  useEffect(() => {
    if (!socket) return
    const handler = (data: FullResults) => {
      setFullResults(data)
      setResultsLoading(false)
    }
    ;(socket as any).on("game:fullResults", handler)
    // Request on mount in case broadcast was already sent before component mounted
    if (gameId) {
      (socket as any).emit("player:requestResults", { gameId })
    }
    return () => { (socket as any).off("game:fullResults", handler) }
  }, [socket, gameId])

  // ── Socket: floating reaction particles ──────────────────────────────────────
  useEffect(() => {
    if (!socket) return
    const handler = ({ reactionUrl }: { reactionUrl: string }) => {
      const now = Date.now()
      if (now - lastReactionAt.current < THROTTLE_MS) return
      lastReactionAt.current = now
      const p: Particle = { id: ++particleCounter.current, url: reactionUrl, x: 10 + Math.random() * 80, size: 56 + Math.random() * 32, drift: (Math.random() - 0.5) * 120 }
      setParticles(prev => { const next = [...prev, p]; return next.length > MAX_PARTICLES ? next.slice(next.length - MAX_PARTICLES) : next })
      setTimeout(() => setParticles(prev => prev.filter(pt => pt.id !== p.id)), 4200)
    }
    ;(socket as any).on("game:reaction", handler)
    return () => { (socket as any).off("game:reaction", handler) }
  }, [socket])

  const fireReaction = (r: typeof REACTIONS[0]) => {
    if (socket && gameId) (socket as any).emit("player:fireReaction", { gameId, reactionUrl: r.url })
  }

  const handleResultsClick = () => {
    if (fullResults) {
      setShowResultsPanel(true)
      return
    }
    // Results not yet received — request from server
    setResultsLoading(true)
    if (socket && gameId) {
      (socket as any).emit("player:requestResults", { gameId })
      // Show panel anyway (will display loading state inside)
      setShowResultsPanel(true)
    }
  }

  const podiumHeights = ["h-[55%]", "h-[45%]", "h-[35%]"]
  const podiumColors  = ["from-amber-400 via-yellow-400 to-amber-500","from-gray-400 via-gray-300 to-gray-400","from-amber-700 via-amber-600 to-amber-800"]
  const badgeColors   = ["border-amber-300 bg-amber-200 text-amber-800","border-gray-300 bg-gray-200 text-gray-600","border-amber-600 bg-amber-500 text-amber-100"]
  const avatarSizes   = [100, 80, 72]
  // Render order: 2nd (left), 1st (center), 3rd (right) — same as manager
  const order         = top.length >= 3 ? [1, 0, 2] : top.length === 2 ? [1, 0] : [0]
  // Which apparition stage each position requires to become visible
  const showAt        = { 2: 1, 1: 2, 0: 4 } as Record<number, number>

  return (
    <>
      {/* Floating reaction particles */}
      <div className="pointer-events-none fixed inset-0 z-[160] overflow-hidden">
        <AnimatePresence>
          {particles.map(p => (
            <motion.div key={p.id} style={{ position: "absolute", bottom: reducedMotion ? 130 : 88, left: `${p.x}%` }}
              initial={reducedMotion ? false : { y: 0, opacity: 1, scale: 0.6, x: 0, rotate: -12 }}
              animate={reducedMotion ? { opacity: [1, 1, 0] } : { y: -720, opacity: [1, 1, 0.9, 0.5, 0], scale: [0.6, 1.2, 1.0, 0.85, 0.7], x: p.drift, rotate: 12 }}
              transition={{ duration: reducedMotion ? 1.6 : 3.6, ease: "easeOut" }}
            >
              {p.url.startsWith("/") ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={p.url} alt="" style={{ width: p.size, height: p.size }} className="drop-shadow-2xl" />
              ) : (
                <span style={{ fontSize: p.size * 0.75 }} className="leading-none select-none drop-shadow-2xl">{p.url}</span>
              )}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      <RevealFlash show={apparition === 4} />
      {apparition === 4 && <ConfettiRain count={60} seconds={4} />}

      {/* Spotlight effect — flares when drum roll starts (apparition >= 3) */}
      {!reducedMotion && apparition >= 3 && top.length >= 3 && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="spotlight" />
        </div>
      )}

      {apparition >= 5 && (() => {
        const players = fullResults?.players || []
        const meIdx = players.findIndex(p => norm(p.username) === norm(username))
        const me = meIdx >= 0 ? players[meIdx] : null
        const fromTop = top.findIndex(p => norm(p.username) === norm(username))
        const place = meIdx >= 0 ? meIdx + 1 : fromTop >= 0 ? fromTop + 1 : null
        const myPts = me?.points ?? (fromTop >= 0 ? top[fromTop].points : player?.points ?? 0)
        const answers: any[] = me?.answers || []
        const right = answers.filter(a => a.isCorrect === true).length
        const tier = place === 1 ? "gold" : place === 2 ? "silver" : place === 3 ? "bronze" : "none"
        const celebration = place === 1 ? "Champion! 🏆"
          : place === 2 ? "Silver medal, so close to the top! 🥈"
          : place === 3 ? "Bronze! You made the podium 🥉"
          : answers.length > 0 && right === answers.length ? "Every answer right! 🎯"
          : place !== null && place <= 10 ? "Top 10, nice run! 💪"
          : "Quiz complete, see you next round! 🙌"
        const none = (a: any) => a.selectedAnswer === "Não respondeu" || a.selectedAnswer === "Not answered" || a.selectedAnswer === -1
        return (
          <motion.section
            initial={reducedMotion ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.5 }}
            data-celebration={tier}
            className="desk-bg absolute inset-0 z-[120] flex flex-col overflow-hidden px-[4vw] pt-6 pb-24 text-[#0c2233]"
          >
            {tier !== "none" && <PodiumConfetti tier={tier} />}
            <FitBox>
            <header className="flex items-center justify-between">
              <BrandLockup />
              <span className="rounded-full bg-white px-4 py-1.5 text-sm font-bold shadow-[0_0_0_1px_#dfe7ee]">{subject} · final</span>
            </header>
            <div className="mt-6 flex min-h-0 flex-1 items-stretch gap-[2.4vw]">
              <div className="card-pop relative isolate flex flex-1 flex-col items-center justify-center overflow-hidden bg-white p-8 text-center">
                {tier !== "none" && <CelebrationBurst size={1.5} />}
                {place !== null && place <= 3 && (
                  <motion.span aria-hidden="true" className="mb-3 leading-none"
                    style={{ fontSize: place === 1 ? 72 : 56 }}
                    initial={reducedMotion ? false : { scale: 0, rotate: -25, y: -40 }}
                    animate={{ scale: 1, rotate: 0, y: 0 }}
                    transition={{ type: "spring", stiffness: 260, damping: 12, delay: 0.2 }}>
                    {["👑", "🥈", "🥉"][place - 1]}
                  </motion.span>
                )}
                <p className="text-sm font-extrabold tracking-[.25em] text-[#5d7182]">YOUR PLACE</p>
                <p className="text-[clamp(5rem,9vw,10rem)] leading-none font-black text-[#005f8a]">{place ? `${place}${place % 10 === 1 && place !== 11 ? "st" : place % 10 === 2 && place !== 12 ? "nd" : place % 10 === 3 && place !== 13 ? "rd" : "th"}` : "–"}</p>
                <p className="mt-2 text-2xl font-extrabold tabular-nums">
                  {players.length ? `of ${players.length} · ` : ""}{myPts} points
                </p>
                <div className="mt-6 flex flex-wrap justify-center gap-2">
                  {answers.length > 0 && <span className="rounded-full bg-[#e6f5fc] px-4 py-1.5 text-base font-bold text-[#005f8a]">{right} of {answers.length} right</span>}
                  <span className={clsx("chip px-4 py-1.5 text-base font-black", place !== null && place <= 3 ? "bg-[#ffd60a]" : "bg-[#e6f5fc] text-[#005f8a]")}>
                    {celebration}
                  </span>
                </div>
              </div>
              <div className="flex min-h-0 flex-[1.25] flex-col rounded-3xl bg-white p-7 shadow-[0_2px_0_#dfe7ee,0_24px_50px_-30px_rgba(12,34,51,.4)]">
                <p className="mb-3 text-xl font-extrabold">Your answers</p>
                {answers.length === 0 ? (
                  <p className="py-10 text-center text-[#5d7182]">{fullResults ? "No answers recorded." : "Loading your answers…"}</p>
                ) : (
                  <div className="flex-1">
                    <table className="w-full text-left text-base">
                      <tbody>
                        {answers.map((a, i) => (
                          <tr key={i} className="border-b border-[#dfe7ee] last:border-0">
                            <td className="w-8 py-3 pr-2 font-bold text-[#5d7182]">{i + 1}</td>
                            <td className="py-3 pr-3 font-semibold">{a.questionTitle}</td>
                            <td className={clsx("py-3 text-right font-extrabold whitespace-nowrap",
                              a.isCorrect ? "text-[#17a34a]" : none(a) ? "text-[#5d7182]" : "text-[#e21b3c]")}>
                              {a.isCorrect ? "✓ right" : none(a) ? "— no answer" : (typeof a.selectedAnswer === "string" && a.selectedAnswer.length > 2 ? `✗ ${a.selectedAnswer.slice(0, 28)}` : "✗ wrong")}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <div className="mt-5 flex flex-wrap justify-end gap-3">
                  {!feedbackSubmitted && (
                    <button onClick={() => setShowFeedback(true)} className="btn-chunky border border-[#cbdfe9] bg-white px-5 py-3 font-bold text-navy hover:bg-[#e6f5fc]">Rate this quiz</button>
                  )}
                  <button onClick={handleResultsClick} className="btn-chunky border border-[#cbdfe9] bg-white px-5 py-3 font-bold text-navy hover:bg-[#e6f5fc]">Full ranking</button>
                  <a href="/" className="rounded-xl bg-[#009edf] px-6 py-3 font-black text-white shadow-[inset_0_-4px_0_rgba(0,0,0,.18)]">Back to start</a>
                </div>
              </div>
            </div>
            </FitBox>
          </motion.section>
        )
      })()}

      {/* Podium */}
      <section className="relative mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-between pt-10" style={{ paddingBottom: "5.5rem" }}>
        <motion.h2 initial={reducedMotion ? false : { opacity: 0, y: -18 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }}
          className="text-center text-3xl font-bold text-white drop-shadow-lg md:text-4xl">{subject}</motion.h2>

        <div style={{ gridTemplateColumns: `repeat(${Math.min(top.length, 3)}, minmax(0, 1fr))` }}
          className="relative grid w-full max-w-3xl flex-1 items-end justify-center overflow-hidden gap-3 px-4">
          <WinnerRays show={apparition >= 4 && top.length > 0} className="left-1/2 top-[40%] z-0 w-[70%]" />
          {order.map((playerIdx) => {
            if (!top[playerIdx]) return null
            const player = top[playerIdx]
            const isFirst = playerIdx === 0
            const stageNeeded = showAt[playerIdx] ?? 1
            const visible = apparition >= stageNeeded

            return (
              <motion.div
                key={playerIdx}
                initial={{ y: reducedMotion ? 0 : "100%", opacity: 0 }}
                animate={{ y: visible || reducedMotion ? 0 : "100%", opacity: visible ? 1 : 0 }}
                transition={{ duration: reducedMotion ? 0 : isFirst ? 1.5 : 1, ease: isFirst ? [0.34, 1.56, 0.64, 1] : "easeOut" }}
                className={clsx("relative isolate z-20 flex flex-col items-center gap-3", podiumHeights[playerIdx])}
                style={{ zIndex: isFirst ? 30 : 20 - playerIdx }}
              >
                <PodiumAvatar player={player} size={avatarSizes[playerIdx]} first={isFirst} />

                <motion.p
                  initial={{ opacity: 0 }}
                  animate={apparition >= (isFirst ? 5 : stageNeeded) ? { opacity: 1 } : { opacity: 0 }}
                  className={clsx("line-clamp-2 max-w-full break-words text-center leading-tight font-bold text-white drop-shadow-lg",
                    isFirst ? "text-xl md:text-2xl" : "text-lg md:text-xl"
                  )}
                >
                  {abbreviateName(player.username || "")}
                </motion.p>

                <div className={clsx("flex h-full w-full flex-col items-center gap-3 rounded-t-xl pt-4 text-center shadow-2xl bg-gradient-to-b", podiumColors[playerIdx])}>
                  <div className={clsx("flex items-center justify-center rounded-full border-4 font-bold drop-shadow-md", badgeColors[playerIdx],
                    isFirst ? "h-16 w-16 text-3xl" : "h-12 w-12 text-2xl")}>
                    {playerIdx + 1}
                  </div>
                  <motion.p
                    animate={!reducedMotion && apparition >= 5 && isFirst ? { scale: [1, 1.1, 1] } : {}}
                    transition={{ duration: 0.7, ease: "easeInOut" }}
                    className={clsx("font-bold tabular-nums text-white drop-shadow-lg", isFirst ? "text-2xl" : "text-xl")}
                  >
                    <CountUp value={player.points} run={visible} duration={isFirst ? 2 : 1.3} /><span className="ml-1 text-sm opacity-60">pts</span>
                  </motion.p>
                </div>
              </motion.div>
            )
          })}
        </div>
      </section>

      {/* Reaction buttons — bottom center */}
      <div className={clsx("fixed bottom-0 left-0 right-0 z-[150] flex justify-center pb-4 pt-2 pointer-events-none", apparition < 5 && "bg-gradient-to-t from-black/40 to-transparent")}>
        <motion.div initial={reducedMotion ? false : { opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 1.8, type: "spring", stiffness: 260, damping: 22 }}
          className="pointer-events-auto flex flex-wrap items-center justify-center gap-1.5 rounded-[32px] bg-[#0c2233]/90 px-2.5 py-2 shadow-[0_8px_32px_rgba(0,0,0,0.35),0_2px_8px_rgba(0,0,0,0.25)] backdrop-blur-md max-w-[19rem] sm:max-w-none">
          {REACTIONS.map((r, i) => (
            <motion.button key={r.id}
              initial={reducedMotion ? false : { opacity: 0, y: 14, scale: 0.5 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ delay: 2 + i * 0.06, type: "spring", stiffness: 320, damping: 20 }}
              whileHover={reducedMotion ? undefined : { scale: 1.1 }} whileTap={reducedMotion ? undefined : { scale: 0.96 }}
              onClick={() => fireReaction(r)}
              title={r.label} aria-label={r.label}
              className="flex h-12 w-12 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 transition-colors">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={r.url} alt="" draggable={false}
                className={clsx("h-8 w-8 select-none", r.flag ? "rounded-full shadow-md" : "drop-shadow-lg")} />
            </motion.button>
          )).flatMap((btn, i) =>
            // Thin divider between the emoji group and the country flags
            REACTIONS[i].id === "br"
              ? [<div key="divider" className="mx-1 h-7 w-px self-center bg-white/15" />, btn]
              : [btn]
          )}
        </motion.div>
      </div>

      {/* Ver Resultados button */}
      <AnimatePresence>
        {showResultsBtn && apparition < 5 && (
          <motion.button
            initial={reducedMotion ? false : { opacity: 0, x: 25, scale: 0.88 }} animate={{ opacity: 1, x: 0, scale: 1 }} exit={reducedMotion ? undefined : { opacity: 0, x: 16 }}
            transition={{ type: "spring", stiffness: 280, damping: 22 }}
            onClick={handleResultsClick}
            className="fixed bottom-5 right-4 z-[155] flex items-center gap-2 rounded-2xl bg-primary px-4 py-2.5 text-sm font-bold text-white shadow-2xl hover:brightness-110 active:scale-[0.96] transition-[filter,transform] border border-white/20">
            <IconTrophy className="h-4 w-4" />
            {resultsLoading && !fullResults ? "Loading..." : "View Results"}
          </motion.button>
        )}
      </AnimatePresence>

      {/* Feedback overlay */}
      <AnimatePresence>
        {showFeedback && !feedbackSubmitted && (
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-[210] flex items-center justify-center bg-black/85 backdrop-blur-md"
          >
            <motion.div
              initial={reducedMotion ? false : { scale: 0.85, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={reducedMotion ? { opacity: 0 } : { scale: 0.85, opacity: 0 }}
              transition={{ type: "spring", stiffness: 300, damping: 28 }}
              className="w-full max-w-sm mx-4 rounded-3xl bg-gray-900 border border-white/10 px-6 py-8 flex flex-col items-center gap-5 shadow-2xl"
              onClick={e => e.stopPropagation()}
            >
              <p className="text-xs font-bold uppercase tracking-widest text-white/40">Rate this Quiz</p>
              <h3 className="text-xl font-bold text-white text-center">{subject}</h3>
              <div className="flex gap-3">
                {[1,2,3,4,5].map(star => (
                  <button
                    key={star}
                    onMouseEnter={() => setHoverRating(star)}
                    onMouseLeave={() => setHoverRating(0)}
                    onClick={() => setFeedbackRating(star)}
                    className="transition-transform hover:scale-125 active:scale-110"
                  >
                    <svg viewBox="0 0 24 24" className="h-10 w-10 transition-colors" fill={(hoverRating || feedbackRating) >= star ? "#fbbf24" : "none"} stroke={(hoverRating || feedbackRating) >= star ? "#fbbf24" : "#4b5563"} strokeWidth={1.5}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M11.48 3.499a.562.562 0 011.04 0l2.125 5.111a.563.563 0 00.475.345l5.518.442c.499.04.701.663.321.988l-4.204 3.602a.563.563 0 00-.182.557l1.285 5.385a.562.562 0 01-.84.61l-4.725-2.885a.563.563 0 00-.586 0L6.982 20.54a.562.562 0 01-.84-.61l1.285-5.386a.562.562 0 00-.182-.557l-4.204-3.602a.562.562 0 01.321-.988l5.518-.442a.563.563 0 00.475-.345L11.48 3.5z" />
                    </svg>
                  </button>
                ))}
              </div>
              <p className="text-sm text-white/50 h-5">
                {(hoverRating || feedbackRating) === 1 && "Poor"}
                {(hoverRating || feedbackRating) === 2 && "Fair"}
                {(hoverRating || feedbackRating) === 3 && "Good"}
                {(hoverRating || feedbackRating) === 4 && "Great"}
                {(hoverRating || feedbackRating) === 5 && "Excellent!"}
              </p>
              <div className="flex w-full gap-3 pt-1">
                <button onClick={handleFeedbackSkip} className="rounded-lg px-4 py-2 text-xs font-semibold text-white/30 hover:text-white/60 transition-colors">
                  No rating
                </button>
                <button
                  onClick={handleFeedbackSubmit}
                  disabled={feedbackRating === 0}
                  className="flex-1 rounded-xl bg-primary py-2.5 text-sm font-bold text-white hover:brightness-110 disabled:opacity-40 transition-all"
                >
                  Submit Rating
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
        {showFeedback && feedbackSubmitted && (
          <motion.div
            initial={reducedMotion ? false : { opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}
            transition={{ type: "spring", stiffness: 300, damping: 22 }}
            className="fixed inset-0 z-[210] flex items-center justify-center pointer-events-none"
          >
            <div className="rounded-2xl bg-gray-900/95 border border-white/10 px-8 py-6 text-center shadow-2xl">
              <div className="text-5xl mb-2">🎉</div>
              <p className="text-xl font-black text-white">Thank You!</p>
              <p className="text-lg font-bold text-white">Thank you for your feedback!</p>
              <p className="text-sm text-white/50 mt-1">Your rating has been saved.</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Full results panel */}
      <AnimatePresence>
        {showResultsPanel && (
          fullResults
            ? <ResultsPanel results={fullResults} currentUsername={username || ""} onClose={() => setShowResultsPanel(false)} socket={socket} gameId={gameId} />
            : (
              /* Loading / not-yet-available state */
              <motion.div
                initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                className="fixed inset-0 z-[200] flex items-end justify-center bg-black/60 backdrop-blur-sm"
                onClick={() => setShowResultsPanel(false)}
              >
                <motion.div
                  initial={reducedMotion ? false : { y: "100%" }} animate={{ y: 0 }} exit={reducedMotion ? undefined : { y: "100%" }}
                  transition={{ type: "spring", stiffness: 300, damping: 30 }}
                  className="w-full rounded-t-3xl bg-gray-900 text-white px-6 py-10 flex flex-col items-center gap-4"
                  onClick={e => e.stopPropagation()}
                >
                  <div className="h-10 w-10 rounded-full border-4 border-primary border-t-transparent animate-spin" />
                  <p className="text-white/70 text-sm font-medium">Waiting for results from server…</p>
                  <button onClick={() => setShowResultsPanel(false)} className="mt-2 rounded-lg bg-white/10 px-5 py-2 text-sm font-semibold hover:bg-white/20">Close</button>
                </motion.div>
              </motion.div>
            )
        )}
      </AnimatePresence>
    </>
  )
}

export default PlayerPodium
