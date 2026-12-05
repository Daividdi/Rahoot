"use client"

import { CommonStatusDataMap } from "@rahoot/common/types/game/status"
import { useSurface } from "@rahoot/web/components/game/ui"
import { useEvent } from "@rahoot/web/contexts/socketProvider"
import { SFX_BOUMP_SOUND } from "@rahoot/web/utils/constants"
import clsx from "clsx"
import { useState } from "react"
import useSound from "use-sound"

type Props = {
  data: CommonStatusDataMap["SHOW_START"]
}

const Start = ({ data: { time, subject } }: Props) => {
  const tv = useSurface() === "tv"
  const [showTitle, setShowTitle] = useState(true)
  const [cooldown, setCooldown] = useState(time)
  const [sfxBoump] = useSound(SFX_BOUMP_SOUND, { volume: 0.2 })

  useEvent("game:startCooldown", () => {
    sfxBoump()
    setShowTitle(false)
  })

  useEvent("game:cooldown", (sec) => {
    sfxBoump()
    setCooldown(sec)
  })

  return (
    <section className="relative flex w-full flex-1 flex-col items-center justify-center gap-6 px-8">
      {showTitle ? (
        <>
          <p className={clsx("text-lg font-extrabold tracking-[.3em]", tv ? "text-white/60" : "text-[#5d7182]")}>GET READY</p>
          <h2 className="anim-show max-w-[70vw] text-center text-[clamp(2.5rem,4.6vw,6rem)] leading-tight font-black [text-wrap:balance]">
            {subject}
          </h2>
        </>
      ) : (
        <div className="relative grid place-items-center">
          <div
            className={clsx("aspect-square h-[clamp(10rem,22vw,20rem)] rounded-[2rem] transition-transform duration-500", tv ? "bg-[#ffd60a]" : "bg-[#009edf]")}
            style={{ transform: `rotate(${45 * (time - cooldown)}deg)` }}
          />
          <span className={clsx("absolute text-[clamp(5rem,10vw,10rem)] font-black tabular-nums", tv ? "text-[#0c2233]" : "text-white")}>
            {cooldown}
          </span>
        </div>
      )}
    </section>
  )
}

export default Start
