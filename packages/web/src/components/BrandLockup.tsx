import clsx from "clsx"
import Image from "next/image"

type Props = {
  size?: "xs" | "sm" | "md" | "lg"
  tone?: "dark" | "light"
  className?: string
}

const SIZES = {
  xs: { logoHeight: 16, wordmarkSize: 13 },
  sm: { logoHeight: 24, wordmarkSize: 18 },
  md: { logoHeight: 28, wordmarkSize: 22 },
  lg: { logoHeight: 36, wordmarkSize: 28 },
}

export default function BrandLockup({ size = "md", tone = "light", className }: Props) {
  const { logoHeight, wordmarkSize } = SIZES[size]
  const dark = tone === "dark"

  return (
    <div className={clsx("inline-flex shrink-0 items-center", size === "xs" ? "gap-2" : "gap-3", className)}>
      <Image
        src="/angeltreat-logo.png"
        alt="Angel TREAT"
        width={Math.round(logoHeight * 1304 / 257)}
        height={logoHeight}
        className={clsx("shrink-0", dark && "brightness-0 invert")}
      />
      <span aria-hidden="true" className={clsx("my-0.5 w-px shrink-0 self-stretch", dark ? "bg-white/30" : "bg-[#dfe7ee]")} />
      <span
        className={clsx("leading-none font-black tracking-tight whitespace-nowrap", dark ? "text-white" : "text-[#003f5c]")}
        style={{ fontSize: wordmarkSize }}
      >
        angel<span className={dark ? "text-[#ffd60a]" : "text-[#009edf]"}>·</span>Rahoot
      </span>
    </div>
  )
}
