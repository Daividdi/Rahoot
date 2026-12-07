"use client"

import { PlayerStatusDataMap } from "@rahoot/common/types/game/status"
import { useSocket } from "@rahoot/web/contexts/socketProvider"
import { usePlayerStore } from "@rahoot/web/stores/player"
import { useEffect, useState, useRef } from "react"
import { motion, AnimatePresence, useReducedMotion } from "motion/react"
import { Avatar } from "@rahoot/web/components/game/ui"

type Props = {
  data: PlayerStatusDataMap["WAIT"]
}

type RoomPlayer = { id: string; username: string; avatarUrl: string | null }
type RoomReaction = { username: string; avatarUrl: string | null; emoji: string }
type ReactionBubble = RoomReaction & { id: number; x: number }

// The lobby has its own set of reactions to send to the TV.
const WAIT_REACTIONS = [
  { emoji: "😴", label: "Sleeping…" },
  { emoji: "🎮", label: "Ready!" },
  { emoji: "🐔", label: "Cluck!" },
  { emoji: "🤪", label: "Hyped!" },
  { emoji: "👻", label: "Boo!" },
  { emoji: "🦆", label: "Quack!" },
  { emoji: "🎉", label: "Let's go!" },
  { emoji: "🤡", label: "Clown!" },
  { emoji: "🍌", label: "Banana!" },
  { emoji: "🔥", label: "On fire!" },
]

const LOBBY_TIPS = [
  "When answers open, press 1–4 or click a tile to pick.",
  "For pick-many questions, select every answer you want and hit Confirm.",
  "Need to refresh? You'll rejoin with the same score.",
]

const REACTION_COOLDOWN_MS = 1200
const REACTION_DIRECTIONS = [-34, -18, 0, 18, 34]

const Wait = ({ data: { text } }: Props) => {
  const { socket, isConnected } = useSocket()
  const { gameId, player } = usePlayerStore()
  const reducedMotion = useReducedMotion()
  const [players, setPlayers] = useState<RoomPlayer[]>([])
  const [bubbles, setBubbles] = useState<ReactionBubble[]>([])
  const [localReaction, setLocalReaction] = useState<{ id: number; emoji: string } | null>(null)
  const [tipIndex, setTipIndex] = useState(0)
  const bubbleCounter = useRef(0)
  const lastReactAt = useRef(0)
  const inGame = /result|answer|question|next/i.test(text)
  const locked = /to answer/i.test(text)

  useEffect(() => {
    if (!socket) return
    const onReaction = (reaction: RoomReaction) => {
      const bubble = { ...reaction, id: ++bubbleCounter.current, x: 10 + Math.random() * 75 }
      setBubbles(prev => [...prev.slice(-11), bubble])
    }
    ;(socket as any).on("game:roomPlayers", setPlayers)
    ;(socket as any).on("game:waitingReaction", onReaction)
    return () => {
      ;(socket as any).off("game:roomPlayers", setPlayers)
      ;(socket as any).off("game:waitingReaction", onReaction)
    }
  }, [socket])

  useEffect(() => {
    if (!socket || !gameId || !isConnected) return
    ;(socket as any).emit("player:getRoomPlayers", { gameId })
  }, [socket, gameId, isConnected])

  useEffect(() => {
    if (inGame) return
    const timer = setInterval(() => setTipIndex(index => (index + 1) % LOBBY_TIPS.length), 8500)
    return () => clearInterval(timer)
  }, [inGame])

  const fireReaction = (reaction: typeof WAIT_REACTIONS[number]) => {
    if (!socket || !gameId || !isConnected) return
    const now = Date.now()
    if (now - lastReactAt.current < REACTION_COOLDOWN_MS) return
    lastReactAt.current = now
    setLocalReaction({ id: ++bubbleCounter.current, emoji: reaction.emoji })
    ;(socket as any).emit("player:waitingReaction", { gameId, ...reaction })
  }

  const me = players.find(p => socket?.id ? p.id === socket.id : p.username === player?.username)
  const others = players.filter(p => p.id !== me?.id)

  return (
    <section className="relative mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-center px-6 py-8">
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[100] overflow-hidden">
        {bubbles.map(bubble => (
          <motion.div
            key={bubble.id}
            style={{
              bottom: reducedMotion ? "auto" : 40,
              top: reducedMotion ? `${18 + (bubble.id % 6) * 8}%` : "auto",
              left: `${bubble.x}%`,
            }}
            initial={reducedMotion ? false : { y: 0, opacity: 0, scale: 0.8 }}
            animate={reducedMotion
              ? { opacity: [1, 1, 0] }
              : { y: -360, opacity: [0, 1, 1, 0], scale: [0.8, 1.08, 1, 0.95] }}
            transition={{ duration: reducedMotion ? 1.6 : 2.8, ease: "easeOut" }}
            onAnimationComplete={() => setBubbles(prev => prev.filter(item => item.id !== bubble.id))}
            className="chip absolute flex items-center gap-2 bg-white py-1.5 pr-3 pl-1.5 shadow-lg"
          >
            <Avatar name={bubble.username} url={bubble.avatarUrl} size={30} />
            <span className="max-w-32 truncate text-xs font-bold text-[#0c2233]">{bubble.username}</span>
            <span className="text-2xl leading-none">{bubble.emoji}</span>
          </motion.div>
        ))}
      </div>

      <motion.div
        initial={reducedMotion ? false : { scale: 0.84, opacity: 0, y: 12 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        transition={{ type: "spring", stiffness: 330, damping: 19 }}
        className="relative grid size-32 place-items-center rounded-full bg-[#c7eafa] shadow-[inset_0_-5px_0_#b0ddef]"
      >
        <Avatar
          name={player?.username || "?"}
          url={me?.avatarUrl || (player as { avatarUrl?: string } | null)?.avatarUrl}
          size={108}
          ring="#fff"
        />
        {!inGame && (
          <span aria-hidden="true" className="chip absolute -right-3 -bottom-1 rotate-[-8deg] bg-[#ffd60a] px-3 py-1 text-lg font-black shadow-[0_3px_0_#d89e00]">✓</span>
        )}
      </motion.div>

      <h2 className="mt-5 text-center text-[clamp(2.1rem,3.2vw,3.85rem)] leading-none font-black tracking-tight">
        {locked ? "Answer locked in." : inGame ? text : "You're in."}
      </h2>
      <p className="mt-3 max-w-xl text-center text-base font-semibold text-[#5d7182]">
        {locked ? "Waiting for the others to answer. The result shows on the TV." : inGame ? "Hang on, the results are on the TV." : "Keep an eye on the TV. The host will start the game."}
      </p>

      <div className="mt-4 flex flex-wrap justify-center gap-2 text-xs font-extrabold">
        <span className="chip gap-2 bg-[#e5f5fc] px-3 py-1.5 text-[#003f5c]">
          <span aria-hidden="true" className="size-2 rounded-full bg-[#009edf]" />
          {players.length} in the room
        </span>
      </div>

      {others.length > 0 && (
        <ul aria-label="Other players in the room" className="mt-4 flex max-w-4xl flex-wrap justify-center gap-2.5">
          {others.slice(0, 24).map((other, index) => (
            <motion.li
              key={other.id}
              initial={reducedMotion ? false : { opacity: 0, y: 15, scale: 0.82, rotate: index % 2 ? 5 : -5 }}
              animate={{ opacity: 1, y: 0, scale: 1, rotate: 0 }}
              transition={{ type: "spring", stiffness: 360, damping: 18, delay: reducedMotion ? 0 : Math.min(index, 8) * 0.035 }}
              className="chip gap-2 bg-white py-1 pr-4 pl-1 text-sm font-extrabold shadow-[0_2px_0_#dfe7ee,0_0_0_1px_#dfe7ee]"
            >
              <Avatar name={other.username} url={other.avatarUrl} size={35} />
              {other.username.split(" ")[0]}
            </motion.li>
          ))}
          {others.length > 24 && <li className="chip bg-[#e5f5fc] px-3 py-1 text-sm font-extrabold">+{others.length - 24}</li>}
        </ul>
      )}

      <div className="card-pop mt-8 flex max-w-full flex-col items-center gap-2.5 bg-white/85 px-4 py-3">
        <p className="text-xs font-extrabold text-[#5d7182]">Send a reaction to the TV</p>
        <div className="flex flex-wrap justify-center gap-2">
          {WAIT_REACTIONS.map(reaction => (
            <motion.button
              key={reaction.emoji}
              type="button"
              whileHover={reducedMotion ? undefined : { y: -3, rotate: -5 }}
              onClick={() => fireReaction(reaction)}
              disabled={!isConnected || !gameId}
              title={reaction.label}
              aria-label={reaction.label}
              className="btn-chunky relative grid size-12 place-items-center bg-[#edf6fb] text-[1.65rem] hover:bg-[#d9f1fc]"
            >
              {reaction.emoji}
              {localReaction?.emoji === reaction.emoji && (
                <span key={localReaction.id} aria-hidden="true" className="pointer-events-none absolute inset-0 z-10 grid place-items-center">
                  {(reducedMotion ? [0] : REACTION_DIRECTIONS).map((x, index) => (
                    <motion.span
                      key={x}
                      className="absolute"
                      initial={reducedMotion ? false : { opacity: 1, x: 0, y: 0, scale: 0.75 }}
                      animate={reducedMotion
                        ? { opacity: [1, 1, 0] }
                        : { opacity: [1, 1, 0], x, y: -64 - (2 - Math.abs(index - 2)) * 12, scale: [0.75, 1.25, 0.85] }}
                      transition={{ duration: 0.7, ease: "easeOut" }}
                      onAnimationComplete={index === 0 ? () => setLocalReaction(current => current?.id === localReaction.id ? null : current) : undefined}
                    >
                      {reaction.emoji}
                    </motion.span>
                  ))}
                </span>
              )}
            </motion.button>
          ))}
        </div>
      </div>

      {!inGame && (
        <div className="mt-5 min-h-8 text-center text-sm font-semibold text-[#5d7182]">
          <AnimatePresence initial={false} mode="wait">
            <motion.p
              key={tipIndex}
              initial={reducedMotion ? false : { opacity: 0, y: 5 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reducedMotion ? undefined : { opacity: 0, y: -4 }}
              transition={{ duration: reducedMotion ? 0 : 0.18 }}
            >
              <span aria-hidden="true" className="mr-2">💡</span>
              {LOBBY_TIPS[tipIndex]}
            </motion.p>
          </AnimatePresence>
        </div>
      )}
    </section>
  )
}

export default Wait
