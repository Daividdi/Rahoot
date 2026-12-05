"use client"
import { abbreviateName } from "@rahoot/web/utils/abbreviateName"

import { Player } from "@rahoot/common/types/game"
import { ManagerStatusDataMap } from "@rahoot/common/types/game/status"
import { Avatar, Kbd, Logo, Pill } from "@rahoot/web/components/game/ui"
import { useEvent, useSocket } from "@rahoot/web/contexts/socketProvider"
import { useManagerStore } from "@rahoot/web/stores/manager"
import { AnimatePresence, motion } from "motion/react"
import { useEffect, useRef, useState } from "react"
import QRCode from "react-qr-code"

type Props = {
  data: ManagerStatusDataMap["SHOW_ROOM"]
}

type Bubble = { id: number; username: string; avatarUrl: string | null; emoji: string; x: number }
const MAX_BUBBLES = 10
const BUBBLE_GAP_MS = 250

const Room = ({ data: { inviteCode } }: Props) => {
  const { gameId } = useManagerStore()
  const { socket, webUrl } = useSocket()
  const { players } = useManagerStore()
  const [playerList, setPlayerList] = useState<Player[]>(players)
  const [totalPlayers, setTotalPlayers] = useState(players.length)
  const displayUrl = String(webUrl || "").replace(/^https?:\/\//, "").replace(/\/$/, "")
  const [teamCounts, setTeamCounts] = useState({ teamA: 0, teamB: 0 })
  const [arrivals, setArrivals] = useState<number[]>([])
  const [now, setNow] = useState(Date.now())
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
    setArrivals((a) => [...a.filter((t) => Date.now() - t < 15000), Date.now()])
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

  // Players' waiting-room reactions float up on the TV. Bursts are thinned out
  // and only the last few stay on screen, so the PIN is never covered for long.
  useEffect(() => {
    if (!socket) return
    const onReaction = ({ username, avatarUrl, emoji }: any) => {
      const t = Date.now()
      if (t - lastBubble.current < BUBBLE_GAP_MS) return
      lastBubble.current = t
      const b: Bubble = { id: ++bubbleId.current, username, avatarUrl, emoji, x: 30 + Math.random() * 40 }
      setBubbles((prev) => [...prev.slice(-(MAX_BUBBLES - 1)), b])
      setTimeout(() => setBubbles((prev) => prev.filter((x) => x.id !== b.id)), 4200)
    }
    ;(socket as any).on("game:waitingReaction", onReaction)
    return () => { (socket as any).off("game:waitingReaction", onReaction) }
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

  const recent = Math.min(arrivals.filter((t) => now - t < 15000).length, Math.max(totalPlayers, playerList.length))
  const pin = String(inviteCode || "")
  const pinShown = pin.length === 6 ? `${pin.slice(0, 3)} ${pin.slice(3)}` : pin
  const count = Math.max(totalPlayers, playerList.length)

  return (
    <section className="relative flex w-full flex-1 flex-col px-[3vw] pt-6 pb-8">
      {/* reactions */}
      <div className="pointer-events-none fixed inset-0 z-[60] overflow-hidden">
        <AnimatePresence>
          {bubbles.map((b) => (
            <motion.div
              key={b.id}
              className="absolute bottom-[19vh] flex items-center gap-2 rounded-full bg-[#0c2233]/85 py-1.5 pr-4 pl-1.5 shadow-2xl ring-1 ring-white/15"
              style={{ left: `${b.x}%` }}
              initial={{ y: 40, opacity: 0, scale: 0.7 }}
              animate={{ y: -140, opacity: [0, 1, 1, 0], scale: [0.7, 1.1, 1, 0.95] }}
              transition={{ duration: 4, ease: [0.2, 0.8, 0.3, 1] }}
            >
              <Avatar name={b.username} url={b.avatarUrl} size={34} />
              <span className="max-w-[10rem] truncate text-base font-bold">{abbreviateName(b.username)}</span>
              <span className="text-4xl leading-none">{b.emoji}</span>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      <div className="flex items-center justify-between">
        <Logo />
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
        <div className="flex items-baseline gap-4">
          <span className="text-[clamp(1.8rem,2vw,2.8rem)] font-black tabular-nums">
            {count} {count === 1 ? "player" : "players"}
          </span>
          {recent > 0 && <span className="text-xl font-extrabold text-[#7dffb0]">+{recent} just now</span>}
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
          className="inline-flex items-center gap-3 rounded-2xl bg-[#ffd60a] px-8 py-4 text-2xl font-black text-[#0c2233] shadow-[inset_0_-5px_0_rgba(0,0,0,.18)] transition hover:brightness-105 active:translate-y-0.5 disabled:opacity-40"
        >
          Start <Kbd className="text-base">Space</Kbd>
        </button>
      </div>

      <div className="flex min-h-[4.5rem] flex-wrap content-start gap-2.5">
        {playerList.length === 0 && (
          <p className="text-xl font-semibold text-white/60">Waiting for the first player… scan the QR code or type the PIN.</p>
        )}
        <AnimatePresence>
          {playerList.map((player) => {
            const p = player as any
            return (
              <motion.button
                key={player.id}
                layout
                initial={{ opacity: 0, y: 16, scale: 0.8 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, scale: 0.6 }}
                transition={{ type: "spring", stiffness: 380, damping: 26 }}
                onClick={handleKick(player.id)}
                title="Click to remove"
                className="group flex items-center gap-2.5 rounded-full bg-white/12 py-1.5 pr-4 pl-1.5 text-lg font-bold backdrop-blur-sm transition hover:bg-[#e21b3c]/80"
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
