import Button from "@rahoot/web/components/Button"
import FieldFeedback from "@rahoot/web/components/FieldFeedback"
import Form from "@rahoot/web/components/Form"
import Input from "@rahoot/web/components/Input"
import { useEvent, useSocket } from "@rahoot/web/contexts/socketProvider"
import { usePlayerStore } from "@rahoot/web/stores/player"
import { useSearchParams } from "next/navigation"
import { useEffect, useRef, useState } from "react"

const Room = () => {
  const { socket, isConnected } = useSocket()
  const { join } = usePlayerStore()
  const [invitation, setInvitation] = useState("")
  const [error, setError] = useState("")
  const searchParams = useSearchParams()
  const hasJoinedRef = useRef(false)

  useEvent("game:errorMessage", (message) => {
    setError(message.startsWith("Room not found") ? "That code didn’t match a room. Check with your host." : message)
  })

  useEvent("game:errorMessage", () => {
    requestAnimationFrame(() => {
      const field = document.getElementById("room-pin") as HTMLInputElement | null
      field?.focus(); field?.select()
    })
  })

  useEvent("game:successRoom", (gameId) => {
    join(gameId)
  })

  useEffect(() => {
    const pinCode = searchParams.get("pin")

    if (!isConnected || !pinCode || hasJoinedRef.current) {
      return
    }

    socket?.emit("player:join", pinCode)
    hasJoinedRef.current = true
  }, [searchParams, isConnected, socket])

  return (
    <Form>
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault()
          if (invitation.length !== 6) {
            setError("Enter the six digits shown on your host’s screen.")
            return
          }
          setError("")
          socket?.emit("player:join", invitation)
        }}
      >
        <div>
          <h2 className="text-lg font-extrabold text-ink">Join Game</h2>
          <p className="text-sm text-[#526b7e]">Enter the PIN shown on your host’s screen.</p>
        </div>
        <Input
          id="room-pin"
          onFocus={(event) => event.currentTarget.select()}
          aria-label="Game PIN"
          aria-describedby="join-pin-feedback"
          aria-invalid={Boolean(error)}
          value={invitation}
          onChange={(event) => {
            setInvitation(event.target.value.replace(/\D/gu, "").slice(0, 6))
            setError("")
          }}
          placeholder="123 456"
          inputMode="numeric"
          pattern="[0-9]*"
          enterKeyHint="go"
          autoComplete="off"
          className="text-center text-2xl! tracking-[0.3em] tabular-nums"
        />
        <FieldFeedback id="join-pin-feedback" message={error} />
        <Button type="submit">Join</Button>
      </form>
    </Form>
  )
}

export default Room
