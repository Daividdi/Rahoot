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
    toast.error(message)
  })

  // Once a PIN has been accepted, `player` is set and we switch to the
  // in-game identity screen (avatar picker + "let's go"). Until then, show
  // the new Home/Profile card with inline PIN entry.
  if (player) {
    // Joined from the profile card: already signed in and on the way to /game.
    let fromHome = false
    try { fromHome = !!sessionStorage.getItem("rahoot_home_join") } catch {}
    if (fromHome) return null
    return <Username />
  }

  return <PlayerHomeCard />
}

export default Home
