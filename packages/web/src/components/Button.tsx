import clsx from "clsx"
import { ButtonHTMLAttributes, PropsWithChildren } from "react"

type Props = ButtonHTMLAttributes<HTMLButtonElement> & PropsWithChildren & {
  variant?: "primary" | "accent" | "ghost"
}

const Button = ({ children, className, variant = "primary", ...otherProps }: Props) => (
  <button
    className={clsx(
      "btn-chunky min-h-10 px-4 py-3 text-base font-extrabold",
      {
        "bg-navy text-white": variant === "primary",
        "bg-accent text-ink": variant === "accent",
        "bg-white/15 text-white hover:bg-white/25": variant === "ghost",
      },
      className,
    )}
    {...otherProps}
  >
    <span className="block">{children}</span>
  </button>
)

export default Button
