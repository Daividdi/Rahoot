"use client"

import { PlayerStatusDataMap } from "@rahoot/common/types/game/status"
import { useSocket } from "@rahoot/web/contexts/socketProvider"
import { usePlayerStore } from "@rahoot/web/stores/player"
import { useEffect, useState, useRef } from "react"
import { motion, AnimatePresence } from "motion/react"
import { Avatar, Pill } from "@rahoot/web/components/game/ui"

type Props = {
  data: PlayerStatusDataMap["WAIT"]
}

type RoomPlayer = { id: string; username: string; avatarUrl: string | null }
type ReactionBubble = {
  id: number
  username: string
  avatarUrl: string | null
  emoji: string
  label: string
  x: number  // % from left
}

// Funny waiting-room reactions — different from podium reactions
const WAIT_REACTIONS = [
  { emoji: "😴", label: "Sleeping…"  },
  { emoji: "🎮", label: "Ready!"      },
  { emoji: "🐔", label: "Cluck!"      },
  { emoji: "🤪", label: "Hyped!"      },
  { emoji: "👻", label: "Boo!"        },
  { emoji: "🦆", label: "Quack!"      },
  { emoji: "🎉", label: "Let's go!"   },
  { emoji: "🤡", label: "Clown!"      },
  { emoji: "🍌", label: "Banana!"     },
  { emoji: "🔥", label: "On fire!"    },
]

const Wait = ({ data: { text } }: Props) => {
  const { socket } = useSocket()
  const { gameId, player } = usePlayerStore()
  const [players, setPlayers] = useState<RoomPlayer[]>([])
  const [bubbles, setBubbles] = useState<ReactionBubble[]>([])
  const bubbleCounter = useRef(0)
  const THROTTLE_MS = 1200
  const lastReactAt = useRef(0)

  // On mount, request current player list
  useEffect(() => {
    if (!socket || !gameId) return
    ;(socket as any).emit("player:getRoomPlayers", { gameId })
  }, [socket, gameId])

  // Listen for room player list + waiting reactions via direct socket.on (custom events)
  useEffect(() => {
    if (!socket) return
    const onPlayers = (list: RoomPlayer[]) => setPlayers(list)
    const onReaction = ({ username, avatarUrl, emoji, label }: any) => {
      const bubble: ReactionBubble = {
        id: ++bubbleCounter.current,
        username,
        avatarUrl,
        emoji,
        label,
        x: 10 + Math.random() * 75,
      }
      setBubbles(prev => [...prev.slice(-12), bubble])
      setTimeout(() => setBubbles(prev => prev.filter(b => b.id !== bubble.id)), 3500)
    }
    ;(socket as any).on("game:roomPlayers", onPlayers)
    ;(socket as any).on("game:waitingReaction", onReaction)
    return () => {
      ;(socket as any).off("game:roomPlayers", onPlayers)
      ;(socket as any).off("game:waitingReaction", onReaction)
    }
  }, [socket])

  const fireReaction = (r: typeof WAIT_REACTIONS[0]) => {
    const now = Date.now()
    if (now - lastReactAt.current < THROTTLE_MS) return
    lastReactAt.current = now
    if (!socket || !gameId) return
    ;(socket as any).emit("player:waitingReaction", { gameId, emoji: r.emoji, label: r.label })
  }

  const meUsername = player?.username?.toLowerCase() ?? ""
  const others = players.filter((p) => p.username.toLowerCase() !== meUsername)
  const me = players.find((p) => p.username.toLowerCase() === meUsername)
  const inGame = /result|answer|question|next/i.test(text)
  const locked = /to answer/i.test(text)

  return (
    <section className="relative mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-center px-6 pb-10">
      {/* Reactions from the room */}
      <div className="pointer-events-none fixed inset-0 z-[100] overflow-hidden">
        <AnimatePresence>
          {bubbles.map(b => (
            <motion.div
              key={b.id}
              style={{ position: "absolute", bottom: 40, left: `${b.x}%` }}
              initial={{ y: 0, opacity: 0, scale: 0.7 }}
              animate={{ y: -420, opacity: [0, 1, 1, 0], scale: [0.7, 1.08, 1, 0.95] }}
              transition={{ duration: 3.4, ease: [0.25, 0.8, 0.3, 1] }}
              className="flex items-center gap-2 rounded-full bg-white py-1 pr-3 pl-1 shadow-xl ring-1 ring-[#dfe7ee]"
            >
              <Avatar name={b.username} url={b.avatarUrl} size={26} />
              <span className="max-w-[110px] truncate text-xs font-bold text-[#0c2233]">{b.username}</span>
              <span className="text-2xl leading-none">{b.emoji}</span>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      <motion.div initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 260, damping: 18 }}>
        <Avatar name={player?.username || "?"} url={me?.avatarUrl || (player as any)?.avatarUrl} size={150} ring="#009edf" className="outline-[6px] outline-white outline" />
      </motion.div>

      <h2 className="mt-7 text-center text-[clamp(2rem,3vw,3.4rem)] font-black">
        {locked ? "Answer locked in." : inGame ? text : "You're in."}
      </h2>
      <p className="mt-2 max-w-xl text-center text-lg font-medium text-[#5d7182]">
        {locked ? "Waiting for the others to answer. The result shows on the TV." : inGame ? "Hang on, the results are on the TV." : "Look at the TV: the game starts when the host begins."}
      </p>

      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <Pill light>{players.length} in the room</Pill>
        {!inGame && <Pill light>{text}</Pill>}
      </div>

      {others.length > 0 && (
        <div className="mt-6 flex max-w-3xl flex-wrap justify-center gap-2">
          {others.slice(0, 24).map((p, i) => (
            <motion.span
              key={p.id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: Math.min(i, 12) * 0.03 }}
              className="flex items-center gap-2 rounded-full bg-white py-1 pr-3 pl-1 text-sm font-bold shadow-[0_0_0_1px_#dfe7ee]"
            >
              <Avatar name={p.username} url={p.avatarUrl} size={26} />
              {p.username.split(" ")[0]}
            </motion.span>
          ))}
          {others.length > 24 && <Pill light>+{others.length - 24}</Pill>}
        </div>
      )}

      {/* Reactions */}
      <div className="mt-9 flex flex-col items-center gap-2">
        <p className="text-xs font-extrabold tracking-[.25em] text-[#5d7182]">REACT · THE TV SEES IT</p>
        <div className="flex flex-wrap justify-center gap-2">
          {WAIT_REACTIONS.map(r => (
            <motion.button
              key={r.emoji}
              whileHover={{ scale: 1.12, y: -2 }}
              whileTap={{ scale: 0.88 }}
              onClick={() => fireReaction(r)}
              title={r.label}
              className="grid h-14 w-14 place-items-center rounded-2xl bg-white text-3xl shadow-[0_0_0_1px_#dfe7ee,0_6px_14px_-8px_rgba(12,34,51,.35)] hover:shadow-[0_0_0_2px_#009edf]"
            >
              {r.emoji}
            </motion.button>
          ))}
        </div>
      </div>
    </section>
  )
}

export default Wait
