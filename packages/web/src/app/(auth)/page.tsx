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

  useEvent("game:errorMessage", (message) => {
    if (player && !player.username) toast.error(message)
  })

  // Only a room join that still needs an identity opens the avatar picker.
  if (player && !player.username) {
    return <Username />
  }

  return <PlayerHomeCard />
}

export default Home
