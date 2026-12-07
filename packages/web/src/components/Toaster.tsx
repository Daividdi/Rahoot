"use client"

import { motion, useReducedMotion } from "motion/react"
import { ToastBar, Toaster as ToasterRaw } from "react-hot-toast"

const STATUS_EMOJI = { success: "✨", error: "😬", loading: "⏳" } as const

const Toaster = () => {
  const reduceMotion = useReducedMotion()

  return (
    <ToasterRaw position="bottom-right">
      {(toast) => {
        const emoji = toast.type in STATUS_EMOJI
          ? STATUS_EMOJI[toast.type as keyof typeof STATUS_EMOJI]
          : undefined

        return (
          <ToastBar
            toast={toast}
            style={{
              borderRadius: "var(--radius-field)",
              boxShadow: "var(--chunk-shadow), 0 4px 24px rgb(12 34 51 / 0.20)",
              padding: "0.75rem",
              fontWeight: 700,
              color: "var(--color-ink)",
              ...toast.style,
              ...(reduceMotion ? { animation: "none" } : {}),
            }}
          >
            {({ icon, message }) => (
              <>
                {emoji ? (
                  <motion.span
                    key={toast.type}
                    aria-hidden="true"
                    className="text-lg"
                    initial={reduceMotion ? false : { scale: 0.72, rotate: -12 }}
                    animate={{ scale: 1, rotate: 0 }}
                    transition={{ type: "spring", stiffness: 380, damping: 19 }}
                  >
                    {toast.icon != null ? icon : emoji}
                  </motion.span>
                ) : icon}
                {message}
              </>
            )}
          </ToastBar>
        )
      }}
    </ToasterRaw>
  )
}

export default Toaster
