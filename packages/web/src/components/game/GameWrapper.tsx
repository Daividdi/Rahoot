"use client"

import { STATUS, Status } from "@rahoot/common/types/game/status"
import FitBox from "@rahoot/web/components/game/FitBox"
import BrandLockup from "@rahoot/web/components/BrandLockup"
import Loader from "@rahoot/web/components/Loader"
import { Avatar, Kbd, Logo, Pill, ProgressDots, SurfaceProvider } from "@rahoot/web/components/game/ui"
import { useEvent, useSocket } from "@rahoot/web/contexts/socketProvider"
import { usePlayerStore } from "@rahoot/web/stores/player"
import { useQuestionStore } from "@rahoot/web/stores/question"
import { MANAGER_SKIP_BTN } from "@rahoot/web/utils/constants"
import clsx from "clsx"
import { PropsWithChildren, useEffect, useRef, useState } from "react"

type Props = PropsWithChildren & {
  statusName: Status | undefined
  onNext?: () => void
  manager?: boolean
  autoPlay?: boolean
  countdown?: { remaining: number; action: string | null } | null
  onToggleAutoPlay?: () => void
  lobby?: boolean
}

// Screens that draw their own header.
const OWN_HEADER = new Set<string>([STATUS.SHOW_ROOM, STATUS.FINISHED])

const GameWrapper = ({ children, statusName, onNext, manager, autoPlay, countdown, onToggleAutoPlay, lobby }: Props) => {
  const { isConnected } = useSocket()
  const { player } = usePlayerStore()
  const { questionStates, setQuestionStates } = useQuestionStore()
  const [isDisabled, setIsDisabled] = useState(false)
  const next = statusName ? MANAGER_SKIP_BTN[statusName] : null
  const tv = Boolean(manager)

  useEvent("game:updateQuestion", ({ current, total }) => {
    setQuestionStates({ current, total })
  })

  // Streak is kept by the Result screen in sessionStorage; display only.
  const [streak, setStreak] = useState(0)
  useEffect(() => {
    setIsDisabled(false)
    try { setStreak(parseInt(sessionStorage.getItem("rahoot_streak") || "0") || 0) } catch {}
  }, [statusName])

  const handleNext = () => {
    setIsDisabled(true)
    onNext?.()
  }

  // Host keys: Space/Enter = next step, F = full screen.
  const nextRef = useRef<() => void>(() => {})
  nextRef.current = () => { if (next && !isDisabled) handleNext() }
  useEffect(() => {
    if (!tv) return
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLButtonElement) return
      if (e.code === "Space" || e.key === "Enter") { e.preventDefault(); nextRef.current() }
      else if (e.key === "f" || e.key === "F") {
        if (document.fullscreenElement) document.exitFullscreen?.()
        else document.documentElement.requestFullscreen?.().catch(() => {})
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [tv])

  const showHeader = !(tv && statusName && OWN_HEADER.has(statusName))
  const showNextBtn = next && statusName !== STATUS.SHOW_ROOM
  // Every in-game screen fits the window; the lobby keeps scrolling (long player lists).
  // The podium (FINISHED) lays itself out to the window on both screens.
  const fit = Boolean(statusName) && statusName !== STATUS.SHOW_ROOM && statusName !== STATUS.FINISHED && !lobby

  return (
    <SurfaceProvider surface={tv ? "tv" : "pc"}>
      <section className={clsx(
        "relative flex w-full flex-col overflow-x-clip",
        fit || statusName === STATUS.FINISHED ? "h-dvh overflow-hidden" : "min-h-dvh",
        tv ? "stage-bg text-white" : "desk-bg text-[#0c2233]",
      )}>
        {!isConnected && statusName && (
          <div role="status" className="fixed inset-x-0 top-0 z-[300] flex items-center justify-center gap-2 bg-amber-400 px-4 py-2 text-sm font-bold text-gray-900 shadow-lg">
            <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-gray-900" />
            Connection lost. Reconnecting...
          </div>
        )}

        {!isConnected && !statusName ? (
          <div className="flex h-full w-full flex-1 flex-col items-center justify-center gap-4">
            <Loader tone={tv ? "dark" : "light"} />
            <h1 className={clsx("text-4xl font-bold", tv ? "text-white" : "text-[#0c2233]")}>Connecting...</h1>
          </div>
        ) : (
          <>
            {showHeader && (
              <header className="relative z-40 flex w-full items-center justify-between gap-4 px-8 pt-6 pb-2">
                <div className="flex min-w-0 items-center gap-4">
                  {questionStates && !lobby && statusName !== STATUS.REVIEW_QUESTIONS ? (
                    <>
                      <Pill light={!tv}>Question {questionStates.current} of {questionStates.total}</Pill>
                      <ProgressDots current={questionStates.current} total={questionStates.total || 0} light={!tv} />
                    </>
                  ) : (
                    tv ? <Logo /> : <BrandLockup />
                  )}
                </div>

                {tv ? (
                  <div className="flex items-center gap-2">
                    {countdown && countdown.remaining > 0 && (
                      <Pill className="tabular-nums"><span className="text-[#ffd60a]">Auto in {countdown.remaining}s</span></Pill>
                    )}
                    {onToggleAutoPlay && (
                      <button
                        onClick={onToggleAutoPlay}
                        className={clsx(
                          "rounded-full px-4 py-1.5 text-sm font-bold transition-colors",
                          autoPlay ? "bg-[#ffd60a] text-[#0c2233]" : "bg-white/12 text-white/80 hover:bg-white/20",
                        )}
                      >
                        {autoPlay ? "⏸ Auto" : "▶ Auto"}
                      </button>
                    )}
                    {showNextBtn && (
                      <button
                        onClick={handleNext}
                        className={clsx(
                          "inline-flex items-center gap-2 rounded-full bg-white px-5 py-1.5 text-sm font-extrabold text-[#0c2233] shadow-lg transition hover:brightness-95",
                          isDisabled && "pointer-events-none opacity-50",
                        )}
                      >
                        {next} <Kbd className="text-sm">Space</Kbd>
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    {streak >= 2 && (
                      <Pill light className="text-[#c2410c]">
                        <span className="streak-flame" style={{ fontSize: `${Math.min(14 + streak * 2, 22)}px` }}>🔥</span>
                        <span className="tabular-nums">{streak} in a row</span>
                      </Pill>
                    )}
                    <Pill light className="tabular-nums">{player?.points ?? 0} pts</Pill>
                    <Pill light className="!pl-1.5">
                      <Avatar name={player?.username || "?"} url={(player as any)?.avatarUrl} size={26} />
                      {player?.username}
                    </Pill>
                  </div>
                )}
              </header>
            )}

            <div className="relative z-10 flex min-h-0 w-full flex-1 flex-col">
              <FitBox enabled={fit}>{children}</FitBox>
            </div>
          </>
        )}
      </section>
    </SurfaceProvider>
  )
}

export default GameWrapper
