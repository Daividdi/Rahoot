"use client"

import clsx from "clsx"
import { useEffect, useRef, useState } from "react"
import { SegmentedControl } from "@rahoot/web/components/manager/ui"
import { MAX_POOL } from "@rahoot/common/utils/questionDraw"

export type SourceQuiz = { name: string; count: number }
/** "same": one drawn quiz for everyone. "each": the quiz keeps them all and draws for each person. */
export type PickMode = "same" | "each"
export type DrawResult = { requested: number; picked: number; withVersions: number }

type Props = {
  mode: PickMode
  onModeChange: (_mode: PickMode) => void
  /** Questions to draw; in "each" mode, questions per person. */
  count: string
  onCountChange: (_count: string) => void
  sources: SourceQuiz[]
  chosen: string[]
  onChosenChange: (_names: string[]) => void
  /** Different questions the draw can still use, with the current filters. */
  available: number
  result: DrawResult | null
  onPick: (_count: number) => void
  onPickAgain: () => void
  onReview: () => void
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`

/** Question bank: choose source quizzes and how many questions, and draw them. */
export default function RandomPickBar({ mode, onModeChange, count, onCountChange, sources, chosen, onChosenChange, available, result, onPick, onPickAgain, onReview }: Props) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState("")
  const box = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); trigger.current?.focus() } }
    document.addEventListener("mousedown", onDown)
    document.addEventListener("keydown", onKey)
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey) }
  }, [open])

  const wanted = Math.floor(Number(count))
  const valid = Number.isFinite(wanted) && wanted >= 1
  const each = mode === "each"
  const tooMany = each && available > MAX_POOL
  const ready = valid && available > 0 && !tooMany
  const term = search.trim().toLowerCase()
  const listed = term ? sources.filter((s) => s.name.toLowerCase().includes(term)) : sources
  const toggle = (name: string) =>
    onChosenChange(chosen.includes(name) ? chosen.filter((n) => n !== name) : [...chosen, name])
  const label = chosen.length === 0 ? "All quizzes" : chosen.length === 1 ? chosen[0] : `${chosen.length} quizzes`

  return (
    <section aria-label="Random pick" className="rounded-2xl border border-gray-100 bg-white px-5 py-4 shadow-sm">
      <form className="flex flex-wrap items-center gap-3" onSubmit={(e) => { e.preventDefault(); if (ready) onPick(each ? available : wanted) }}>
        <span className="text-sm font-bold text-[#0c2233]">Random pick</span>
        <SegmentedControl label="Who gets which questions" size="sm" value={mode} onChange={onModeChange}
          options={[{ id: "same", label: "Same for everyone" }, { id: "each", label: "Different for each person" }]} />

        <label htmlFor="random-count" className="text-sm text-[#526b7e]">{each ? "Questions each" : "Questions"}</label>
        <input id="random-count" type="number" min={1} step={1} inputMode="numeric" value={count} onChange={(e) => onCountChange(e.target.value)}
          className="input-chunky w-20 px-3 py-1.5 text-sm tabular-nums" />

        <span className="text-sm text-[#526b7e]">from</span>
        <div ref={box} className="relative">
          <button ref={trigger} type="button" aria-expanded={open} aria-controls="random-sources" onClick={() => setOpen((o) => !o)}
            className="btn-chunky flex max-w-72 items-center gap-2 bg-[#edf4f8] px-3 py-1.5 text-sm font-bold text-[#005f8a]">
            <span className="truncate">{label}</span>
            <svg width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24" aria-hidden="true" className={clsx("shrink-0 transition-transform", open && "rotate-180")}><path d="M6 9l6 6 6-6" /></svg>
          </button>
          {open && (
            <div id="random-sources" className="absolute left-0 top-full z-30 mt-2 w-96 max-w-[80vw] rounded-xl border border-gray-200 bg-white p-3 shadow-lg">
              <div className="mb-2 flex items-center gap-2">
                <input autoFocus value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault() }}
                  aria-label="Search quizzes" placeholder="Find a quiz…" className="input-chunky min-w-0 flex-1 px-3 py-1.5 text-sm" />
                <button type="button" onClick={() => onChosenChange([])} disabled={chosen.length === 0}
                  className="btn-chunky bg-white px-2.5 py-1.5 text-xs font-bold text-[#496375] disabled:opacity-40">All quizzes</button>
              </div>
              <div className="max-h-72 overflow-y-auto">
                {listed.length === 0 && <p className="py-6 text-center text-sm text-gray-500">No quiz matches this search</p>}
                {listed.map((s) => (
                  <label key={s.name} className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm text-gray-700 hover:bg-gray-50">
                    <input type="checkbox" checked={chosen.includes(s.name)} onChange={() => toggle(s.name)} className="h-4 w-4 shrink-0 accent-primary" />
                    <span className="min-w-0 flex-1">{s.name}</span>
                    <span className="shrink-0 text-xs tabular-nums text-gray-500">{s.count}</span>
                  </label>
                ))}
              </div>
            </div>
          )}
        </div>

        <button type="submit" disabled={!ready}
          className="btn-chunky bg-[#005f8a] px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-40">
          {each ? (available ? `Add ${plural(available, "question")}` : "Add questions") : valid ? `Pick ${wanted} at random` : "Pick at random"}
        </button>
        <span className="text-xs text-[#526b7e]">{plural(available, "question")} available with the current filters</span>
      </form>
      {each && (
        <p className={clsx("mt-3 text-sm", tooMany ? "font-bold text-amber-700" : "text-[#526b7e]")}>
          {tooMany
            ? `Choose fewer quizzes: this kind of quiz can hold up to ${MAX_POOL} questions.`
            : "For solo and Moodle: each person gets their own questions from this set, and the same ones when trying again. A live game plays the whole set."}
        </p>
      )}

      <div role="status">
        {result && (
          <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gray-700">
            <span>
              <b>{plural(result.picked, "question")} {each ? "added" : "picked"}.</b>
              {result.picked < result.requested && ` Only ${result.picked} matched, not ${result.requested}.`}
              {result.withVersions > 0 && ` ${result.withVersions} of them ${result.withVersions === 1 ? "has" : "have"} other versions, so check the answers.`}
            </span>
            <button type="button" onClick={onReview} className="font-bold text-[#005f8a] underline">Review selection</button>
            {!each && <button type="button" onClick={onPickAgain} className="font-bold text-[#005f8a] underline">Pick again</button>}
          </p>
        )}
      </div>
    </section>
  )
}
