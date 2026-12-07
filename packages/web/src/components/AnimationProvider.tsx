"use client"

import { MotionConfig } from "motion/react"
import type { PropsWithChildren } from "react"

export default function AnimationProvider({ children }: PropsWithChildren) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>
}
