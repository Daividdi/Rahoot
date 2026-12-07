import clsx from "clsx"
import React from "react"

type Props = React.InputHTMLAttributes<HTMLInputElement>

const Input = ({ className, type = "text", ...otherProps }: Props) => (
  <input
    type={type}
    className={clsx(
      "input-chunky min-h-11 px-3.5 py-2.5 text-base font-semibold",
      className,
    )}
    {...otherProps}
  />
)

export default Input
