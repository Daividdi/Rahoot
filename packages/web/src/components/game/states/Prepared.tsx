import { CommonStatusDataMap } from "@rahoot/common/types/game/status"
import { ANSWER_BG, Shape, useSurface } from "@rahoot/web/components/game/ui"
import clsx from "clsx"

type Props = {
  data: CommonStatusDataMap["SHOW_PREPARED"]
}

const Prepared = ({ data: { totalAnswers, questionNumber } }: Props) => {
  const tv = useSurface() === "tv"
  return (
    <section className="anim-show relative flex w-full flex-1 flex-col items-center justify-center gap-12 px-4">
      <div className="flex flex-col items-center gap-2">
        <span className={clsx("text-lg font-extrabold tracking-[.3em]", tv ? "text-white/60" : "text-[#5d7182]")}>GET READY</span>
        <h2 className="text-center text-[clamp(3rem,5vw,6.5rem)] font-black">
          Question <span className={tv ? "text-[#ffd60a]" : "text-[#009edf]"}>{questionNumber}</span>
        </h2>
      </div>
      <div className="anim-quizz grid aspect-square w-[clamp(14rem,20vw,22rem)] grid-cols-2 gap-3 rounded-3xl bg-[#0c2233] p-4">
        {[...Array(totalAnswers)].map((_, key) => (
          <div key={key} className={clsx("button grid aspect-square place-items-center rounded-2xl", ANSWER_BG[key])}>
            <Shape index={key} className="h-1/2 w-1/2" />
          </div>
        ))}
      </div>
    </section>
  )
}

export default Prepared
