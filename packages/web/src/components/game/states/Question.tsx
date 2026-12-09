"use client"

import { CommonStatusDataMap } from "@rahoot/common/types/game/status"
import { useSurface } from "@rahoot/web/components/game/ui"
import { SFX_SHOW_SOUND } from "@rahoot/web/utils/constants"
import clsx from "clsx"
import { useEffect, useState } from "react"
import useSound from "use-sound"

type Props = {
  data: CommonStatusDataMap["SHOW_QUESTION"]
}

// T2: the question alone for a few seconds, so everyone reads it before racing.
const Question = ({ data: { question, image, cooldown } }: Props) => {
  const tv = useSurface() === "tv"
  const [sfxShow] = useSound(SFX_SHOW_SOUND, { volume: 0.5 })
  const [left, setLeft] = useState(cooldown)

  useEffect(() => {
    sfxShow()
  }, [sfxShow])

  useEffect(() => {
    const t = setInterval(() => setLeft((v) => Math.max(0, v - 1)), 1000)
    return () => clearInterval(t)
  }, [])

  return (
    <section className="relative flex w-full flex-1 flex-col items-center justify-center gap-[3vw] px-[6vw] pb-[4vw]">
      <h2 className={clsx(
        "anim-show max-w-[72vw] text-center leading-[1.12] font-extrabold tracking-[-.01em] [text-wrap:balance]",
        question.length > 180
          ? (tv ? "text-[clamp(1.6rem,2.4vw,3.2rem)]" : "text-[clamp(1.3rem,1.9vw,2.2rem)]")
          : question.length > 100
            ? (tv ? "text-[clamp(2rem,3.2vw,4.2rem)]" : "text-[clamp(1.6rem,2.5vw,2.8rem)]")
            : (tv ? "text-[clamp(2.4rem,4.2vw,5.6rem)]" : "text-[clamp(2rem,3.2vw,3.6rem)]"),
      )}>
        {question}
      </h2>

      {Boolean(image) && (
        // eslint-disable-next-line @next/next/no-img-element
        <img alt="" src={image} className="max-h-[34vh] w-auto rounded-2xl shadow-2xl" />
      )}

      <div className="flex flex-col items-center gap-3">
        <div className={clsx("h-2.5 w-[40vw] overflow-hidden rounded-full", tv ? "bg-white/15" : "bg-[#e3eaf0]")}>
          <div
            className={clsx("h-full rounded-full", tv ? "bg-[#ffd60a]" : "bg-[#009edf]")}
            style={{ animation: `progressBar ${cooldown}s linear forwards` }}
          />
        </div>
        <p className={clsx("text-lg font-semibold", tv ? "text-white/70" : "text-[#5d7182]")}>
          Answers open in {left} s
        </p>
      </div>
    </section>
  )
}

export default Question
