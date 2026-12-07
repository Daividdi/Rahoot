import BrandLockup from "@rahoot/web/components/BrandLockup"

type Props = {
  /** Visual size preset. "sm" is default for in-app screens; "lg" is for splash/auth. */
  size?: "sm" | "md" | "lg"
  /** Optional extra top/bottom spacing. */
  className?: string
}

export default function AppHeader({ size = "sm", className }: Props) {
  return <BrandLockup size={size} tone="dark" className={className} />
}
