"use client"

import { CommonStatusDataMap } from "@rahoot/common/types/game/status"
import AnswerButton from "@rahoot/web/components/AnswerButton"
import { useEvent, useSocket } from "@rahoot/web/contexts/socketProvider"
import { usePlayerStore } from "@rahoot/web/stores/player"
import {
  ANSWERS_COLORS,
  ANSWERS_ICONS,
  SFX_ANSWERS_MUSIC,
  SFX_ANSWERS_SOUND,
} from "@rahoot/web/utils/constants"
import clsx from "clsx"
import { useParams } from "next/navigation"
import { useEffect, useState } from "react"
import useSound from "use-sound"

type Props = {
  data: CommonStatusDataMap["SELECT_ANSWER"]
}

const Answers = ({
  data: { question, answers, answerImages, image, audio, video, time, totalPlayer, multipleAnswers },
}: Props) => {
  const { gameId }: { gameId?: string } = useParams()
  const { socket } = useSocket()
  const { player } = usePlayerStore()

  const [cooldown, setCooldown] = useState(time)
  const [totalAnswer, setTotalAnswer] = useState(0)
  const [answered, setAnswered] = useState(false)
  const [selectedAnswers, setSelectedAnswers] = useState<number[]>([])

  const [sfxPop] = useSound(SFX_ANSWERS_SOUND, { volume: 0.1 })
  const [playMusic, { stop: stopMusic }] = useSound(SFX_ANSWERS_MUSIC, {
    volume: 0.2,
    interrupt: true,
    loop: true,
  })

  const handleAnswer = (answerKey: number) => () => {
    if (!player || answered) return
    socket?.emit("player:selectedAnswer", { gameId, data: { answerKey } })
    sfxPop()
    setAnswered(true)
  }

  const handleToggle = (answerKey: number) => () => {
    if (!player || answered) return
    sfxPop()
    setSelectedAnswers(prev =>
      prev.includes(answerKey) ? prev.filter(k => k !== answerKey) : [...prev, answerKey]
    )
  }

  const handleConfirm = () => {
    if (!player || answered || selectedAnswers.length === 0) return
    socket?.emit("player:selectedAnswer", { gameId, data: { answerKey: selectedAnswers } })
    sfxPop()
    setAnswered(true)
  }

  // Music plays on the host screen only (players have a player record; the host does not).
  useEffect(() => {
    if (video || audio || player) return
    playMusic()
    return () => { stopMusic() }
  }, [playMusic, player])

  // Keys 1-4 answer (single choice) or toggle (multiple choice); Enter confirms.
  useEffect(() => {
    if (!player) return
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      const n = parseInt(e.key, 10)
      if (n >= 1 && n <= answers.length) {
        if (multipleAnswers) handleToggle(n - 1)()
        else handleAnswer(n - 1)()
      } else if (e.key === "Enter" && multipleAnswers) {
        handleConfirm()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  })

  useEvent("game:cooldown", (sec) => { setCooldown(sec) })
  useEvent("game:playerAnswer", (count) => { setTotalAnswer(count); sfxPop() })

  const timePercent = Math.round((cooldown / time) * 100)
  const hasAnyAnswerImage = answerImages && answerImages.some(Boolean)

  return (
    <div className="flex h-full flex-1 flex-col justify-between">
      <div className="mx-auto inline-flex h-full w-full max-w-7xl flex-1 flex-col items-center justify-center gap-4 px-4">
        <div className="relative flex h-28 w-28 items-center justify-center">
          <svg className="absolute inset-0 -rotate-90" viewBox="0 0 100 100" fill="none">
            <circle cx="50" cy="50" r="44" stroke="rgba(255,255,255,0.12)" strokeWidth="8" />
            <circle
              cx="50" cy="50" r="44"
              stroke={timePercent > 50 ? "#009edf" : timePercent > 25 ? "#ffd60a" : "#f87171"}
              strokeWidth="8"
              strokeDasharray={`${2 * Math.PI * 44}`}
              strokeDashoffset={`${2 * Math.PI * 44 * (1 - timePercent / 100)}`}
              strokeLinecap="round"
              style={{ transition: "stroke-dashoffset 1s linear, stroke 0.5s" }}
            />
          </svg>
          <span className={clsx("relative text-4xl font-black tabular-nums", timePercent <= 25 ? "text-red-300" : "text-white")}>{cooldown}</span>
        </div>
        <h2 className="text-center text-2xl font-bold text-white drop-shadow-lg md:text-4xl lg:text-5xl [text-wrap:balance]">
          {question}
        </h2>

        {Boolean(audio) && !player && (
          <audio className="m-4 mb-2 w-auto rounded-md" src={audio} autoPlay controls />
        )}
        {Boolean(video) && !player && (
          <video className="m-4 mb-2 aspect-video max-h-60 w-auto rounded-md px-4 sm:max-h-100" src={video} autoPlay controls />
        )}
        {Boolean(image) && (
          <img alt={question} src={image} className={clsx("mb-2 w-auto rounded-xl shadow-xl px-4", hasAnyAnswerImage ? "max-h-32" : "max-h-52 sm:max-h-80")} style={{ outline: "1px solid rgba(255,255,255,0.12)" }} />
        )}
      </div>

      <div className="pb-2">
        {/* Stats bar */}
        <div className="mx-auto mb-3 flex w-full max-w-7xl items-center justify-between gap-3 px-4">
          <div />
          <div className="flex items-center gap-2 rounded-2xl bg-black/50 backdrop-blur-sm px-5 py-2.5 shadow-md">
            <span className="text-xs font-semibold text-white/60 uppercase tracking-wide">Answers</span>
            <span className="text-lg font-black text-white tabular-nums">{totalAnswer}</span>
            <span className="text-xs text-white/40">/{totalPlayer}</span>
          </div>
        </div>

        {/* Answer buttons */}
        <div className={clsx("mx-auto mb-3 grid w-full max-w-7xl gap-3 px-3", "grid-cols-2")}>
          {answers.map((answer, key) => {
            const img = answerImages?.[key]
            const isSelected = multipleAnswers && selectedAnswers.includes(key)
            return (
              <AnswerButton
                key={key}
                className={clsx(
                  ANSWERS_COLORS[key],
                  answered && "opacity-60 pointer-events-none",
                  img && "!py-3 !items-start",
                  isSelected && "ring-4 ring-white/70 brightness-110",
                )}
                icon={ANSWERS_ICONS[key]}
                hotkey={player ? key + 1 : undefined}
                onClick={multipleAnswers ? handleToggle(key) : handleAnswer(key)}
              >
                <span className="flex flex-col items-start gap-1.5 w-full">
                  {img && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={img}
                      alt=""
                      className="w-full rounded-xl object-contain shadow-lg border-2 border-white/30"
                      style={{ maxHeight: "120px" }}
                    />
                  )}
                  {answer && <span>{answer}</span>}
                </span>
              </AnswerButton>
            )
          })}
        </div>
        {player && answered && (
          <p className="mx-auto mb-2 w-full max-w-7xl rounded-xl bg-white/10 px-4 py-3 text-center text-lg font-bold text-white">
            Answer locked in. Look at the TV for the result.
          </p>
        )}
        {player && !answered && (
          <p className="mb-2 text-center text-sm font-semibold text-white/50">
            Click an answer or press {multipleAnswers ? "1-4, then Enter" : "1-4"}
          </p>
        )}
        {multipleAnswers && !answered && (
          <div className="mx-auto mb-2 flex w-full max-w-7xl justify-center px-3">
            <button
              onClick={handleConfirm}
              disabled={selectedAnswers.length === 0}
              className={clsx(
                "rounded-2xl px-10 py-3 text-base font-black text-white shadow-lg transition-all duration-150 active:scale-[0.97]",
                selectedAnswers.length > 0
                  ? "bg-white/20 hover:bg-white/30 backdrop-blur-sm"
                  : "bg-white/5 opacity-40 cursor-not-allowed"
              )}
            >
              {selectedAnswers.length === 0 ? "Select answers" : `Confirm (${selectedAnswers.length} selected)`}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

export default Answers
