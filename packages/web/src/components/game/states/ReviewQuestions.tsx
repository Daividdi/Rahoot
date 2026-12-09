"use client"
import { CommonStatusDataMap } from "@rahoot/common/types/game/status"
import { AnswerTile, Pill, StageCard, useSurface } from "@rahoot/web/components/game/ui"
import { useSocket } from "@rahoot/web/contexts/socketProvider"
import { useManagerStore } from "@rahoot/web/stores/manager"
import clsx from "clsx"

type Props = {
  data: CommonStatusDataMap["REVIEW_QUESTIONS"]
  isManager?: boolean
}

const ReviewQuestions = ({ data, isManager = false }: Props) => {
  const { socket } = useSocket()
  const { gameId } = useManagerStore()

  const { currentIndex, total, question, answers, answerImages, correct, image, responses } = data
  const correctSet = new Set(Array.isArray(correct) ? correct : [correct])
  const tv = useSurface() === "tv"

  const qText = String(question ?? "").replace(/\s+/g, " ").trim()
  const qLen = qText.length
  const totalResponses = Object.values(responses).reduce((s, v) => s + v, 0)

  const handlePrev = () => { if (gameId) (socket as any)?.emit("manager:prevReviewQuestion", { gameId }) }
  const handleNext = () => { if (gameId) (socket as any)?.emit("manager:nextReviewQuestion", { gameId }) }
  const handlePodium = () => { if (gameId) (socket as any)?.emit("manager:endReview", { gameId }) }

  const body = (
    <div className="mx-auto flex w-full max-w-[1500px] flex-1 flex-col gap-6 px-[3vw] pt-2 pb-8">
      <div className="flex items-center justify-between">
        <p className="text-lg font-extrabold tracking-[.25em] text-white/70">QUESTION REVIEW</p>
        <Pill className="text-base tabular-nums">{currentIndex + 1} / {total}</Pill>
      </div>

      <div className="flex min-h-0 flex-1 items-center justify-center gap-8">
        <h2 className={clsx("leading-tight",
          qLen > 100 ? "max-w-[62ch] text-left font-bold leading-snug" : "max-w-[70vw] text-center font-extrabold [text-wrap:balance]",
          image && "min-w-0 flex-1",
          // Long questions get a smaller size so the answers stay on screen.
          qLen > 180 ? "text-[clamp(1.15rem,1.6vw,2rem)]" : qLen > 100 ? "text-[clamp(1.3rem,2vw,2.5rem)]" : "text-[clamp(1.5rem,2.4vw,3rem)]")}>{qText}</h2>
        {image && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={image} alt="" className="max-h-[30vh] max-w-[34%] shrink-0 rounded-2xl object-contain shadow-xl" />
        )}
      </div>

      <div className="grid grid-cols-2 gap-4">
        {answers.map((answer, key) => {
          const isCorrect = correctSet.has(key)
          const count = responses[key] || 0
          const pct = totalResponses > 0 ? Math.round((count / totalResponses) * 100) : 0
          return (
            <AnswerTile
              key={key}
              index={key}
              state={isCorrect ? "correct" : "review"}
              check={<span className="rounded-full bg-black/25 px-3 py-1 text-base font-black tabular-nums">{isCorrect ? "✓ " : ""}{count} · {pct}%</span>}
            >
              <span className="flex flex-col items-start gap-1">
                {answerImages?.[key] && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={answerImages[key]!} alt="" className="max-h-16 rounded-lg object-contain" />
                )}
                {String(answer ?? "").trim()}
              </span>
            </AnswerTile>
          )
        })}
      </div>

      {isManager ? (
        <div className="flex items-center justify-between gap-3">
          <button disabled={currentIndex === 0} onClick={handlePrev}
            className="btn-chunky rounded-2xl bg-white/12 px-6 py-3 text-lg font-bold text-white hover:bg-white/20 disabled:opacity-30">← Previous</button>
          <button onClick={handlePodium}
            className="btn-chunky rounded-2xl bg-[#ffd60a] px-10 py-3 text-lg font-black text-[#0c2233] shadow-[inset_0_-4px_0_rgba(0,0,0,.18)]">🏆 Show the podium</button>
          <button disabled={currentIndex === total - 1} onClick={handleNext}
            className="btn-chunky rounded-2xl bg-white/12 px-6 py-3 text-lg font-bold text-white hover:bg-white/20 disabled:opacity-30">Next →</button>
        </div>
      ) : (
        <p className="text-center text-base font-semibold text-white/60">The host is going through the answers…</p>
      )}
    </div>
  )

  if (tv) return body
  return (
    <section className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-6 pb-8">
      <StageCard className="flex flex-1 flex-col pt-6">{body}</StageCard>
    </section>
  )
}

export default ReviewQuestions
