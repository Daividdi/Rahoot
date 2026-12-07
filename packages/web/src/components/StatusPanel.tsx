import clsx from "clsx"
import type { ReactNode } from "react"
import { StatusMascot, type StatusKind } from "./Loader"

type Props = {
  kind?: StatusKind
  title: string
  description?: string
  tone?: "light" | "dark"
  emoji?: string
  compact?: boolean
  className?: string
  children?: ReactNode
  headingAs?: "p" | "h1" | "h2" | "h3"
}

export default function StatusPanel({
  kind = "empty", title, description, tone = "light", emoji, compact = false, className, children, headingAs: Heading = "p",
}: Props) {
  const role = kind === "loading" ? "status" : kind === "error" ? "alert" : undefined

  return (
    <div className={clsx(
      "flex flex-col items-center px-4 text-center",
      tone === "dark" ? "text-white" : "text-[#0c2233]",
      compact ? "gap-1.5 py-3" : "gap-2 py-6",
      className,
    )}>
      <StatusMascot kind={kind} tone={tone} emoji={emoji} compact={compact} />
      <div role={role} className="grid max-w-md gap-1.5">
        <Heading className={clsx("font-extrabold text-balance", compact ? "text-base" : "text-xl")}>
          {title}
        </Heading>
        {description && <p className={clsx("text-sm font-medium text-pretty", tone === "dark" ? "text-white/80" : "text-[#5d7182]")}>{description}</p>}
      </div>
      {children && <div className="mt-3 flex flex-wrap justify-center gap-2">{children}</div>}
    </div>
  )
}
