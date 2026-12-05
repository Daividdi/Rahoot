"use client"

import logo from "@rahoot/web/assets/logo.svg"
import Loader from "@rahoot/web/components/Loader"
import AuthLoader from "@rahoot/web/components/AuthLoader"
import { useSocket } from "@rahoot/web/contexts/socketProvider"
import Image from "next/image"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { PropsWithChildren, useEffect, useState } from "react"

const AuthLayout = ({ children }: PropsWithChildren) => {
  const { isConnected, connect } = useSocket()
  const pathname = usePathname()
  const isManager = pathname === "/manager"

  useEffect(() => {
    if (!isConnected) {
      connect()
    }
  }, [connect, isConnected])

  const [splashDone, setSplashDone] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setSplashDone(true), 900)
    return () => clearTimeout(t)
  }, [])

  if (isManager) {
    if (!isConnected) {
      return (
        <section className="bg-gradient-angel min-h-dvh flex flex-col items-center justify-center">
          <AuthLoader label="Connecting" />
        </section>
      )
    }
    return <>{children}</>
  }

  return (
    <section className="relative flex min-h-dvh">
      {/* Brand side */}
      <div className="stage-bg relative hidden w-[42%] max-w-[760px] shrink-0 flex-col justify-between overflow-hidden p-[3vw] text-white lg:flex">
        <div className="relative z-10 flex items-center gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/angeltreat-logo.png" alt="Angel TREAT" style={{ height: 26, width: "auto", filter: "brightness(0) invert(1)" }} />
          <span className="text-2xl font-black tracking-tight">angel<span className="text-[#ffd60a]">·</span>Rahoot</span>
        </div>
        <div className="relative z-10">
          <p className="text-[clamp(2.6rem,3.8vw,4.6rem)] leading-[1.04] font-black tracking-[-.02em]">
            Live quizzes,<br />and at your<br />own pace.
          </p>
          <p className="mt-5 max-w-md text-lg font-medium text-white/75">
            Sign in with your network account so every result goes straight to your history and to the ranking.
          </p>
          <div className="mt-8 grid max-w-sm grid-cols-2 gap-2">
            {["#e21b3c", "#1368ce", "#d89e00", "#26890c"].map((c, i) => (
              <span key={c} className="h-12 rounded-xl shadow-[inset_0_-4px_0_rgba(0,0,0,.18)]" style={{ background: c, opacity: 0.9 - i * 0.12 }} />
            ))}
          </div>
        </div>
        <p className="relative z-10 text-sm font-semibold text-white/50">Rahoot 2.0 preview</p>
      </div>

      {/* Work side */}
      <div className="desk-bg relative flex flex-1 flex-col">
        {(!splashDone || !isConnected) ? (
          <div className="flex flex-1 flex-col items-center justify-center">
            <AuthLoader label={!isConnected ? "Connecting" : "Loading"} />
          </div>
        ) : (
          <div key="content" className="anim-fade-in-up flex flex-1 flex-col items-center justify-center px-6 py-8">
            <div className="mb-6 flex flex-col items-center lg:hidden">
              <Image src={logo} alt="Rahoot!" style={{ height: 48, width: "auto" }} />
            </div>
            {children}
          </div>
        )}

        <Link
          href="/manager"
          title="Admin access"
          aria-label="Admin access"
          className="fixed right-3 bottom-3 flex h-9 w-9 items-center justify-center rounded-full text-[#5d7182]/50 transition-all duration-200 hover:bg-white hover:text-[#005f8a]"
          style={{ zIndex: 5 }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4zm0 10.99h7c-.53 4.12-3.28 7.79-7 8.94V12H5V6.3l7-3.11v8.8z"/>
          </svg>
        </Link>
      </div>
    </section>
  )
}

export default AuthLayout
