"use client"

import { ManagerStatusDataMap } from "@rahoot/common/types/game/status"
import { ANSWER_HEX, AnswerTile, Pill, Shape } from "@rahoot/web/components/game/ui"
import { SFX_ANSWERS_MUSIC, SFX_RESULTS_SOUND } from "@rahoot/web/utils/constants"
import { motion, useReducedMotion } from "motion/react"
import { useEffect, useState } from "react"
import useSound from "use-sound"

type Props = {
  data: ManagerStatusDataMap["SHOW_RESPONSES"]
}

const REVEAL_SPRING = { type: "spring", stiffness: 280, damping: 18 } as const

const Responses = ({
  data: { question, answers, answerImages, responses, correct, image },
}: Props) => {
  const reduceMotion = useReducedMotion()
  const [isMusicPlaying, setIsMusicPlaying] = useState(false)
  const [sfxResults] = useSound(SFX_RESULTS_SOUND, { volume: 0.2 })
  const [playMusic, { stop: stopMusic }] = useSound(SFX_ANSWERS_MUSIC, {
    volume: 0.2,
    onplay: () => setIsMusicPlaying(true),
    onend: () => setIsMusicPlaying(false),
  })

  useEffect(() => {
    stopMusic()
    sfxResults()
  }, [responses, playMusic, stopMusic, sfxResults])

  useEffect(() => {
    if (!isMusicPlaying) playMusic()
  }, [isMusicPlaying, playMusic])

  useEffect(() => {
    stopMusic()
  }, [playMusic, stopMusic])

  const isCorrect = (k: number) => (Array.isArray(correct) ? correct.includes(k) : correct === k)
  const counts = answers.map((_, k) => Number(responses?.[k] || 0))
  const total = counts.reduce((a, b) => a + b, 0)
  const max = Math.max(1, ...counts)
  const right = counts.reduce((a, c, k) => a + (isCorrect(k) ? c : 0), 0)
  const pctRight = total > 0 ? Math.round((right / total) * 100) : 0

  return (
    <div className="flex w-full flex-1 flex-col px-[3vw] pb-[2.4vw]">
      <div className="mt-1 flex items-start justify-between gap-6">
        <h2 className="flex-1 text-center text-[clamp(1.6rem,2.2vw,3rem)] leading-tight font-extrabold [text-wrap:balance]">
          {question}
        </h2>
      </div>
      <div className="mt-3 flex justify-center gap-2">
        <Pill className="!bg-[#ffd60a] !text-[#0c2233] text-lg">{pctRight}% got it right</Pill>
        <Pill className="text-lg">{total} {total === 1 ? "answer" : "answers"}</Pill>
      </div>

      <div className="flex flex-1 items-end justify-center gap-[3vw] py-[2vw]">
        {Boolean(image) && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={image} alt="" className="mr-[2vw] max-h-[34vh] self-center rounded-2xl object-contain shadow-2xl" />
        )}
        {answers.map((_, k) => {
          const h = Math.max(4, Math.round((counts[k] / max) * 100))
          const ok = isCorrect(k)
          return (
            <div key={k} className="flex h-[38vh] w-[9vw] flex-col items-center justify-end gap-3">
              <span className="flex items-center gap-2 text-[clamp(1.6rem,2vw,2.6rem)] font-black tabular-nums">
                {counts[k]}
                {ok && <span className="text-[#7dffb0]">✓</span>}
              </span>
              <motion.div
                className="flex w-full origin-bottom items-start justify-center rounded-t-2xl pt-3"
                initial={reduceMotion ? false : { scaleY: 0.08 }}
                animate={{ scaleY: 1 }}
                transition={reduceMotion ? { duration: 0 } : { ...REVEAL_SPRING, delay: k * 0.07 }}
                style={{
                  height: `${h}%`,
                  background: ANSWER_HEX[k],
                  opacity: ok ? 1 : 0.38,
                  boxShadow: ok ? "0 0 0 5px #fff" : undefined,
                }}
              >
                {h > 18 && <Shape index={k} className="h-8 w-8" />}
              </motion.div>
            </div>
          )
        })}
      </div>

      <div className="grid grid-cols-2 gap-4">
        {answers.map((answer, key) => {
          const ok = isCorrect(key)
          return (
            <motion.div
              key={key}
              className="flex min-w-0"
              initial={ok && !reduceMotion ? { scale: 0.91, y: 10 } : false}
              animate={{ scale: 1, y: 0 }}
              transition={reduceMotion ? { duration: 0 } : { ...REVEAL_SPRING, delay: 0.12 + key * 0.07 }}
            >
              <AnswerTile
                index={key}
                state={ok ? "correct" : "dim"}
                check={ok ? <span className="chip shrink-0 bg-white px-3 py-1 text-base font-black text-[#0c2233]">✓ correct</span> : undefined}
              >
                <span className="flex w-full flex-col items-start gap-1">
                  {answerImages?.[key] && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={answerImages[key]!} alt="" className="max-h-[90px] rounded-lg border border-white/20 object-contain" />
                  )}
                  {answer && <span>{answer}</span>}
                </span>
              </AnswerTile>
            </motion.div>
          )
        })}
      </div>
    </div>
  )
}

export default Responses
