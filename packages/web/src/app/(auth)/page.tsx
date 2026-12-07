"use client"

import PlayerHomeCard from "@rahoot/web/components/profile/PlayerHomeCard"
import Username from "@rahoot/web/components/game/join/Username"
import { useEvent, useSocket } from "@rahoot/web/contexts/socketProvider"
import { usePlayerStore } from "@rahoot/web/stores/player"
import { useEffect } from "react"
import toast from "react-hot-toast"

const Home = () => {
  const { isConnected, connect } = useSocket()
  const { player } = usePlayerStore()

  useEffect(() => {
    if (!isConnected) {
      connect()
    }
  }, [connect, isConnected])

  // Landing on the home page again ends any join that was in flight.
  useEffect(() => {
    try { sessionStorage.removeItem("rahoot_home_join") } catch {}
  }, [])

  useEvent("game:errorMessage", (message) => {
    if (player && !player.username) toast.error(message)
  })

  // Only a room join that still needs an identity opens the avatar picker.
  // A join started from the signed-in profile card is already on its way to /game.
  if (player && !player.username) {
    let fromHome = false
    try { fromHome = !!sessionStorage.getItem("rahoot_home_join") } catch {}
    if (fromHome) return null
    return <Username />
  }

  return <PlayerHomeCard />
}

export default Home
