"use client"

import { CommonStatusDataMap } from "@rahoot/common/types/game/status"
import CelebrationBurst from "@rahoot/web/components/game/CelebrationBurst"
import { usePlayerStore } from "@rahoot/web/stores/player"
import { useQuestionStore } from "@rahoot/web/stores/question"
import { useSocket } from "@rahoot/web/contexts/socketProvider"
import { SFX_RESULTS_SOUND } from "@rahoot/web/utils/constants"
import { useEffect, useState, useRef } from "react"
import useSound from "use-sound"
import { animate, motion, AnimatePresence, useMotionValue, useReducedMotion, useTransform } from "motion/react"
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

const RIGHT_HEADLINES = ["Nailed it! 🎯", "Right on! ⚡", "You got it! ✨"]
const WRONG_HEADLINES = ["So close! 💪", "Keep swinging! 🙌", "Next one's yours! ⚡"]

function recordStreak(gameId: string | null, round: number | undefined, correct: boolean) {
  const first = correct ? 1 : 0
  if (!gameId || !round) return first
  try {
    const previousRound = sessionStorage.getItem("rahoot_streak_round")
    const previousCount = Number(sessionStorage.getItem("rahoot_streak")) || 0
    if (previousRound === `${gameId}:${round}` && previousCount > 0 && correct) return previousCount
    const next = previousRound === `${gameId}:${round - 1}` && correct ? previousCount + 1 : first
    sessionStorage.setItem("rahoot_streak", String(next))
    sessionStorage.setItem("rahoot_streak_round", `${gameId}:${round}`)
    return next
  } catch {
    return first
  }
}

function streakMessage(streak: number) {
  if (streak >= 5) return "Legendary run. Keep it rolling!"
  if (streak === 4) return "You're on a roll!"
  if (streak === 3) return "That's a quiz hat-trick!"
  if (streak === 2) return "The streak starts here."
  return null
}

const Result = ({ data: { correct, message, points, myPoints, rank, aheadOfMe, partial } }: Props) => {
  const gameId = usePlayerStore(state => state.gameId)
  const updatePoints = usePlayerStore(state => state.updatePoints)
  const round = useQuestionStore(state => state.questionStates?.current)
  const reducedMotion = useReducedMotion()
  const isPartial = Boolean(partial)
  const isCorrect = correct && !isPartial
  const { socket } = useSocket()
  const [correctAnswer, setCorrectAnswer] = useState<CorrectAnswerData | null>(null)
  const [streak, setStreak] = useState(0)
  const pointsValue = useMotionValue(reducedMotion ? points : 0)
  const displayPoints = useTransform(pointsValue, value => `+${Math.round(value).toLocaleString("en-US")}`)
  const [sfxResults] = useSound(SFX_RESULTS_SOUND, { volume: 0.2 })
  const playedSound = useRef(false)
  useEffect(() => {
    updatePoints(myPoints)
  }, [myPoints, updatePoints])

  useEffect(() => {
    if (playedSound.current) return
    playedSound.current = true
    sfxResults()
  }, [sfxResults])

  useEffect(() => {
    setStreak(recordStreak(gameId, round, isCorrect))
  }, [gameId, isCorrect, round])

  useEffect(() => {
    const animation = animate(pointsValue, points, { duration: reducedMotion ? 0 : 0.62, ease: "easeOut" })
    return () => animation.stop()
  }, [points, pointsValue, reducedMotion])

  useEffect(() => {
    if (!socket) return
    const handler = (data: CorrectAnswerData) => setCorrectAnswer(data)
    socket.on("game:correctAnswer" as any, handler)
    return () => { socket.off("game:correctAnswer" as any, handler) }
  }, [socket])

  const headlineIndex = Math.max(0, (round ?? 1) - 1) % RIGHT_HEADLINES.length
  const headline = isPartial ? "Partly right! ✨" : (isCorrect ? RIGHT_HEADLINES : WRONG_HEADLINES)[headlineIndex]
  const detail = streakMessage(streak) ?? (
    isPartial ? "You spotted some of the right answers."
      : isCorrect && message === "Nice!" ? "Keep that momentum going."
      : !isCorrect && message === "Too bad" ? "Take a breath. There's more to play."
      : message
  )
  const rankLabel = rank === 1 ? "1st" : rank === 2 ? "2nd" : rank === 3 ? "3rd" : `${rank}th`
  const background = isPartial
    ? "radial-gradient(ellipse at top,#a76b00,#644100 75%)"
    : isCorrect ? "radial-gradient(ellipse at top,#26890c,#155020 75%)"
      : "radial-gradient(ellipse at top,#ca1535,#86152a 75%)"
  const correctList: number[] = correctAnswer
    ? (Array.isArray(correctAnswer.correct) ? correctAnswer.correct : [correctAnswer.correct])
    : []

  return (
    <section className="relative flex w-full flex-1 flex-col items-center justify-center gap-5 px-6 pb-12 text-white">
      <div className="fixed inset-0 -z-10" style={{ background }} />

      <div className="relative">
        {isCorrect && <CelebrationBurst />}
        <motion.div
          aria-hidden="true"
          initial={reducedMotion || (!isCorrect && !isPartial) ? false : { scale: 0.66, rotate: -14 }}
          animate={!reducedMotion && !isCorrect && !isPartial ? { x: [0, -7, 6, -3, 2, 0] } : { scale: 1, rotate: 0 }}
          transition={isCorrect || isPartial ? { type: "spring", stiffness: 330, damping: 17 } : { duration: 0.36 }}
          className={clsx(
            "relative z-20 grid size-[clamp(6rem,9vw,9rem)] place-items-center rounded-[2rem] border-4 border-white/65 shadow-[inset_0_-6px_0_rgba(0,0,0,.16),0_14px_28px_-13px_rgba(0,0,0,.45)]",
            isPartial ? "bg-[#ffd60a] text-[#0c2233]" : isCorrect ? "bg-[#ecffc4] text-[#18550a]" : "bg-[#ffe9ed] text-[#8f172b]",
          )}
        >
          <svg viewBox="0 0 24 24" className="size-3/5" fill="none" stroke="currentColor" strokeWidth="2.7" strokeLinecap="round" strokeLinejoin="round">
            {isCorrect || isPartial ? <path d="m5 12.5 4.2 4.2L19 7" /> : <path d="m7 7 10 10M17 7 7 17" />}
          </svg>
        </motion.div>
      </div>

      <motion.h2
        initial={reducedMotion ? false : { opacity: 0, y: 18, scale: 0.88 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: "spring", stiffness: 300, damping: 20, delay: 0.12 }}
        className="text-center text-[clamp(3rem,4.6vw,6rem)] leading-none font-black"
      >
        {headline}
      </motion.h2>

      {(correct || isPartial) && (
        <motion.p
          initial={reducedMotion ? false : { scale: 0.75, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: "spring", stiffness: 420, damping: 16, delay: 0.3 }}
          className="text-[clamp(2.4rem,3.4vw,4.4rem)] leading-none font-black tabular-nums"
        >
          <motion.span aria-hidden="true">{displayPoints}</motion.span>
          <span className="sr-only">{points.toLocaleString("en-US")} points this round</span>
        </motion.p>
      )}

      {detail && <p className="text-center text-xl font-semibold text-white/90">{detail}</p>}

      <motion.div
        initial={reducedMotion ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.45 }}
        className="flex flex-wrap items-center justify-center gap-3"
      >
        {streak >= 2 && (
          <span className="chip gap-2 bg-white/18 px-5 py-2 text-lg font-black text-[#ffe27a]">🔥 {streak} in a row</span>
        )}
        {isPartial && partial && (
          <span className="chip bg-white/18 px-5 py-2 text-lg font-black">{partial.got}/{partial.total} right answers</span>
        )}
        <span className="chip bg-white/18 px-5 py-2 text-lg font-black">You are {rankLabel}</span>
        <span className="chip bg-white/18 px-5 py-2 text-lg font-black tabular-nums">{myPoints} pts</span>
      </motion.div>

      {aheadOfMe && (
        <p className="text-lg font-semibold text-white/85">Next one to catch: <b className="text-white">{aheadOfMe}</b></p>
      )}

      <AnimatePresence>
        {correctAnswer && !correct && correctList.length > 0 && (
          <motion.div
            initial={reducedMotion ? false : { opacity: 0, y: 16 }}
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
