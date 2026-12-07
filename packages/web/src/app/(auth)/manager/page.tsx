"use client"

import { QuizzWithId } from "@rahoot/common/types/game"
import { STATUS } from "@rahoot/common/types/game/status"
import ManagerPassword from "@rahoot/web/components/game/create/ManagerPassword"
import ManagerDashboard from "@rahoot/web/components/game/create/ManagerDashboard"
import AuthLoader from "@rahoot/web/components/AuthLoader"
import { useEvent, useSocket } from "@rahoot/web/contexts/socketProvider"
import { useManagerStore } from "@rahoot/web/stores/manager"
import { useRouter, useSearchParams } from "next/navigation"
import { useState, useEffect, useRef } from "react"
import toast from "react-hot-toast"

const Manager = () => {
  const { setGameId, setStatus } = useManagerStore()
  const router = useRouter()
  const searchParams = useSearchParams()
  const { socket } = useSocket()
  const soloQuiz = searchParams.get("soloQuiz")?.trim() || ""

  const manualSignIn = useRef(false)
  const [isAuth, setIsAuth] = useState(false)
  const [isCheckingAuth, setIsCheckingAuth] = useState(false)
  const [quizzList, setQuizzList] = useState<QuizzWithId[]>([])

  useEffect(() => {
    const savedPassword = sessionStorage.getItem("manager_auth_token")

    if (savedPassword && socket) {
      setIsCheckingAuth(true)
      socket.emit("manager:auth", savedPassword)
    }
  }, [socket])

  useEvent("manager:quizzList", (quizzList) => {
    if (manualSignIn.current) {
      toast.success("Your quiz desk is ready!", { icon: "✨" })
      manualSignIn.current = false
    }
    setIsAuth(true)
    setIsCheckingAuth(false)
    setQuizzList(quizzList)

    if (soloQuiz) {
      router.replace(`/reports/${encodeURIComponent(soloQuiz)}?session=solo:all`)
    }
  })

  useEvent("manager:errorMessage", () => {
    manualSignIn.current = false
    setIsCheckingAuth(false)
    sessionStorage.removeItem("manager_auth_token")
  })

  useEvent("manager:gameCreated", ({ gameId, inviteCode }) => {
    setGameId(gameId)
    setStatus(STATUS.SHOW_ROOM, { text: "Waiting for the players", inviteCode })
    router.push(`/game/manager/${gameId}`)
  })

  const handleAuth = (password: string) => {
    manualSignIn.current = true
    sessionStorage.setItem("manager_auth_token", password)
    socket?.emit("manager:auth", password)
  }

  const handleCreate = (quizzId: string, mode: "classic" | "team" = "classic") => {
    socket?.emit("game:create", { quizzId, mode })
  }

  if (isCheckingAuth) {
    return (
      <section className="bg-gradient-angel min-h-dvh flex flex-col items-center justify-center">
        <AuthLoader label="Authenticating" />
      </section>
    )
  }

  if (!isAuth) {
    return <ManagerPassword onSubmit={handleAuth} />
  }

  return <ManagerDashboard quizzList={quizzList} onSelect={handleCreate} />
}

export default Manager
