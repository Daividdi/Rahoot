"use client"
import { abbreviateName } from "@rahoot/web/utils/abbreviateName"

import { ManagerStatusDataMap } from "@rahoot/common/types/game/status"
import CelebrationBurst from "@rahoot/web/components/game/CelebrationBurst"
import { ConfettiRain, CountUp, Crown, RevealFlash, SuspenseGlow, WinnerRays } from "@rahoot/web/components/game/PodiumFx"
import {
  SFX_PODIUM_FIRST,
  SFX_PODIUM_SECOND,
  SFX_PODIUM_THREE,
  SFX_SNEAR_ROOL,
} from "@rahoot/web/utils/constants"
import clsx from "clsx"
import { useEffect, useState, useRef } from "react"
import useSound from "use-sound"
import { motion, AnimatePresence, useReducedMotion } from "motion/react"
import { Avatar, Logo, Pill } from "@rahoot/web/components/game/ui"

import { useRouter } from "next/navigation"
import { useSocket } from "@rahoot/web/contexts/socketProvider"
import { useManagerStore } from "@rahoot/web/stores/manager"

type Props = {
  data: ManagerStatusDataMap["FINISHED"]
}

// No REACTIONS constant needed on manager side — buttons live on player side only

type Particle = {
  id: number
  url: string
  x: number
  delay: number
  size: number
  drift: number
}

const Podium = ({ data: { subject, top, questions } }: Props) => {
  const [apparition, setApparition] = useState(0)
  const reduceMotion = useReducedMotion()

  const router = useRouter()
  const { socket } = useSocket()
  const { gameId } = useManagerStore()
  const [fullReport, setFullReport] = useState<any[]>([])
  const hasSaved = useRef(false)
  const [showQuestionPanel, setShowQuestionPanel] = useState(false)
  const animationDone = useRef(false)

  // Reactions state
  const [particles, setParticles] = useState<Particle[]>([])
  const particleCounter = useRef(0)
  const lastReactionAt = useRef(0)
  const MAX_PARTICLES = 14
  const REACTION_THROTTLE_MS = 280

  useEffect(() => {
    if (socket) {
      const handler = (playersData: any) => setFullReport(playersData);
      (socket as any).on("manager:fullReport", handler);
      return () => { (socket as any).off("manager:fullReport", handler); };
    }
  }, [socket]);

  const [sfxtThree] = useSound(SFX_PODIUM_THREE, { volume: 0.2 })
  const [sfxSecond] = useSound(SFX_PODIUM_SECOND, { volume: 0.2 })
  const [sfxRool, { stop: sfxRoolStop }] = useSound(SFX_SNEAR_ROOL, { volume: 0.2 })
  const [sfxFirst] = useSound(SFX_PODIUM_FIRST, { volume: 0.2 })

  useEffect(() => {
    switch (apparition) {
      case 4: sfxRoolStop(); sfxFirst(); break;
      case 3: sfxRool(); break;
      case 2: sfxSecond(); break;
      case 1: sfxtThree(); break;
    }
  }, [apparition, sfxFirst, sfxSecond, sfxtThree, sfxRool, sfxRoolStop])

  useEffect(() => {
    if (animationDone.current) return
    if (top.length < 3) {
      setApparition(5)
      animationDone.current = true
      return
    }
    const delays = [3000, 4000, 3000, 7000, 4000, 99999]
    const delay = delays[apparition] || 4000
    const timer = setTimeout(() => {
      if (apparition <= 6) {
        setApparition(v => {
          const next = v + 1
          if (next >= 5) animationDone.current = true
          return next
        })
      }
    }, delay)
    return () => clearTimeout(timer)
  }, [apparition, top.length])

  useEffect(() => {
    if (hasSaved.current || !socket) return;
    const processSessionData = () => {
      let exportData = fullReport?.length > 0 ? fullReport : (typeof window !== "undefined" ? (window as any).__rahootReport : null);
      if (!exportData || exportData.length === 0) exportData = (useManagerStore.getState() as any).players || top || [];
      if (!exportData || exportData.length === 0) return;
      const sortedData = [...exportData].sort((a: any, b: any) => (b.points || b.score || 0) - (a.points || a.score || 0));
      const currentQuiz = (useManagerStore.getState() as any).quizz || (useManagerStore.getState() as any).quiz;
      const activeQuizId = currentQuiz?.id || localStorage.getItem("active_quiz_id") || subject;
      if (activeQuizId) {
        (socket as any).emit("manager:saveSessionStats", { quizId: activeQuizId, stats: sortedData });
        hasSaved.current = true;
      }
    };
    const timeout = setTimeout(processSessionData, 2000);
    return () => clearTimeout(timeout);
  }, [fullReport, top, socket, subject]);

  // Listen for reaction broadcast (server echoes back to manager too)
  useEffect(() => {
    if (!socket) return
    const handler = ({ reactionUrl }: { reactionUrl: string }) => {
      // Throttle: ignore bursts faster than REACTION_THROTTLE_MS
      const now = Date.now()
      if (now - lastReactionAt.current < REACTION_THROTTLE_MS) return
      lastReactionAt.current = now

      const p: Particle = {
        id: ++particleCounter.current,
        url: reactionUrl,
        x: 15 + Math.random() * 70,
        delay: 0,
        size: 56 + Math.random() * 28,
        drift: (Math.random() - 0.5) * 100,
      }
      // Cap: never more than MAX_PARTICLES at once
      setParticles(prev => {
        const next = [...prev, p]
        return next.length > MAX_PARTICLES ? next.slice(next.length - MAX_PARTICLES) : next
      })
      setTimeout(() => setParticles(prev => prev.filter(pt => pt.id !== p.id)), 4200)
    }
    ;(socket as any).on("game:reaction", handler)
    return () => { (socket as any).off("game:reaction", handler) }
  }, [socket])

  // Manager has no reaction buttons — reactions come from players via socket broadcast

  const handleExit = () => {
    if (confirm("End session and return to manager?")) {
      router.push("/manager")
    }
  }

  const handleCancelQuestion = (questionIndex: number) => {
    if (!gameId || !socket) return
    ;(socket as any).emit("manager:cancelQuestion", { gameId, questionIndex })
  }

  const order = top.length >= 3 ? [1, 0, 2] : top.length === 2 ? [1, 0] : [0]
  const cancelledCount = questions?.filter((q) => q.cancelled).length ?? 0
  const hasQuestionsPanel = questions && questions.length > 0

  return (
    <>
      {/* Floating reaction particles — fixed overlay, above confetti */}
      <div className="pointer-events-none fixed inset-0 z-[160] overflow-hidden">
        <AnimatePresence>
          {particles.map(p => (
            <motion.div
              key={p.id}
              style={{ position: "absolute", bottom: 100, left: `${p.x}%`, willChange: "transform, opacity" }}
              initial={reduceMotion ? false : { y: 0, opacity: 1, scale: 0.5, x: 0, rotate: -15 }}
              animate={reduceMotion ? { opacity: [1, 1, 0] } : {
                y: -740,
                opacity: [1, 1, 1, 0.7, 0],
                scale: [0.5, 1.3, 1.1, 0.9, 0.7],
                x: p.drift,
                rotate: 15,
              }}
              exit={{}}
              transition={{ duration: reduceMotion ? 1.6 : 3.8, delay: p.delay, ease: [0.2, 0.8, 0.3, 1] }}
            >
              {p.url.startsWith("/") ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={p.url} alt="" style={{ width: p.size, height: p.size }} className="drop-shadow-2xl" />
              ) : (
                <span style={{ fontSize: p.size * 0.75 }} className="leading-none select-none drop-shadow-2xl">{p.url}</span>
              )}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      <RevealFlash show={apparition === 4} />
      {apparition >= 4 && <ConfettiRain count={60} seconds={6} />}

      {apparition >= 5 && (
        <div className="pointer-events-none fixed inset-0 z-[100] overflow-hidden">
          <CelebrationBurst size={2.6} />
        </div>
      )}

      {!reduceMotion && apparition >= 3 && top.length >= 3 && (
        <div className="pointer-events-none absolute min-h-dvh w-full overflow-hidden">
          <div className="spotlight"></div>
        </div>
      )}

      <header className="relative z-50 flex items-center justify-between gap-4 px-[3vw] pt-6">
        <Logo />
        <Pill className="text-base">{subject} · {top.length} on the podium</Pill>
        <button onClick={handleExit} className="btn-chunky rounded-full bg-white/12 px-5 py-2 text-sm font-bold text-white hover:bg-white/20">
          Back to Manager
        </button>
      </header>

      <section
        className="relative flex w-full flex-1 items-end justify-center gap-[1.6vw] px-[3vw]"
        style={{ paddingBottom: hasQuestionsPanel ? "3rem" : "0" }}
      >
        <WinnerRays show={apparition >= 4 && top.length > 0} className="left-1/2 top-[42%] z-0 w-[42vw]" />
        <SuspenseGlow show={apparition === 3 && top.length >= 3} />
        {order.map((playerIdx) => {
          if (!top[playerIdx]) return null
          const player = top[playerIdx]
          const isFirst = playerIdx === 0
          const showAt = playerIdx === 2 ? 1 : playerIdx === 1 ? 2 : 4
          const block = [
            { h: "h-[42vh]", bg: "bg-[#ffd60a]", ring: "#ffd60a", av: 150, num: "text-[min(9vw,19vh)]" },
            { h: "h-[30vh]", bg: "bg-[#c9d6df]", ring: "#c9d6df", av: 120, num: "text-[min(7vw,14vh)]" },
            { h: "h-[21vh]", bg: "bg-[#d79a6a]", ring: "#d79a6a", av: 120, num: "text-[min(7vw,11vh)]" },
          ][playerIdx]

          return (
            <motion.div
              key={playerIdx}
              initial={{ y: "110%", opacity: 0 }}
              animate={apparition >= showAt ? { y: 0, opacity: 1 } : { y: "110%", opacity: 0 }}
              transition={{ duration: isFirst ? 1.5 : 1, ease: isFirst ? [0.34, 1.56, 0.64, 1] : "easeOut" }}
              className="relative isolate z-20 flex w-[16vw] flex-col items-center gap-3"
              style={{ zIndex: isFirst ? 30 : 20 - playerIdx }}
            >
              <motion.div
                className="relative"
                animate={apparition >= 5 ? { y: [0, -10, 0, -5, 0] } : {}}
                transition={{ duration: 3 + playerIdx * 0.5, repeat: Infinity, ease: "easeInOut", delay: playerIdx * 0.3 }}
              >
                {isFirst && <Crown show={apparition >= 4} size={64} />}
                <Avatar name={player.username || "?"} url={(player as any).avatarUrl} size={block.av} ring={block.ring} />
              </motion.div>
              <motion.p
                initial={{ opacity: 0, scale: 0.6 }}
                animate={apparition >= (isFirst ? 4 : showAt) ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 0.6 }}
                transition={{ delay: isFirst ? 2 : 0, type: "spring", stiffness: 260, damping: 14 }}
                className={clsx("line-clamp-2 max-w-full break-words text-center leading-tight font-black", isFirst ? "text-[2.1vw]" : "text-[1.7vw]")}
              >
                {abbreviateName(player.username || "")}
              </motion.p>
              <div className={clsx(clsx(isFirst && "podium-shine"), "relative flex w-full flex-col items-center overflow-hidden rounded-t-[1.4rem] pt-4 text-[#0c2233] ", block.h, block.bg, isFirst && apparition >= 4 ? "shadow-[0_0_60px_10px_rgba(255,214,10,.45)]" : "shadow-2xl")}>
                <span className={clsx("leading-none font-black", block.num)}>{playerIdx + 1}</span>
                <span className="mt-1 text-[min(1.5vw,3vh)] font-extrabold tabular-nums"><CountUp value={player.points} run={apparition >= showAt} duration={isFirst ? 2.2 : 1.4} /> pts</span>
              </div>
            </motion.div>
          )
        })}
      </section>

      {/* Question Management Panel */}
      {hasQuestionsPanel && (
        <div className="fixed bottom-0 left-0 right-0 z-50">
          <button
            onClick={() => setShowQuestionPanel((v) => !v)}
            className={clsx(
              "flex w-full items-center justify-between px-5 py-2.5 text-sm font-semibold text-white transition-colors",
              cancelledCount > 0 ? "bg-red-700/90 hover:bg-red-700" : "bg-black/70 hover:bg-black/80",
            )}
          >
            <span>{showQuestionPanel ? "▼" : "▲"}&nbsp; Manage Questions</span>
            {cancelledCount > 0 && (
              <span className="rounded-full bg-red-500 px-2 py-0.5 text-xs">{cancelledCount} cancelled</span>
            )}
          </button>

          {showQuestionPanel && (
            <div className="max-h-64 overflow-y-auto bg-black/85 backdrop-blur-sm">
              {questions.map((q, idx) => (
                <div
                  key={idx}
                  className={clsx("flex items-center justify-between border-b border-white/10 px-5 py-3 transition-opacity", q.cancelled && "opacity-60")}
                >
                  <span className={clsx("text-sm text-white", q.cancelled && "line-through")}>
                    <span className="mr-2 font-bold text-white/50">{idx + 1}.</span>
                    {q.title}
                    {q.cancelled && (
                      <span className="ml-2 rounded bg-red-600 px-1.5 py-0.5 text-xs font-bold not-italic">CANCELLED</span>
                    )}
                  </span>
                  <button
                    onClick={() => handleCancelQuestion(idx)}
                    className={clsx(
                      "ml-4 shrink-0 rounded px-3 py-1.5 text-xs font-bold transition-colors",
                      q.cancelled ? "bg-green-600 hover:bg-green-500 text-white" : "bg-red-600 hover:bg-red-500 text-white",
                    )}
                  >
                    {q.cancelled ? "Restore" : "Cancel"}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  )
}

export default Podium
