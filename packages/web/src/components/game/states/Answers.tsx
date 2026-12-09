"use client"

import { CommonStatusDataMap } from "@rahoot/common/types/game/status"
import { AnswerTile, Pill, Ring, useSurface } from "@rahoot/web/components/game/ui"
import { useEvent, useSocket } from "@rahoot/web/contexts/socketProvider"
import { usePlayerStore } from "@rahoot/web/stores/player"
import { SFX_ANSWERS_MUSIC, SFX_ANSWERS_SOUND } from "@rahoot/web/utils/constants"
import clsx from "clsx"
import { motion, useReducedMotion } from "motion/react"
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
  const tv = useSurface() === "tv"
  const reduceMotion = useReducedMotion()

  const [cooldown, setCooldown] = useState(time)
  const [totalAnswer, setTotalAnswer] = useState(0)
  const [answered, setAnswered] = useState(false)
  const [chosen, setChosen] = useState<number[]>([])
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
    setChosen([answerKey])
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
    setChosen(selectedAnswers)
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

  const tileContent = (key: number, answer: string) => {
    const img = answerImages?.[key]
    return (
      <span className="flex w-full flex-col items-start gap-2">
        {img && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={img} alt="" className="max-h-[110px] w-full rounded-xl border-2 border-white/30 bg-white/10 object-contain" />
        )}
        {answer && <span>{answer}</span>}
      </span>
    )
  }

  // ── TV (T3) ────────────────────────────────────────────────────────────────
  if (tv) {
    const hasMedia = Boolean(image || video || audio)
    const timeRunningOut = cooldown > 0 && cooldown <= 5
    const pulse = timeRunningOut && !reduceMotion
    return (
      <div className="flex w-full flex-1 flex-col px-[3vw] pb-[2.4vw]">
        {hasMedia && (
          <h2 className={clsx("mx-auto mt-2 max-w-[80vw] text-center leading-tight font-extrabold [text-wrap:balance]", question.length > 180 ? "text-[clamp(1.2rem,1.7vw,2.2rem)]" : "text-[clamp(1.6rem,2.3vw,3rem)]")}>
            {question}
          </h2>
        )}
        <div className="flex flex-1 items-center gap-[2.5vw] py-[1.6vw]">
          <motion.div
            className={clsx("shrink-0 rounded-full", timeRunningOut && "bg-[#e21b3c]/20 ring-4 ring-[#ff5a6e]/65")}
            initial={false}
            animate={{ scale: pulse ? [1, 1.07, 1] : 1 }}
            transition={pulse ? { duration: 1, repeat: Infinity, ease: "easeInOut" } : { duration: 0 }}
          >
            <Ring value={cooldown} max={time} size={150} />
          </motion.div>
          <div className="flex min-h-0 flex-1 items-center justify-center self-stretch">
            {hasMedia ? (
              <div className="flex h-full max-h-[46vh] w-full items-center justify-center rounded-3xl border border-white/15 bg-white/8 p-4">
                {Boolean(image) && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img alt="" src={image} className="max-h-full max-w-full rounded-xl object-contain" />
                )}
                {Boolean(video) && (
                  <video className="aspect-video max-h-full rounded-xl" src={video} autoPlay controls />
                )}
                {Boolean(audio) && !video && (
                  <audio className="w-2/3" src={audio} autoPlay controls />
                )}
              </div>
            ) : (
              <h2 className={clsx("max-w-[62vw] text-center leading-[1.12] font-extrabold [text-wrap:balance]", question.length > 180 ? "text-[clamp(1.5rem,2.2vw,2.9rem)]" : question.length > 100 ? "text-[clamp(1.9rem,2.9vw,3.8rem)]" : "text-[clamp(2.2rem,3.6vw,4.8rem)]")}>
                {question}
              </h2>
            )}
          </div>
          <div className="flex w-[9vw] shrink-0 flex-col items-center">
            <span className="text-[clamp(3rem,4vw,5.5rem)] leading-none font-black tabular-nums">{totalAnswer}</span>
            <span className="mt-1 text-lg font-bold text-white/70">of {totalPlayer} answered</span>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-4">
          {answers.map((answer, key) => (
            <AnswerTile key={key} index={key} big hotkey={key + 1}>{tileContent(key, answer)}</AnswerTile>
          ))}
        </div>
      </div>
    )
  }

  // ── Player PC (J3) ─────────────────────────────────────────────────────────
  const pct = time > 0 ? Math.max(0, Math.min(100, (cooldown / time) * 100)) : 0
  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-1 flex-col px-[4vw] pb-8">
      <h2 className={clsx("mx-auto mt-4 max-w-[70vw] text-center leading-tight font-extrabold [text-wrap:balance]", question.length > 180 ? "text-[clamp(1.2rem,1.7vw,2rem)]" : "text-[clamp(1.6rem,2.5vw,3rem)]")}>
        {question}
      </h2>
      <div className="mx-auto mt-5 flex w-[50vw] items-center gap-3">
        <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-[#e3eaf0]">
          <div className={clsx("h-full rounded-full transition-[width] duration-1000 ease-linear", pct > 25 ? "bg-[#009edf]" : "bg-[#e21b3c]")} style={{ width: `${pct}%` }} />
        </div>
        <Pill className="!bg-[#0c2233] tabular-nums">{cooldown} s</Pill>
      </div>

      {Boolean(image) && (
        // eslint-disable-next-line @next/next/no-img-element
        <img alt="" src={image} className="mx-auto mt-5 max-h-[24vh] w-auto rounded-2xl shadow-lg" />
      )}

      <div className="mt-7 grid flex-1 auto-rows-fr grid-cols-2 gap-5">
        {answers.map((answer, key) => {
          const isChosen = chosen.includes(key)
          const isSelected = multipleAnswers && selectedAnswers.includes(key)
          return (
            <AnswerTile
              key={key}
              index={key}
              big
              hotkey={key + 1}
              selected={isSelected || (answered && isChosen)}
              state={answered && !isChosen ? "dim" : "normal"}
              onClick={answered ? undefined : (multipleAnswers ? handleToggle(key) : handleAnswer(key))}
            >
              {tileContent(key, answer)}
            </AnswerTile>
          )
        })}
      </div>

      {answered ? (
        <div className="anim-rise mx-auto mt-6 flex items-center gap-3 rounded-2xl bg-[#0c2233] px-7 py-4 text-xl font-bold text-white shadow-xl">
          <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="#7dffb0" strokeWidth="2.6" strokeLinecap="round"><circle cx="12" cy="12" r="10" /><path d="m7 12.5 3.2 3.2L17 9" /></svg>
          Answer locked in. Look at the TV for the result.
        </div>
      ) : multipleAnswers ? (
        <div className="mt-6 flex items-center justify-center gap-4">
          <span className="text-base font-semibold text-[#5d7182]">Pick every right answer (1–4), then confirm</span>
          <button
            onClick={handleConfirm}
            disabled={selectedAnswers.length === 0}
            className="btn-chunky rounded-2xl bg-[#009edf] px-8 py-3 text-lg font-black text-white"
          >
            {selectedAnswers.length === 0 ? "Confirm" : `Confirm (${selectedAnswers.length}) · Enter`}
          </button>
        </div>
      ) : (
        <p className="mt-5 text-center text-base font-semibold text-[#5d7182]">
          Click or press 1–4 · faster answers earn more points
        </p>
      )}
    </div>
  )
}

export default Answers
