import clsx from "clsx"
import type { ComponentPropsWithoutRef, ReactNode } from "react"
import styles from "./ui.module.css"

export function KpiCard({
  label,
  value,
  detail,
  icon,
  delta,
  series,
}: {
  label: string
  value: ReactNode
  detail?: ReactNode
  icon?: ReactNode
  delta?: { value: number; unit?: string; comparedWith: string }
  series?: readonly number[]
}) {
  const points = series?.slice(-12) ?? []
  const max = Math.max(...points, 1)


return (
    <div className={clsx(styles.card, "flex min-w-0 flex-col gap-2 p-5")}>
      <div className="flex min-h-7 items-center justify-between gap-2">
        <span className="text-[11px] leading-tight font-extrabold tracking-[.1em] text-[#5d7182] uppercase">{label}</span>
        {icon}
      </div>
      <div className="text-[40px] leading-none font-black tracking-[-.04em] text-[#0c2233] tabular-nums">{value}</div>
      {detail && <div className="text-xs leading-5 font-semibold text-[#5d7182]">{detail}</div>}
      {delta && (
        <span
          className={clsx(
            "w-fit rounded-full px-2 py-0.5 text-[11px] font-extrabold tabular-nums",
            {
              "bg-[#eaf8ef] text-[#17a34a]": delta.value > 0,
              "bg-[#fce8ed] text-[#e21b3c]": delta.value < 0,
              "bg-[#f5f8fb] text-[#5d7182]": delta.value === 0,
            },
          )}
          title={delta.comparedWith}
        >
          {delta.value > 0 ? "+" : ""}{delta.value}{delta.unit ?? ""} {delta.comparedWith}
        </span>
      )}
      {points.length > 0 && (
        <div className="mt-auto flex h-8 items-end gap-1 pt-1" aria-hidden="true">
          {points.map((point, index) => (
            <span
              key={index}
              className={clsx("max-w-4 min-w-0 flex-1 rounded-t-sm", index === points.length - 1 ? "bg-[#009edf]" : "bg-[#bfe6f7]")}
              style={{ height: `${Math.max(6, point / max * 100)}%` }}
            />
          ))}
        </div>
      )}
    </div>
  )
}

export function ChartCard({
  title,
  description,
  aside,
  className,
  children,
}: {
  title: ReactNode
  description?: ReactNode
  aside?: ReactNode
  className?: string
  children: ReactNode
}) {
  return (
    <section className={clsx(styles.card, "min-w-0 p-5", className)}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div>
          <h3 className="text-base font-extrabold text-[#0c2233]">{title}</h3>
          {description && <p className="mt-1 text-xs text-[#5d7182]">{description}</p>}
        </div>
        {aside}
      </div>
      {children}
    </section>
  )
}

export function DataTable({ className, ...props }: ComponentPropsWithoutRef<"div">) {
  return <div {...props} className={clsx(styles.card, styles.table, className)} />
}

export function DataTableHeader({ className, ...props }: ComponentPropsWithoutRef<"div">) {
  return <div {...props} className={clsx(styles.tableHeader, className)} />
}

export function DataTableRow({ className, ...props }: ComponentPropsWithoutRef<"div">) {
  return <div {...props} className={clsx(styles.tableRow, className)} />
}
