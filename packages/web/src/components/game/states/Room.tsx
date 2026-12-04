"use client"
import { abbreviateName } from "@rahoot/web/utils/abbreviateName"

import { Player } from "@rahoot/common/types/game"
import { ManagerStatusDataMap } from "@rahoot/common/types/game/status"
import { useEvent, useSocket } from "@rahoot/web/contexts/socketProvider"
import { useManagerStore } from "@rahoot/web/stores/manager"
import { useState } from "react"
import QRCode from "react-qr-code"

type Props = {
  data: ManagerStatusDataMap["SHOW_ROOM"]
}

const Room = ({ data: { text, inviteCode } }: Props) => {
  const { gameId } = useManagerStore()
  const { socket, webUrl } = useSocket()
  const { players } = useManagerStore()
  const [playerList, setPlayerList] = useState<Player[]>(players)
  const [totalPlayers, setTotalPlayers] = useState(0)
  const displayUrl = String(webUrl || "").replace(/^https?:\/\//, "").replace(/\/$/, "")
  const [teamCounts, setTeamCounts] = useState({ teamA: 0, teamB: 0 })

  // Functional updates: players arriving in a burst must not overwrite each other.
  // A player who comes back (new tab, reload) replaces their old entry.
  useEvent("manager:newPlayer", (player) => {
    setPlayerList((prev) => [
      ...prev.filter((p) => p.id !== player.id && p.clientId !== player.clientId),
      player,
    ])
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

  const handleKick = (playerId: string) => () => {
    if (!gameId) {
      return
    }

    const name = playerList.find((p) => p.id === playerId)?.username || "this player"
    if (!window.confirm(`Remove ${name} from the room?`)) {
      return
    }

    socket?.emit("manager:kickPlayer", {
      gameId,
      playerId,
    })
  }

  return (
    <section className="relative mx-auto flex w-full max-w-7xl flex-1 flex-col items-center justify-center px-2">
      <div className="mb-8 flex w-full flex-col items-center gap-6 md:flex-row md:items-stretch md:justify-center md:gap-10">
        <div className="flex flex-col items-center justify-center rounded-3xl bg-white/95 px-10 py-6 text-center shadow-2xl">
          <p className="text-[clamp(1rem,1.6vw,1.75rem)] font-semibold text-gray-500">
            Join at <span className="font-extrabold text-gray-900">{displayUrl}</span>
          </p>
          <p className="mt-3 text-[clamp(0.9rem,1.2vw,1.4rem)] font-bold uppercase tracking-[0.3em] text-gray-400">
            Game PIN
          </p>
          <p className="text-[clamp(4rem,10vw,10rem)] leading-none font-black tracking-[0.06em] text-gray-900 tabular-nums">
            {inviteCode}
          </p>
        </div>

        <div className="flex shrink-0 items-center rounded-3xl bg-white p-4 shadow-2xl">
          <QRCode
            className="h-[clamp(10rem,30vh,22rem)] w-[clamp(10rem,30vh,22rem)]"
            value={`${webUrl}?pin=${inviteCode}`}
          />
        </div>
      </div>

      <h2 className="mb-4 text-4xl font-bold text-white drop-shadow-lg">
        {text}
      </h2>

      <div className="mb-4 flex items-center justify-center gap-3 flex-wrap">
        <div className="rounded-full bg-black/40 px-6 py-3">
          <span className="text-2xl font-bold text-white drop-shadow-md">Players Joined: {totalPlayers}</span>
        </div>
        {(teamCounts.teamA > 0 || teamCounts.teamB > 0) && (
          <div className="flex gap-2">
            <div className="flex items-center gap-1.5 rounded-full bg-blue-500/70 px-4 py-2">
              <span className="text-base font-black text-white">&#x1F535; A</span>
              <span className="text-xl font-black text-white tabular-nums">{teamCounts.teamA}</span>
            </div>
            <div className="flex items-center gap-1.5 rounded-full bg-red-500/70 px-4 py-2">
              <span className="text-base font-black text-white">&#x1F534; B</span>
              <span className="text-xl font-black text-white tabular-nums">{teamCounts.teamB}</span>
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-wrap justify-center gap-3">
        {playerList.map((player) => {
          const p = player as any
          return (
            <div
              key={player.id}
              className="flex flex-col items-center cursor-pointer group"
              onClick={handleKick(player.id)}
            >
              {/* Avatar */}
              <div className="mb-1 h-14 w-14 overflow-hidden rounded-xl border-3 border-white/30 bg-white/20 shadow-md transition-transform group-hover:scale-110">
                {p.avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={p.avatarUrl}
                    alt={player.username}
                    className="h-full w-full object-contain p-0.5"
                    onError={(e) => { const t = e.currentTarget; t.style.display="none"; if(t.parentElement) t.parentElement.innerHTML = '<div style="display:flex;align-items:center;justify-content:center;height:100%;width:100%;font-size:1.2rem;font-weight:bold;color:rgba(255,255,255,0.6)">' + (player.username||"?").charAt(0).toUpperCase() + '</div>' }}
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-xl font-bold text-white/60">
                    {(player.username || "?").charAt(0).toUpperCase()}
                  </div>
                )}
              </div>

              {/* Name card */}
              <div className="rounded-lg bg-primary px-3 py-1.5 shadow-md max-w-[7rem]">
                <span className="text-sm font-bold text-white drop-shadow-md group-hover:line-through break-words leading-tight">
                  {abbreviateName(player.username || "")}
                  {p.team && (
                    <span className={"ml-1 text-xs font-black " + (p.team === "A" ? "text-blue-300" : "text-red-300")}>{p.team}</span>
                  )}
                </span>
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}

export default Room
