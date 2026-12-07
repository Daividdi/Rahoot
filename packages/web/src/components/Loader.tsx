import clsx from "clsx"

type Props = {
  className?: string
  tone?: "dark" | "light"
}

const Loader = ({ className, tone = "dark" }: Props) => (
  <svg aria-hidden="true" className={clsx("h-[100px] w-[100px] motion-safe:animate-spin", className)} viewBox="0 0 100 100" fill="none" strokeWidth="9">
    <circle cx="50" cy="50" r="34" stroke={tone === "light" ? "#bfe6f7" : "#ffffff40"} />
    <circle cx="50" cy="50" r="34" stroke={tone === "light" ? "#009edf" : "#fff4e4"} strokeDasharray="132 214" strokeLinecap="round" />
  </svg>
)

export default Loader
