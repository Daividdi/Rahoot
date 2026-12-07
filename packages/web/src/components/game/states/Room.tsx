"use client"
import { abbreviateName } from "@rahoot/web/utils/abbreviateName"

import { Player } from "@rahoot/common/types/game"
import { ManagerStatusDataMap } from "@rahoot/common/types/game/status"
import BrandLockup from "@rahoot/web/components/BrandLockup"
import { Avatar, initials, Kbd, Pill } from "@rahoot/web/components/game/ui"
import { useEvent, useSocket } from "@rahoot/web/contexts/socketProvider"
import { useManagerStore } from "@rahoot/web/stores/manager"
import { AnimatePresence, motion, useReducedMotion } from "motion/react"
import { useEffect, useRef, useState } from "react"
import QRCode from "react-qr-code"

type Props = {
  data: ManagerStatusDataMap["SHOW_ROOM"]
}

type Bubble = { id: number; username: string; emoji: string; x: number }
type Arrival = { id: string; text: string; time: number }
type WaitingReaction = { username: string; emoji: string }

const REACTION_LANES = [12, 76, 30, 62, 46]
const REACTION_LIFETIME_MS = 3000
const BUBBLE_GAP_MS = 250
const JOIN_GREETINGS = ["joined 🎉", "is here! ✨", "is ready to play 🚀", "just landed ⚡"]
const WAIT_DOTS = ["bg-[#ffd60a]", "bg-[#74dcff]", "bg-white"]
const POP = { type: "spring", stiffness: 390, damping: 22 } as const

const Room = ({ data: { inviteCode } }: Props) => {
  const { gameId, players } = useManagerStore()
  const { socket, webUrl } = useSocket()
  const reduceMotion = useReducedMotion()
  const [playerList, setPlayerList] = useState<Player[]>(players)
  const [totalPlayers, setTotalPlayers] = useState(players.length)
  const displayUrl = String(webUrl || "").replace(/^https?:\/\//, "").replace(/\/$/, "")
  const [teamCounts, setTeamCounts] = useState({ teamA: 0, teamB: 0 })
  const [arrivals, setArrivals] = useState<Arrival[]>([])
  const [now, setNow] = useState(Date.now)
  const [bubbles, setBubbles] = useState<Bubble[]>([])
  const bubbleId = useRef(0)
  const lastBubble = useRef(0)

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])

  // Functional updates: players arriving in a burst must not overwrite each other.
  // A player who comes back (new tab, reload) replaces their old entry.
  useEvent("manager:newPlayer", (player) => {
    setPlayerList((prev) => [
      ...prev.filter((p) => p.id !== player.id && p.clientId !== player.clientId),
      player,
    ])
    const time = Date.now()
    const firstName = player.username?.trim().split(/\s+/)[0] || "A player"
    const greeting = JOIN_GREETINGS[Math.floor(Math.random() * JOIN_GREETINGS.length)]
    const arrival = { id: player.id, text: `${firstName} ${greeting}`, time }
    setArrivals((previous) => [...previous.filter((item) => time - item.time < 15000), arrival])
  })

  useEvent("manager:removePlayer", (playerId) => {
    setPlayerList((prev) => prev.filter((p) => p.id !== playerId))
  })

  useEvent("manager:playerKicked", (playerId) => {
    setPlayerList((prev) => prev.filter((p) => p.id !== playerId))
  })

  useEvent("game:totalPlayers", (total) => {
    setTotalPlayers(total)
  })

  useEvent("game:teamUpdate" as any, (update: { teamA: number; teamB: number }) => {
    setTeamCounts(update)
  })

  useEvent("manager:playerTeam" as any, ({ playerId, team }: { playerId: string; team: "A" | "B" }) => {
    setPlayerList(prev => prev.map(p => p.id === playerId ? { ...p, team } as any : p))
  })

  // Keep bursts below the PIN and expire them if the host leaves the lobby.
  useEffect(() => {
    if (!socket) return
    const timers = new Set<number>()
    const onReaction = ({ username, emoji }: WaitingReaction) => {
      if (typeof username !== "string" || typeof emoji !== "string" || !emoji || emoji.length > 16) return
      const time = Date.now()
      if (time - lastBubble.current < BUBBLE_GAP_MS) return
      lastBubble.current = time
      const id = ++bubbleId.current
      const burst = { id, username, emoji, x: REACTION_LANES[(id - 1) % REACTION_LANES.length] }
      setBubbles((previous) => [...previous.slice(1 - REACTION_LANES.length), burst])
      const timer = window.setTimeout(() => {
        setBubbles((previous) => previous.filter((bubble) => bubble.id !== id))
        timers.delete(timer)
      }, REACTION_LIFETIME_MS)
      timers.add(timer)
    }
    ;(socket as any).on("game:waitingReaction", onReaction)
    return () => {
      ;(socket as any).off("game:waitingReaction", onReaction)
      timers.forEach((timer) => window.clearTimeout(timer))
    }
  }, [socket])

  const handleKick = (playerId: string) => () => {
    if (!gameId) return
    const name = playerList.find((p) => p.id === playerId)?.username || "this player"
    if (!window.confirm(`Remove ${name} from the room?`)) return
    socket?.emit("manager:kickPlayer", { gameId, playerId })
  }

  const handleStart = () => {
    if (gameId) socket?.emit("manager:startGame", { gameId })
  }

  const recent = Math.min(arrivals.filter((arrival) => now - arrival.time < 15000).length, Math.max(totalPlayers, playerList.length))
  const latest = arrivals.at(-1)
  const greeting = latest && now - latest.time < 5000 ? latest : null
  const pin = String(inviteCode || "")
  const pinShown = pin.length === 6 ? `${pin.slice(0, 3)} ${pin.slice(3)}` : pin
  const count = Math.max(totalPlayers, playerList.length)

  return (
    <section className="relative flex w-full flex-1 flex-col px-[3vw] pt-6 pb-8">
      <div aria-hidden="true" className="pointer-events-none fixed inset-x-[14%] bottom-[11vh] z-[60]">
        {bubbles.map((bubble) => (
          <motion.div
            key={bubble.id}
            className="absolute bottom-0 grid place-items-center"
            style={{ left: `${bubble.x}%` }}
            initial={reduceMotion ? false : { y: 24, opacity: 0, scale: 0.55, rotate: -12 }}
            animate={reduceMotion ? { opacity: 1, y: 0, scale: 1, rotate: 0 } : {
              y: [24, -34, -106],
              opacity: [0, 1, 1, 0],
              scale: [0.55, 1.15, 1],
              rotate: [-12, 6, 0],
            }}
            transition={reduceMotion ? { duration: 0 } : {
              duration: REACTION_LIFETIME_MS / 1000,
              ease: "easeOut",
              opacity: { duration: REACTION_LIFETIME_MS / 1000, times: [0, 0.12, 0.74, 1], ease: "linear" },
            }}
          >
            <span className="grid aspect-square h-[clamp(5.8rem,7vw,8.5rem)] place-items-center overflow-hidden rounded-full bg-navy text-[clamp(3.5rem,4.6vw,5.5rem)] leading-none shadow-2xl ring-4 ring-accent/80">
              {bubble.emoji}
            </span>
            <span className="absolute -top-1 -right-2 text-[1.65rem] leading-none text-accent">✦</span>
            <span className="absolute -right-2 -bottom-1 grid size-11 place-items-center rounded-full bg-white text-lg font-black text-navy ring-4 ring-navy">
              {initials(bubble.username)}
            </span>
          </motion.div>
        ))}
      </div>

      <div className="flex items-center justify-between">
        <BrandLockup tone="dark" />
        <Pill><Kbd className="text-xs">F</Kbd> full screen</Pill>
      </div>

      <div className="flex flex-1 items-center justify-between gap-[4vw] py-6 pr-[2vw]">
        <div className="flex flex-[1.2] flex-col">
          <p className="text-[clamp(.9rem,1vw,1.3rem)] font-extrabold tracking-[.25em] text-white/70">JOIN AT</p>
          <p className="text-[clamp(1.8rem,2.6vw,3.4rem)] font-extrabold leading-tight">{displayUrl}</p>
          <p className="mt-[2.2vw] text-[clamp(.9rem,1vw,1.3rem)] font-extrabold tracking-[.25em] text-white/70">GAME PIN</p>
          <p className="text-[clamp(5rem,9.5vw,13rem)] leading-[.95] font-black tracking-[.04em] tabular-nums">{pinShown}</p>
          <div className="mt-4 flex gap-2">
            <Pill>The PIN stays the same until the game ends</Pill>
          </div>
        </div>
        <div className="grid aspect-square w-[min(25vw,46vh)] shrink-0 place-items-center rounded-[1.6rem] bg-white p-[1.2vw] shadow-[0_30px_60px_-25px_rgba(0,0,0,.6)]">
          <QRCode className="h-full w-full" value={`${webUrl}?pin=${inviteCode}`} fgColor="#0c2233" />
        </div>
      </div>

      <div className="mb-5 flex items-center justify-between gap-4">
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
          <span className="text-[clamp(1.8rem,2vw,2.8rem)] font-black tabular-nums">
            {count} {count === 1 ? "player" : "players"}
          </span>
          {recent > 0 && <span className="text-base font-extrabold text-[#7dffb0]">+{recent} just now</span>}
          <div aria-live="polite" className="relative min-w-0">
            <AnimatePresence initial={false} mode="popLayout">
              {greeting && (
                <motion.span
                  key={`${greeting.id}-${greeting.time}`}
                  className="chip block max-w-[16rem] truncate bg-[#ffd60a] px-4 py-2 text-base font-extrabold text-[#0c2233]"
                  initial={reduceMotion ? false : { opacity: 0, scale: 0.78, y: 8 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={reduceMotion ? { duration: 0 } : POP}
                >
                  {greeting.text}
                </motion.span>
              )}
            </AnimatePresence>
          </div>
          {(teamCounts.teamA > 0 || teamCounts.teamB > 0) && (
            <span className="flex gap-2">
              <Pill className="!bg-[#1368ce]">Team A · {teamCounts.teamA}</Pill>
              <Pill className="!bg-[#e21b3c]">Team B · {teamCounts.teamB}</Pill>
            </span>
          )}
        </div>
        <button
          onClick={handleStart}
          disabled={count === 0}
          className="btn-chunky inline-flex shrink-0 items-center gap-3 bg-[#ffd60a] px-8 py-4 text-2xl font-black text-[#0c2233] disabled:opacity-40"
        >
          Start <Kbd className="text-base">Space</Kbd>
        </button>
      </div>

      <div className="flex min-h-[4.5rem] flex-wrap content-start gap-2.5">
        {playerList.length === 0 && (
          <div className="flex items-center gap-4 self-start rounded-2xl bg-white/12 px-5 py-3">
            <div aria-hidden="true" className="flex items-center gap-1.5">
              {WAIT_DOTS.map((color, index) => (
                <motion.span
                  key={color}
                  className={`h-3 w-3 rounded-full ${color}`}
                  animate={{ y: reduceMotion ? 0 : [0, -6, 0] }}
                  transition={reduceMotion ? { duration: 0 } : { duration: 0.9, repeat: Infinity, repeatDelay: 0.45, delay: index * 0.12 }}
                />
              ))}
            </div>
            <p className="text-lg font-semibold text-white/80">Waiting for the first player… scan the QR code or type the PIN.</p>
          </div>
        )}
        <AnimatePresence initial={false}>
          {playerList.map((player) => {
            const p = player as any
            return (
              <motion.button
                key={player.id}
                layout={!reduceMotion}
                initial={reduceMotion ? false : { opacity: 0, y: 16, scale: 0.8 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={reduceMotion ? undefined : { opacity: 0, scale: 0.85 }}
                transition={reduceMotion ? { duration: 0 } : POP}
                onClick={handleKick(player.id)}
                title="Click to remove"
                className="chip group flex items-center gap-2.5 bg-white/12 py-1.5 pr-4 pl-1.5 text-lg font-bold backdrop-blur-sm transition-colors hover:bg-[#e21b3c]/80"
              >
                <Avatar name={player.username || "?"} url={p.avatarUrl} size={36} />
                <span className="group-hover:line-through">{abbreviateName(player.username || "")}</span>
                {p.team && <span className={p.team === "A" ? "text-sky-300" : "text-rose-300"}>{p.team}</span>}
              </motion.button>
            )
          })}
        </AnimatePresence>
      </div>
    </section>
  )
}

export default Room
