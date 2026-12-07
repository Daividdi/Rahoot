import { PropsWithChildren } from "react"

const Form = ({ children }: PropsWithChildren) => (
  <div className="card-pop z-10 flex w-full max-w-xs flex-col gap-3 bg-white p-5">
    {children}
  </div>
)

export default Form
