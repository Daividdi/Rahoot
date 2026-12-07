/* eslint-disable no-empty-function */
"use client"

import {
  ClientToServerEvents,
  ServerToClientEvents,
} from "@rahoot/common/types/game/socket"
import ky from "ky"
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react"
import { io, Socket } from "socket.io-client"
import { v7 as uuid } from "uuid"

type TypedSocket = Socket<ServerToClientEvents, ClientToServerEvents>

interface SocketContextValue {
  socket: TypedSocket | null
  webUrl: string | null
  isConnected: boolean
  clientId: string
  connect: () => void
  disconnect: () => void
  reconnect: () => void
}

const SocketContext = createContext<SocketContextValue>({
  socket: null,
  webUrl: null,
  isConnected: false,
  clientId: "",
  connect: () => {},
  disconnect: () => {},
  reconnect: () => {},
})

// A page left open across a deploy can fail here; try a few times, then reload
// once so the browser picks up the current version instead of hanging.
const getSocketServer = async () => {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      return await ky.get("/env", { retry: 0, timeout: 8000 }).json<{ webUrl: string; socketUrl: string }>()
    } catch (e) {
      if (attempt === 3) {
        try {
          if (!sessionStorage.getItem("rahoot_env_reload")) {
            sessionStorage.setItem("rahoot_env_reload", "1")
            window.location.reload()
          }
        } catch {}
        throw e
      }
      await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)))
    }
  }
  throw new Error("unreachable")
}

const getClientId = (): string => {
  try {
    const stored = localStorage.getItem("client_id")

    if (stored) {
      return stored
    }

    const newId = uuid()
    localStorage.setItem("client_id", newId)

    return newId
  } catch {
    return uuid()
  }
}

export const SocketProvider = ({ children }: { children: React.ReactNode }) => {
  const [socket, setSocket] = useState<TypedSocket | null>(null)
  const [webUrl, setWebUrl] = useState<string | null>(null)
  const [isConnected, setIsConnected] = useState(false)
  const [clientId] = useState<string>(() => getClientId())

  useEffect(() => {
    if (socket) {
      return
    }

    let s: TypedSocket | null = null

    const initSocket = async () => {
      try {
        const { webUrl, socketUrl } = await getSocketServer()

        s = io(socketUrl, {
          autoConnect: false,
          auth: {
            clientId,
          },
          reconnection: true,
          reconnectionDelay: 1000,
          reconnectionDelayMax: 5000,
        })

        setWebUrl(webUrl)
        setSocket(s)

        s.on("connect", () => {
          try { sessionStorage.removeItem("rahoot_env_reload") } catch {}
          setIsConnected(true)
        })

        s.on("disconnect", (reason) => {
          setIsConnected(false)
          // socket.io does not retry by itself after a server-side disconnect.
          if (reason === "io server disconnect") setTimeout(() => s?.connect(), 1000)
        })

        s.on("connect_error", (err) => {
          console.error("Connection error:", err.message)
        })
      } catch (error) {
        console.error("Failed to initialize socket:", error)
      }
    }

    initSocket()

    // eslint-disable-next-line consistent-return
    return () => {
      s?.disconnect()
    }
  }, [clientId])

  const connect = useCallback(() => {
    if (socket && !socket.connected) {
      socket.connect()
    }
  }, [socket])

  const disconnect = useCallback(() => {
    if (socket && socket.connected) {
      socket.disconnect()
    }
  }, [socket])

  const reconnect = useCallback(() => {
    if (socket) {
      socket.disconnect()
      socket.connect()
    }
  }, [socket])

  return (
    <SocketContext.Provider
      value={{
        socket,
        webUrl,
        isConnected,
        clientId,
        connect,
        disconnect,
        reconnect,
      }}
    >
      {children}
    </SocketContext.Provider>
  )
}

export const useSocket = () => useContext(SocketContext)

export const useEvent = <E extends keyof ServerToClientEvents>(
  event: E,
  callback: ServerToClientEvents[E],
) => {
  const { socket } = useSocket()

  useEffect(() => {
    if (!socket) {
      return
    }

    socket.on(event, callback as any)

    // eslint-disable-next-line consistent-return
    return () => {
      socket.off(event, callback as any)
    }
  }, [socket, event, callback])
}
