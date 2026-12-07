"use client"

import BrandLockup from "@rahoot/web/components/BrandLockup"
import Button from "@rahoot/web/components/Button"
import FieldFeedback from "@rahoot/web/components/FieldFeedback"
import Form from "@rahoot/web/components/Form"
import Input from "@rahoot/web/components/Input"
import { useEvent } from "@rahoot/web/contexts/socketProvider"
import { APP_VERSION } from "@rahoot/web/version"
import { useState } from "react"

type Props = {
  onSubmit: (_password: string) => void
}

const ManagerPassword = ({ onSubmit }: Props) => {
  const [password, setPassword] = useState("")
  const [error, setError] = useState("")

  useEvent("manager:errorMessage", (message) => {
    setError(message === "Invalid password" ? "That password didn’t match. Give it another try." : message)
  })

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-gradient-angel px-4 py-8">
      <div className="anim-fade-in-up flex w-full max-w-sm flex-col items-center gap-6">
        <BrandLockup size="lg" tone="dark" />
        <Form>
          <form
            className="flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault()
              if (!password) {
                setError("Enter the manager password to open your quiz desk.")
                return
              }
              setError("")
              onSubmit(password)
            }}
          >
            <div>
              <h2 className="text-xl font-extrabold text-ink">Manager Access</h2>
              <p className="text-sm text-[#526b7e]">Enter the password to manage quizzes.</p>
            </div>
            <Input
              type="password"
              aria-label="Manager password"
              aria-describedby="manager-password-feedback"
              aria-invalid={Boolean(error)}
              autoComplete="current-password"
              value={password}
              onChange={(event) => { setPassword(event.target.value); setError("") }}
              placeholder="Your manager password"
            />
            <FieldFeedback id="manager-password-feedback" message={error} />
            <Button type="submit">Enter</Button>
          </form>
        </Form>
        <p className="text-[11px] font-medium text-white/70 select-none">Rahoot {APP_VERSION}</p>
      </div>
    </div>
  )
}

export default ManagerPassword
