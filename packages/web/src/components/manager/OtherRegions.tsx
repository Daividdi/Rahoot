"use client"

import NotoEmoji from "@rahoot/web/components/NotoEmoji"
import { useSocket } from "@rahoot/web/contexts/socketProvider"
import clsx from "clsx"
import { useEffect, useMemo, useState } from "react"
import toast from "react-hot-toast"

// Quizzes of the other regions, copied here every hour by a timer on the BR server.
// Read-only: a manager previews one and copies it into the local library to use it.

type RemoteQuiz = {
  sourceRegion: string
  id: string
  subject: string
  createdBy: string
  region: string
  category: string
  createdAt: string
  lastPlayedAt: string
  questionCount: number
  mediaCount: number
}

const FLAG: Record<string, string> = { BR: "🇧🇷", MY: "🇲🇾", CN: "🇨🇳" }
const NAME: Record<string, string> = { BR: "Brazil", MY: "Malaysia", CN: "China" }

const managerToken = () => { try { return sessionStorage.getItem("manager_auth_token") || "" } catch { return "" } }

export default function OtherRegions({ onCopied }: { onCopied: (quiz: any) => void }) {
  const { socket } = useSocket()
  const [quizzes, setQuizzes] = useState<RemoteQuiz[] | null>(null)
  const [synced, setSynced] = useState<Record<string, string | null>>({})
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState("")
  const [region, setRegion] = useState("all")
  const [preview, setPreview] = useState<{ q: RemoteQuiz; full?: any; error?: string } | null>(null)
  const [author, setAuthor] = useState(() => { try { return localStorage.getItem("rahoot.bankAuthor") || "" } catch { return "" } })
  const [copying, setCopying] = useState<string | null>(null)

  const load = () => {
    if (!socket) return
    setError(null)
    ;(socket as any).timeout(30000).emit("manager:getRemoteQuizzes", { token: managerToken() }, (err: any, data: any) => {
      if (err || !data?.ok) { setError(err ? "The server took too long to answer." : data?.error || "Could not load the quizzes."); setQuizzes([]); return }
      setQuizzes(data.quizzes); setSynced(data.synced || {})
    })
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [socket])

  const regions = useMemo(() => [...new Set((quizzes || []).map(q => q.sourceRegion))].sort(), [quizzes])
  const shown = useMemo(() => {
    const s = search.trim().toLowerCase()
    return (quizzes || [])
      .filter(q => region === "all" || q.sourceRegion === region)
      .filter(q => !s || q.subject.toLowerCase().includes(s) || q.createdBy.toLowerCase().includes(s) || q.category.toLowerCase().includes(s))
      .sort((a, b) => (b.lastPlayedAt || b.createdAt).localeCompare(a.lastPlayedAt || a.createdAt) || a.subject.localeCompare(b.subject))
  }, [quizzes, search, region])

  const openPreview = (q: RemoteQuiz) => {
    setPreview({ q })
    ;(socket as any)?.timeout(30000).emit("manager:getRemoteQuiz", { region: q.sourceRegion, id: q.id, token: managerToken() }, (err: any, data: any) => {
      setPreview(prev => prev && prev.q === q ? { q, full: !err && data?.ok ? data.quiz : undefined, error: err ? "The server took too long to answer." : data?.ok ? undefined : data?.error } : prev)
    })
  }

  const copy = (q: RemoteQuiz) => {
    if (!author.trim()) { toast.error("Type your name first, so the copy has an author"); return }
    try { localStorage.setItem("rahoot.bankAuthor", author.trim()) } catch {}
    setCopying(q.id)
    ;(socket as any)?.timeout(30000).emit("manager:copyRemoteQuiz", { region: q.sourceRegion, id: q.id, author: author.trim(), token: managerToken() }, (err: any, data: any) => {
      setCopying(null)
      if (err || !data?.ok) { toast.error(err ? "The server took too long to answer." : data?.error || "Could not copy the quiz."); return }
      toast.success(`"${q.subject}" is now in your library`, { icon: "🎉" })
      onCopied(data.quiz)
    })
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-gray-800">Other regions</h3>
          <p className="mt-1 text-sm text-gray-400">
            Quizzes made by the other teams. Preview any of them, and copy one into your library to play it or edit it.
            {Object.entries(synced).map(([r, at]) => at ? <span key={r} className="ml-1">{NAME[r] || r}: updated {(() => { try { return new Date(at).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) } catch { return at } })()}.</span> : null)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {regions.length > 1 && (
            <div className="flex gap-1.5">
              {["all", ...regions].map(r => (
                <button key={r} onClick={() => setRegion(r)}
                  className={clsx("btn-chunky flex items-center gap-1.5 px-3 py-1.5 text-sm font-bold", region === r ? "bg-[#005f8a] text-white" : "bg-white text-[#496375]")}>
                  {r === "all" ? "All" : <><NotoEmoji emoji={FLAG[r] || "📚"} size={16} hoverPlay={false} /> {r}</>}
                </button>
              ))}
            </div>
          )}
          <input value={author} onChange={e => setAuthor(e.target.value)} aria-label="Your name for copies" placeholder="Your name (author of copies)"
            className="input-chunky w-56 px-3 py-1.5 text-sm" />
          <input value={search} onChange={e => setSearch(e.target.value)} aria-label="Search other regions" placeholder="Find a quiz…"
            className="input-chunky w-56 px-3 py-1.5 text-sm" />
          <button onClick={() => { setQuizzes(null); load() }} className="btn-chunky bg-[#edf4f8] px-3 py-1.5 text-sm font-bold text-[#005f8a]">Refresh</button>
        </div>
      </div>

      {quizzes === null && <div className="py-12 text-center text-sm text-gray-400">Loading quizzes…</div>}
      {error && <div className="rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-600">{error}</div>}
      {quizzes && !error && quizzes.length === 0 && (
        <div className="rounded-2xl bg-white py-14 text-center text-sm text-gray-500 shadow-sm">
          <NotoEmoji emoji="📚" size={40} className="mx-auto mb-2" /> No quizzes from other regions yet. They arrive with the next hourly update.
        </div>
      )}

      {quizzes && quizzes.length > 0 && (
        <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(300px,1fr))]">
          {shown.map(q => (
            <div key={q.sourceRegion + q.id} className="card-pop flex flex-col rounded-2xl bg-white p-4 shadow-sm">
              <div className="mb-2 flex items-center gap-2 text-xs font-bold text-[#496375]">
                <NotoEmoji emoji={FLAG[q.sourceRegion] || "📚"} size={18} hoverPlay={false} />
                {NAME[q.sourceRegion] || q.sourceRegion}
                {q.category && <span className="truncate rounded-full bg-gray-100 px-2 py-0.5 font-semibold text-gray-500">{q.category}</span>}
              </div>
              <p className="line-clamp-2 text-[15px] font-extrabold leading-snug text-[#0c2233]">{q.subject}</p>
              <p className="mt-1 text-xs text-gray-500">{q.questionCount} questions{q.mediaCount ? ` · ${q.mediaCount} with media` : ""}{q.createdBy ? ` · by ${q.createdBy}` : ""}</p>
              {q.lastPlayedAt && <p className="text-[11px] text-gray-400">Last played {q.lastPlayedAt}</p>}
              <div className="mt-auto flex gap-2 pt-3">
                <button onClick={() => openPreview(q)} className="btn-chunky flex-1 bg-[#edf4f8] py-2 text-sm font-bold text-[#005f8a]">Preview</button>
                <button onClick={() => copy(q)} disabled={copying === q.id} className="btn-chunky flex-1 bg-[#005f8a] py-2 text-sm font-bold text-white">
                  {copying === q.id ? "Copying…" : "Copy to my library"}
                </button>
              </div>
            </div>
          ))}
          {shown.length === 0 && <p className="col-span-full py-10 text-center text-sm text-gray-400">No quiz matches this search</p>}
        </div>
      )}

      {preview && (
        <div role="dialog" aria-modal="true" aria-label="Quiz preview" onClick={() => setPreview(null)}
          className="fixed inset-0 z-[200] flex items-center justify-center bg-[#0c2233]/50 p-6">
          <div onClick={e => e.stopPropagation()} className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
            <div className="mb-4 flex items-start justify-between gap-4">
              <div>
                <p className="flex items-center gap-2 text-xs font-bold text-[#496375]"><NotoEmoji emoji={FLAG[preview.q.sourceRegion] || "📚"} size={16} hoverPlay={false} /> {NAME[preview.q.sourceRegion] || preview.q.sourceRegion} · read-only</p>
                <p className="text-xl font-extrabold text-[#0c2233]">{preview.q.subject}</p>
              </div>
              <button onClick={() => setPreview(null)} aria-label="Close preview" className="btn-chunky bg-gray-100 px-2.5 py-1 text-sm font-bold">✕</button>
            </div>
            {preview.error && <p className="text-sm text-red-600">{preview.error}</p>}
            {!preview.full && !preview.error && <p className="py-8 text-center text-sm text-gray-400">Loading…</p>}
            {preview.full && (
              <ol className="flex flex-col gap-4">
                {(preview.full.questions || []).map((qq: any, i: number) => {
                  const sol: number[] = Array.isArray(qq.solution) ? qq.solution : [qq.solution]
                  return (
                    <li key={i} className="rounded-xl border border-gray-100 p-3">
                      <p className="font-bold text-[#0c2233]">{i + 1}. {qq.question}</p>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {qq.image && <img src={qq.image} alt="" className="my-2 max-h-56 rounded-lg object-contain" />}
                      {qq.video && <video src={qq.video} controls className="my-2 max-h-56 rounded-lg" />}
                      {qq.audio && <audio src={qq.audio} controls className="my-2 w-full" />}
                      <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                        {(qq.answers || []).map((a: string, k: number) => (
                          <span key={k} className={clsx("rounded-lg px-2 py-1 text-sm", sol.includes(k) ? "bg-green-100 font-bold text-green-800" : "bg-gray-50 text-gray-600")}>{sol.includes(k) ? "✓ " : ""}{a}</span>
                        ))}
                      </div>
                    </li>
                  )
                })}
              </ol>
            )}
            <div className="mt-5 flex justify-end">
              <button onClick={() => copy(preview.q)} disabled={copying === preview.q.id} className="btn-chunky bg-[#005f8a] px-5 py-2 text-sm font-bold text-white">
                {copying === preview.q.id ? "Copying…" : "Copy to my library"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
