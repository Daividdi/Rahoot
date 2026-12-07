"use client"

import BrandLockup from "@rahoot/web/components/BrandLockup"
import Button from "@rahoot/web/components/Button"
import Form from "@rahoot/web/components/Form"
import Input from "@rahoot/web/components/Input"
import { useEvent } from "@rahoot/web/contexts/socketProvider"
import { APP_VERSION } from "@rahoot/web/version"
import { KeyboardEvent, useState } from "react"
import toast from "react-hot-toast"

type Props = {
  onSubmit: (_password: string) => void
}

const ManagerPassword = ({ onSubmit }: Props) => {
  const [password, setPassword] = useState("")

  const handleSubmit = () => { onSubmit(password) }
  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Enter") handleSubmit()
  }

  useEvent("manager:errorMessage", (message) => { toast.error(message) })

  return (
    <div className="min-h-screen bg-gradient-angel flex flex-col items-center justify-center px-4 py-8">
      <div className="anim-fade-in-up flex flex-col items-center gap-6 w-full max-w-sm">
        <BrandLockup size="lg" tone="dark" />
        <Form>
            <div>
              <h2 className="text-lg font-bold text-gray-800">Manager Access</h2>
              <p className="text-sm text-gray-400">Enter the password to manage quizzes</p>
            </div>
            <Input
              type="password"
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Enter manager password"
            />
            <Button onClick={handleSubmit}>Enter</Button>
        </Form>
        <p className="text-[11px] font-medium text-white/50 select-none">Rahoot {APP_VERSION}</p>
      </div>
    </div>
  )
}

export default ManagerPassword
