import BrandLockup from "@rahoot/web/components/BrandLockup"
import StatusPanel from "@rahoot/web/components/StatusPanel"

type Props = { label?: string; tone?: "dark" | "light" }

export default function AuthLoader({ label = "Loading", tone = "dark" }: Props) {
  return (
    <div className="flex flex-col items-center">
      <BrandLockup tone={tone} />
      <StatusPanel kind="loading" title={label} tone={tone} />
    </div>
  )
}
