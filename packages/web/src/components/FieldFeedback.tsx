import clsx from "clsx"

type Props = {
  id?: string
  message: string
  tone?: "error" | "success"
  className?: string
}

export default function FieldFeedback({ id, message, tone = "error", className }: Props) {
  return (
    <div id={id} aria-live="polite" aria-atomic="true" className={className}>
      {message && (
        <p className={clsx(
          "chip field-feedback",
          tone === "error" ? "bg-[#fff0f3] text-[#9e1633]" : "bg-[#e6f8e8] text-[#225e1a]",
        )}>
          <span aria-hidden="true">{tone === "error" ? "🤔" : "✨"}</span>
          {message}
        </p>
      )}
    </div>
  )
}
