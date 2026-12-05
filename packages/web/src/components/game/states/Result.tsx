"use client"

import { CommonStatusDataMap } from "@rahoot/common/types/game/status"
import { usePlayerStore } from "@rahoot/web/stores/player"
import { useSocket } from "@rahoot/web/contexts/socketProvider"
import { SFX_RESULTS_SOUND } from "@rahoot/web/utils/constants"
import { useEffect, useState, useRef } from "react"
import useSound from "use-sound"
import { motion, AnimatePresence } from "motion/react"
import clsx from "clsx"
import { ANSWER_BG, Shape } from "@rahoot/web/components/game/ui"

type Props = {
  data: CommonStatusDataMap["SHOW_RESULT"]
}

type CorrectAnswerData = {
  question: string
  answers: string[]
  answerImages?: (string | null)[]
  correct: number | number[]
}

// ── Streak helpers ──────────────────────────────────────────────────────────
const getStreak = (): number => {
  try { return parseInt(sessionStorage.getItem("rahoot_streak") || "0") } catch { return 0 }
}
const saveStreak = (n: number) => {
  try { sessionStorage.setItem("rahoot_streak", String(n)) } catch {}
}

// ── Streak sub-messages ──────────────────────────────────────────────────────
const STREAK_MSGS: Record<number, string> = {
  2: "2 in a row! On fire!",
  3: "3 in a row! Hat-trick!",
  4: "4 streak! Unstoppable!",
  5: "LEGENDARY 5-streak!",
}
const getStreakMsg = (streak: number): string | null =>
  streak >= 5 ? STREAK_MSGS[5] : STREAK_MSGS[streak] ?? null

const Result = ({ data: { correct, message, points, myPoints, rank, aheadOfMe, partial } }: Props) => {
  const player = usePlayerStore()
  const { socket } = useSocket()
  const [correctAnswer, setCorrectAnswer] = useState<CorrectAnswerData | null>(null)
  const [streak, setStreak] = useState(0)
  const [displayPoints, setDisplayPoints] = useState(0)
  const [sfxResults] = useSound(SFX_RESULTS_SOUND, { volume: 0.2 })
  const initialized = useRef(false)

  useEffect(() => {
    if (initialized.current) return
    initialized.current = true
    player.updatePoints(myPoints)
    sfxResults()
    const prev = getStreak()
    const next = (correct && !partial) ? prev + 1 : 0
    saveStreak(next)
    setStreak(next)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Count-up for points
  useEffect(() => {
    if ((!correct && !partial) || !points) return
    let current = 0
    const step = Math.max(1, Math.ceil(points / 24))
    const timer = setInterval(() => {
      current = Math.min(current + step, points)
      setDisplayPoints(current)
      if (current >= points) clearInterval(timer)
    }, 35)
    return () => clearInterval(timer)
  }, [correct, points])

  useEffect(() => {
    if (!socket) return
    const handler = (data: CorrectAnswerData) => setCorrectAnswer(data)
    socket.on("game:correctAnswer" as any, handler)
    return () => { socket.off("game:correctAnswer" as any, handler) }
  }, [socket])

  const isPartial = !!partial
  const headline = isPartial ? "Partly right" : correct ? "Correct!" : "Not this time"
  const streakMsg = correct ? getStreakMsg(streak) : null
  const rankLabel = rank === 1 ? "1st" : rank === 2 ? "2nd" : rank === 3 ? "3rd" : `${rank}th`
  const bg = isPartial
    ? "linear-gradient(160deg,#d89e00 0%,#a86f00 100%)"
    : correct ? "linear-gradient(160deg,#0f9d58 0%,#0b7a43 100%)" : "linear-gradient(160deg,#e21b3c 0%,#a3112a 100%)"
  const correctList: number[] = correctAnswer
    ? (Array.isArray(correctAnswer.correct) ? correctAnswer.correct : [correctAnswer.correct])
    : []

  return (
    <section className="relative flex w-full flex-1 flex-col items-center justify-center gap-5 px-6 pb-12 text-white">
      <motion.div className="fixed inset-0 -z-10" style={{ background: bg }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.35 }} />

      <motion.div
        initial={{ scale: 0, rotate: -25 }}
        animate={{ scale: 1, rotate: 0 }}
        transition={{ type: "spring", stiffness: 350, damping: 16 }}
      >
        {correct || isPartial ? (
          <svg viewBox="0 0 24 24" className="h-[clamp(6rem,9vw,10rem)] w-[clamp(6rem,9vw,10rem)]" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round"><circle cx="12" cy="12" r="10" /><path d="m7 12.5 3.2 3.2L17 9" /></svg>
        ) : (
          <svg viewBox="0 0 24 24" className="h-[clamp(6rem,9vw,10rem)] w-[clamp(6rem,9vw,10rem)]" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round"><circle cx="12" cy="12" r="10" /><path d="M8.5 8.5l7 7M15.5 8.5l-7 7" /></svg>
        )}
      </motion.div>

      <motion.h2
        initial={{ opacity: 0, y: 18, scale: 0.88 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: "spring", stiffness: 300, damping: 20, delay: 0.12 }}
        className="text-center text-[clamp(3rem,4.6vw,6rem)] leading-none font-black"
      >
        {headline}
      </motion.h2>

      {(correct || isPartial) && (
        <motion.p
          initial={{ scale: 0.4, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: "spring", stiffness: 420, damping: 16, delay: 0.3 }}
          className="text-[clamp(2.4rem,3.4vw,4.4rem)] leading-none font-black tabular-nums"
        >
          + {displayPoints}
        </motion.p>
      )}

      {(streakMsg || message) && (
        <p className="text-xl font-semibold text-white/85">{streakMsg ?? message}</p>
      )}

      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.45 }}
        className="flex flex-wrap items-center justify-center gap-3"
      >
        {streak >= 2 && (
          <span className="inline-flex items-center gap-2 rounded-full bg-white/18 px-5 py-2 text-lg font-black text-[#ffe27a]">🔥 {streak} in a row</span>
        )}
        {isPartial && partial && (
          <span className="rounded-full bg-white/18 px-5 py-2 text-lg font-black">{partial.got}/{partial.total} right answers</span>
        )}
        <span className="rounded-full bg-white/18 px-5 py-2 text-lg font-black">You are {rankLabel}</span>
        <span className="rounded-full bg-white/18 px-5 py-2 text-lg font-black tabular-nums">{myPoints} pts</span>
      </motion.div>

      {aheadOfMe && (
        <p className="text-lg font-semibold text-white/85">Next one to catch: <b className="text-white">{aheadOfMe}</b></p>
      )}

      <AnimatePresence>
        {correctAnswer && !correct && correctList.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.55 }}
            className="mt-3 flex flex-col items-center gap-3"
          >
            <p className="text-sm font-extrabold tracking-[.25em] text-white/75">THE RIGHT ANSWER WAS</p>
            <div className="flex flex-wrap justify-center gap-3">
              {correctList.map((ci) => (
                <div key={ci} className="flex items-center gap-3 rounded-2xl bg-white px-6 py-4 text-xl font-extrabold text-[#0c2233] shadow-xl">
                  <span className={clsx("grid h-10 w-10 place-items-center rounded-lg", ANSWER_BG[ci])}><Shape index={ci} className="h-5 w-5" /></span>
                  {correctAnswer.answerImages?.[ci] && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={correctAnswer.answerImages[ci]!} alt="" className="max-h-16 rounded-lg object-contain" />
                  )}
                  {correctAnswer.answers[ci]}
                </div>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  )
}

export default Result
