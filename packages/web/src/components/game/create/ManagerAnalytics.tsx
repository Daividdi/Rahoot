"use client"

import NotoEmoji from "@rahoot/web/components/NotoEmoji"
import BrandLockup from "@rahoot/web/components/BrandLockup"
import clsx from "clsx"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { motion, LayoutGroup, useReducedMotion } from "motion/react"
import toast from "react-hot-toast"
import { useSocket } from "@rahoot/web/contexts/socketProvider"
import SelectQuizz from "@rahoot/web/components/game/create/SelectQuizz"
import ManagerPlayers from "@rahoot/web/components/game/create/ManagerPlayers"
import OtherRegions from "@rahoot/web/components/manager/OtherRegions"
import RandomPickBar, { type PickMode } from "@rahoot/web/components/manager/RandomPickBar"
import { AccuracyBar, AccuracyDonut, ActivityAccuracyChart, EngagementChart, groupActivity } from "@rahoot/web/components/manager/charts"
import { ChartCard, DataTable, DataTableHeader, DataTableRow, InitialsAvatar, KpiCard, ManagerEmptyState, ProgressPill, quizCoverStyle, RankMedal, SegmentedControl } from "@rahoot/web/components/manager/ui"
import styles from "@rahoot/web/components/manager/ManagerShell.module.css"
import managerUi from "@rahoot/web/components/manager/ui.module.css"
import { drawPool, drawQuestions, groupVersions } from "@rahoot/common/utils/questionDraw"
import { APP_VERSION } from "@rahoot/web/version"

type Props = { quizzList: any[]; initialRegion?: "all" | "BR" | "MY" | "CN"; onSelect?: (_id: string) => void; onListChange?: (newList: any[]) => void }
type RFilter = "all" | "BR" | "MY" | "CN"
type PFilter = "all" | "month" | "week"
type NavView = "overview" | "players" | "leaderboard" | "participation" | "activity" | "quizzes" | "team" | "solo" | "combined" | "team_games" | "question_bank" | "other_regions"

const EXCLUDED_PLAYERS = ["test user"]
const isExcluded = (name: string) => {
  const lower = name.toLowerCase().trim()
  return EXCLUDED_PLAYERS.some(ex => lower === ex || lower.includes(ex))
}

const downloadCsv = (filename: string, rows: Record<string, any>[]) => {
  if (!rows.length) return
  const headers = Object.keys(rows[0])
  const esc = (v: any) => { const s = String(v ?? ""); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }
  const csv = [headers.join(","), ...rows.map(r => headers.map(h => esc(r[h])).join(","))].join("\n")
  const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" })
  const a = document.createElement("a")
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.click()
  URL.revokeObjectURL(a.href)
}

// Small accuracy-over-time line for expanded player rows
const TrendSparkline = ({ rows, label }: { rows?: any[]; label: string }) => {
  if (!rows) return <div className="flex h-10 items-center text-xs text-gray-300">Loading trend…</div>
  if (rows.length < 2) return <div className="flex h-10 items-center text-xs text-gray-300">Not enough sessions for a trend</div>
  const pts = rows.map(r => (r.total > 0 ? (100 * r.correct) / r.total : 0))
  const W = 220, H = 40, P = 4
  const xy = pts.map((v, i) => [P + (i * (W - 2 * P)) / (pts.length - 1), H - P - (v / 100) * (H - 2 * P)])
  const dPath = xy.map((p, i) => `${i === 0 ? "M" : "L"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ")
  const last = Math.round(pts[pts.length - 1])
  const delta = last - Math.round(pts[0])
  return (
    <div className="flex items-center gap-4 rounded-2xl bg-[#f5f8fb] px-4 py-3">
      <svg width={W} height={H} className="shrink-0 overflow-visible">
        <path d={dPath} fill="none" stroke="#009edf" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
        <circle cx={xy[xy.length - 1][0]} cy={xy[xy.length - 1][1]} r="4.5" fill="#fff" stroke="#009edf" strokeWidth="3" />
      </svg>
      <div className="text-[13px] font-semibold text-[#5d7182]">
        <span className="text-base font-black text-[#0c2233] tabular-nums">{last}%</span> latest
        <span className={clsx("ml-2 rounded-full px-2 py-0.5 text-xs font-extrabold", delta >= 0 ? "bg-[#e3f7ee] text-[#138a5e]" : "bg-[#ffecea] text-[#d6503f]")}>{delta >= 0 ? "▲" : "▼"} {Math.abs(delta)}pp</span>
        <span className="ml-2">vs first · {rows.length} {label}</span>
      </div>
    </div>
  )
}

const GROUP_COLORS: Record<string, { bg: string; text: string; bar: string; border: string }> = {
  ATP:    { bg: "bg-purple-50",  text: "text-purple-700", bar: "bg-purple-500",  border: "#7c3aed" },
  ATD:    { bg: "bg-orange-50",  text: "text-orange-700", bar: "bg-orange-500",  border: "#ea580c" },
  Others: { bg: "bg-gray-50",    text: "text-gray-600",   bar: "bg-gray-400",    border: "#6b7280" },
}

function safeGroup(quiz: any): string {
  const g = (quiz?.group || "").trim()
  if (g === "ATP" || g === "ATD") return g
  return "Others"
}

function safeRegion(quiz: any): "BR" | "MY" | "CN" {
  try {
    const r = (quiz?.region || "").toLowerCase()
    if (r.includes("my") || r.includes("malaysia")) return "MY"
    if (r.includes("cn") || r.includes("china")) return "CN"
    if (r.includes("br") || r.includes("brazil")) return "BR"
    const s = (quiz?.subject || "").toLowerCase()
    const c = (quiz?.createdBy || "").toLowerCase()
    if (["rule refresh", "my ", "malaysia"].some(k => s.includes(k)) ||
        ["grace", "elvina", "kt"].some(k => c.includes(k)) || s.includes("usa")) return "MY"
  } catch {}
  return "BR"
}

function safeCategory(quiz: any): string {
  try {
    if (quiz?.category) return quiz.category
    const s = (quiz?.subject || "").toLowerCase()
    if (s.includes("rule refresh")) return "Rule Refresh"
    if (s.includes("quality check") || s.includes("qc ") || s.includes("qc-")) return "Quality Check"
    if (s.includes("tooth") || s.includes("anatomy")) return "Tooth Anatomy"
    if (s.includes("ortodon")) return "Orthodontics"
    if (s.includes("weekly") || s.includes("review")) return "Weekly Review"
    if (s.includes("reinforce")) return "Reinforcement"
  } catch {}
  return "General"
}

function safeParseDate(d: string): Date | null {
  if (!d) return null
  try {
    const [datePart, timePart] = d.split(",").map(s => s.trim())
    const p = datePart.split("/")
    if (p.length !== 3) return null
    let day: number, month: number, year: number
    if (Number(p[2]) > 100) { day = Number(p[0]); month = Number(p[1]) - 1; year = Number(p[2]) }
    else { month = Number(p[0]) - 1; day = Number(p[1]); year = Number(p[2]) }
    const h = timePart ? Number(timePart.split(":")[0]) || 0 : 0
    const m = timePart ? Number(timePart.split(":")[1]) || 0 : 0
    return new Date(year, month, day, h, m)
  } catch { return null }
}

// ── UI helpers ────────────────────────────────────────────────────────────────

const Tag = ({ region }: { region: string }) => (
  <span className={clsx("inline-flex rounded-md px-2 py-0.5 text-xs font-semibold",
    region === "BR" ? "bg-green-100 text-green-800" : region === "CN" ? "bg-red-100 text-red-800" : "bg-blue-100 text-blue-800")}>{region}</span>
)

const GroupTag = ({ group }: { group: string }) => {
  const c = GROUP_COLORS[group] || GROUP_COLORS.Others
  return (
    <span className={clsx("inline-flex rounded-md px-2.5 py-0.5 text-xs font-semibold", c.bg, c.text)}>{group}</span>
  )
}

const AccBadge = ({ v }: { v: number }) => <ProgressPill value={v} track={false} />

const AccRing = ({ v, size = 56 }: { v: number; size?: number }) => {
  const sw = Math.max(5, Math.round(size * 0.13))
  const r = (size - sw) / 2
  const circ = 2 * Math.PI * r
  const filled = Math.max(0, Math.min(1, v / 100)) * circ
  const color = v >= 65 ? "#22b07d" : v >= 50 ? "#009edf" : v >= 35 ? "#f2a900" : "#ff6f5e"
  const fontSize = Math.max(11, Math.round(size * 0.24))
  return (
    <div className="relative shrink-0 flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} style={{ transform: "rotate(-90deg)", position: "absolute" }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#eef3f7" strokeWidth={sw} />
        {filled > 0 && <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={sw}
          strokeDasharray={`${filled} ${circ}`} strokeLinecap="round" />}
      </svg>
      <span className="font-black leading-none tabular-nums text-[#0c2233]" style={{ fontSize, letterSpacing: "-0.03em" }}>{v}%</span>
    </div>
  )
}

const AccBar = ({ v }: { v: number }) => <ProgressPill value={v} />

function trendDelta(series: number[], labels: string[], unit?: string) {
  if (series.length < 2) return undefined
  const latest = series.length - 1
  return {
    value: Math.round((series[latest] - series[latest - 1]) * 10) / 10,
    unit,
    comparedWith: `${labels[latest]} vs ${labels[latest - 1]}`,
  }
}

const TH = ({ cls, children }: { cls: string; children: React.ReactNode }) => (
  <div className={clsx("shrink-0 select-none", cls)}>{children}</div>
)

// Clickable column header — click toggles high→low / low→high
const SortableTH = ({ label, k, sort, onSort, cls, defaultDir = "desc" }: {
  label: string; k: string
  sort: { key: string; dir: "asc" | "desc" }
  onSort: (s: any) => void
  cls?: string; defaultDir?: "asc" | "desc"
}) => (
  <button
    onClick={() => onSort(sort.key === k ? { key: k, dir: sort.dir === "desc" ? "asc" : "desc" } : { key: k, dir: defaultDir })}
    title="Click to sort"
    className={clsx("flex items-center gap-0.5 text-[10px] font-bold uppercase tracking-widest select-none transition-colors", cls,
      sort.key === k ? "text-primary" : "text-gray-400 hover:text-gray-600")}>
    <span>{label}</span>
    <span className="w-2 text-[8px]">{sort.key === k ? (sort.dir === "desc" ? "▼" : "▲") : ""}</span>
  </button>
)

// ─────────────────────────────────────────────────────────────────────────────

export default function ManagerAnalytics({ quizzList, initialRegion = "all", onSelect, onListChange }: Props) {
  const router = useRouter()
  const reducedMotion = useReducedMotion()
  const [sidebarCollapsed, setSidebarCollapsedState] = useState(false)
  const [navPlay, setNavPlay] = useState<Record<string, number>>({})
  // The manager's choice is remembered on this computer.
  useEffect(() => {
    try { if (localStorage.getItem("rahoot_manager_sidebar") === "collapsed") setSidebarCollapsedState(true) } catch {}
  }, [])
  const setSidebarCollapsed = (v: boolean | ((prev: boolean) => boolean)) => {
    setSidebarCollapsedState(prev => {
      const next = typeof v === "function" ? v(prev) : v
      try { localStorage.setItem("rahoot_manager_sidebar", next ? "collapsed" : "open") } catch {}
      return next
    })
  }
  const [greeting, setGreeting] = useState("Welcome, host")

  useEffect(() => {
    const hour = new Date().getHours()
    let name = ""
    try {
      if (sessionStorage.getItem("rahoot_v2_account")) {
        name = sessionStorage.getItem("rahoot_v2_name") || ""
      } else if (localStorage.getItem("rahoot_keep_logged") === "1" && localStorage.getItem("rahoot_v2_account")) {
        name = localStorage.getItem("rahoot_v2_name") || ""
      }
    } catch {
      // The manager password also works when browser storage is unavailable.
    }
    const firstName = name.trim().split(/\s+/)[0] || "host"
    const time = hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening"
    setGreeting(`Good ${time}, ${firstName}`)
  }, [])
  const { socket } = useSocket()
  const [localList, setLocalList] = useState<any[]>(quizzList)
  const localListRef = useRef<any[]>(quizzList)
  localListRef.current = localList
  useEffect(() => { setLocalList(quizzList) }, [quizzList])
  const handleListChange = useCallback((newList: any[]) => { setLocalList(newList); onListChange?.(newList) }, [onListChange])
  const [expandedSession, setExpandedSession] = useState<string | null>(null)
  const [localCancelled, setLocalCancelled] = useState<Record<string, number[]>>({})
  const [nameCorrections, setNameCorrections] = useState<Record<string, string>>({})

  type SoloQuizStat = { quiz_id: string; quiz_title: string; total_attempts: number; unique_players: number; avg_accuracy: number; best_score: number; last_played: string }
  type SoloPlayerStat = { real_name: string; display_name?: string; total_attempts: number; quizzes_played: number; total_correct: number; total_wrong: number; avg_accuracy: number; best_points: number; last_played: string }
  type SoloDetail = { real_name: string; display_name?: string; quiz_id: string; quiz_title: string; attempts: number; best_correct: number; best_points: number; best_accuracy: number; last_played: string }
  type TeamPlayerStat = { real_name: string; display_name?: string; games_played: number; avg_rank: number; total_correct: number; total_wrong: number; avg_accuracy: number; best_points: number; last_played: string }
  type TeamQuizStat = { quiz_id: string; quiz_title: string; total_sessions: number; unique_players: number; avg_accuracy: number; best_score: number; last_played: string }
  type TeamDetail = { real_name: string; display_name?: string; quiz_id: string; quiz_title: string; sessions: number; total_correct: number; best_points: number; avg_accuracy: number; best_rank: number; last_played: string }
  type SoloReport = { ok: true; quizStats: SoloQuizStat[]; playerStats: SoloPlayerStat[]; detail: SoloDetail[]; teamStats: TeamPlayerStat[]; teamQuizStats: TeamQuizStat[]; teamDetail: TeamDetail[] } | { ok: false; error: string }

  const [soloReport, setSoloReport] = useState<SoloReport | null>(null)
  const [soloLoading, setSoloLoading] = useState(false)
  const [soloExpandedPlayer, setSoloExpandedPlayer] = useState<string | null>(null)
  const [teamExpandedPlayer, setTeamExpandedPlayer] = useState<string | null>(null)
  type SortDir = "asc" | "desc"
  const [combinedSort, setCombinedSort] = useState<{ key: "name" | "solo_acc" | "team_acc" | "solo_games" | "team_games"; dir: SortDir }>({ key: "team_acc", dir: "desc" })
  const [combinedSearch, setCombinedSearch] = useState("")
  const [combinedMinGames, setCombinedMinGames] = useState(true)
  const [soloSearch, setSoloSearch] = useState("")
  const [soloSort, setSoloSort] = useState<{ key: "acc" | "attempts" | "quizzes" | "correct" | "points" | "name"; dir: SortDir }>({ key: "acc", dir: "desc" })
  const [teamSearch, setTeamSearch] = useState("")
  const [teamSort, setTeamSort] = useState<{ key: "acc" | "games" | "rank" | "correct" | "points" | "name"; dir: SortDir }>({ key: "acc", dir: "desc" })

  type DiffQuestion = { questionTitle: string; quizCount: number; timesAnswered: number; timesCorrect: number; timesWrong: number; errorRate: number; lastAnswered?: string | null }
  const [diffQuestions, setDiffQuestions] = useState<DiffQuestion[] | null>(null)
  const [diffLoading, setDiffLoading] = useState(false)
  const [diffDays, setDiffDays] = useState<number>(30) // 0 = all time
  const [bankTitle, setBankTitle] = useState("")
  const [bankAuthor, setBankAuthor] = useState(() => { try { return localStorage.getItem("rahoot.bankAuthor") || "" } catch { return "" } })
  const [bankError, setBankError] = useState<string | null>(null)
  const [bankSelected, setBankSelected] = useState<Set<string>>(new Set())
  const [bankSaving, setBankSaving] = useState(false)
  const [bankSaved, setBankSaved] = useState<{ id: string; subject: string } | null>(null)
  const [bankMinError, setBankMinError] = useState(0)
  type BankQuestion = Omit<DiffQuestion, "errorRate"> & { errorRate: number | null; quizzes: string[]; regions: string[]; key?: string; answers?: string[]; correct?: number[]; hasImage?: boolean; hasVideo?: boolean; hasAudio?: boolean; versions?: number; cancelled?: boolean; mediaKey?: string }
  const [bankQuestions, setBankQuestions] = useState<BankQuestion[] | null>(null)
  const [bankLoading, setBankLoading] = useState(false)
  const [bankSearch, setBankSearch] = useState("")
  const [bankLoadError, setBankLoadError] = useState<string | null>(null)
  const [bankShow, setBankShow] = useState<"all" | "played" | "unplayed" | "selected">("all")
  const [bankLimit, setBankLimit] = useState(300)
  const [bankRegion, setBankRegion] = useState("")
  // Random pick: the quizzes to draw from (none = all) and the last draw, kept so
  // "Pick again" replaces it instead of adding to it.
  const [bankSources, setBankSources] = useState<string[]>([])
  const [bankMode, setBankMode] = useState<PickMode>("same")
  const [bankCount, setBankCount] = useState("10")
  const [bankDraw, setBankDraw] = useState<{ keys: string[]; requested: number; picked: number; withVersions: number } | null>(null)
  const versionsOf = useMemo(() => groupVersions(bankQuestions || []), [bankQuestions])
  // A drawn question unticked by hand leaves the draw, so ticking it again makes it a manual choice.
  useEffect(() => {
    setBankDraw(d => d && d.keys.some(k => !bankSelected.has(k)) ? { ...d, keys: d.keys.filter(k => bankSelected.has(k)) } : d)
  }, [bankSelected])
  const bankReq = useRef(0)
  // Bank questions are picked by content key; the text alone repeats across versions.
  const bkey = (q: BankQuestion) => q.key || q.questionTitle
  const [bankPreview, setBankPreview] = useState<{ q: BankQuestion; full?: any; error?: string } | null>(null)
  const openBankPreview = (q: BankQuestion) => {
    setBankPreview({ q })
    if (!socket || !q.key) return
    ;(socket as any).timeout(20000).emit("manager:getBankQuestion", { key: q.key, token: managerToken() }, (err: any, data: any) => {
      setBankPreview(prev => prev && prev.q === q ? { q, full: !err && data?.ok ? data.question : undefined, error: err ? "The server took too long to answer." : data?.ok ? undefined : (data?.error || "Could not load the question.") } : prev)
    })
  }
  const managerToken = () => { try { return sessionStorage.getItem("manager_auth_token") || "" } catch { return "" } }
  const fetchBankQuestions = (days?: number) => {
    if (!socket) return
    const seq = ++bankReq.current
    setBankLoading(true); setBankLoadError(null)
    ;(socket as any).timeout(30000).emit("manager:getQuestionBank", { days: days ?? diffDays, token: managerToken() }, (err: any, data: any) => {
      if (seq !== bankReq.current) return            // a newer request replaced this one
      setBankLoading(false)
      if (!err && data?.ok) setBankQuestions(data.questions)
      else setBankLoadError(err ? "The server took too long to answer. Please try Refresh." : (data?.error || "Could not load the questions."))
    })
  }
  const [showBelow50, setShowBelow50] = useState(false)

  useEffect(() => {
    if (!socket) return
    ;(socket as any).emit("manager:getPlayerNames", (data: Record<string, string>) => {
      setNameCorrections(data || {})
    })
  }, [socket])

  const fetchSoloReport = (range?: { from: string | null; to: string | null }) => {
    if (!socket) return
    setSoloLoading(true)
    ;(socket as any).timeout(15000).emit("manager:getSoloReport", { from: range?.from ?? null, to: range?.to ?? null }, (err: any, data: any) => {
      setSoloLoading(false)
      if (!err && data) setSoloReport(data)
    })
  }
  // (re)fetched whenever the period filter changes — see effect after periodRange

  const fetchDiffQuestions = (days?: number) => {
    if (!socket) return
    setDiffLoading(true)
    ;(socket as any).timeout(20000).emit("manager:getDifficultQuestions", { days: days ?? diffDays }, (err: any, data: any) => {
      setDiffLoading(false)
      if (!err && data?.ok) setDiffQuestions(data.questions)
    })
  }

  useEffect(() => {
    if (!socket) return
    fetchDiffQuestions(diffDays)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socket, diffDays])

  const saveBankQuiz = () => {
    if (!socket || bankSelected.size === 0) return
    if (!bankTitle.trim()) { setBankError("Please give the quiz a name."); return }
    if (!bankAuthor.trim()) { setBankError("Please enter the author's name."); return }
    const perPerson = bankMode === "each" ? Math.floor(Number(bankCount)) || 0 : undefined
    if (perPerson !== undefined && (perPerson < 1 || perPerson >= bankSelected.size)) { setBankError(`Each person must get at least 1 question and fewer than the ${bankSelected.size} selected.`); return }
    setBankError(null)
    try { localStorage.setItem("rahoot.bankAuthor", bankAuthor.trim()) } catch {}
    setBankSaving(true)
    ;(socket as any).timeout(15000).emit("manager:saveQuestionBank",
      { title: bankTitle.trim(), createdBy: bankAuthor.trim(), region: bankRegion || (rFilter !== "all" ? rFilter : ""), token: managerToken(), perPerson,
        createdAt: new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date()),
        questionKeys: Array.from(bankSelected).filter(k => /^[0-9a-f]{16}$/.test(k)),
        questionTitles: (bankQuestions || []).filter(q => bankSelected.has(bkey(q))).map(q => q.questionTitle) },
      (err: any, data: any) => {
        setBankSaving(false)
        if (!err && data?.ok) {
          setBankSaved({ id: data.quizId, subject: data.quiz?.subject || bankTitle.trim() })
          toast.success("Quiz saved to your library", { icon: "🎉" })
          setBankSelected(new Set()); setBankTitle(""); setBankDraw(null)
          if (data.quiz) handleListChange([data.quiz, ...localListRef.current.filter((q: any) => q.id !== data.quiz.id)])
        } else setBankError(data?.error || "Could not save the quiz. Please try again.")
      }
    )
  }

  const applyName = (key: string, fallback: string) =>
    nameCorrections[key] || fallback

  useEffect(() => {
    setLocalCancelled(prev => {
      const next = { ...prev }
      ;(quizzList || []).forEach((q: any) => {
        next[q.id || ""] = Array.isArray(q.cancelledQuestions) ? q.cancelledQuestions : []
      })
      return next
    })
  }, [quizzList])

  const toggleCancelQuestion = (quizId: string, questionIndex: number) => {
    if (!socket) return
    setLocalCancelled(prev => {
      const curr = prev[quizId] || []
      const isCancelled = curr.includes(questionIndex)
      return { ...prev, [quizId]: isCancelled ? curr.filter(i => i !== questionIndex) : [...curr, questionIndex] }
    })
    ;(socket as any).emit("manager:toggleCancelledQuestion", { quizId, questionIndex })
  }

  const [activeView, setActiveView] = useState<NavView>("overview")
  const [globalSearch, setGlobalSearch] = useState("")
  const [librarySearch, setLibrarySearch] = useState("")
  const [playOpen, setPlayOpen] = useState(false)
  const [playSearch, setPlaySearch] = useState("")
  const searchRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return
      e.preventDefault(); searchRef.current?.focus()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])
  const [rFilter, setRFilter] = useState<RFilter>(initialRegion as RFilter)
  const [editingQuiz, setEditingQuiz] = useState(false)
  // Question bank: loaded when the tab is opened and when its period changes.
  useEffect(() => {
    if (activeView === "question_bank") fetchBankQuestions(diffDays)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeView, diffDays, socket])
  const [pFilter, setPFilter] = useState<PFilter>("all")
  const [pOffset, setPOffset] = useState(0)
  const [aFilter, setAFilter] = useState("all")

  useEffect(() => { setRFilter(initialRegion as RFilter) }, [initialRegion])

  const pLabel = useMemo(() => {
    const mn = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"]
    if (pFilter === "month") {
      const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + pOffset)
      return `${mn[d.getMonth()]} ${d.getFullYear()}`
    }
    if (pFilter === "week") {
      const d = new Date(); const dow = d.getDay()
      d.setDate(d.getDate() - (dow === 0 ? 6 : dow - 1) + pOffset * 7); d.setHours(0,0,0,0)
      const end = new Date(d); end.setDate(end.getDate() + 6)
      return d.getMonth() === end.getMonth()
        ? `${mn[d.getMonth()]} ${d.getDate()} – ${end.getDate()}, ${end.getFullYear()}`
        : `${mn[d.getMonth()]} ${d.getDate()} – ${mn[end.getMonth()]} ${end.getDate()}, ${end.getFullYear()}`
    }
    return "All time"
  }, [pFilter, pOffset])

  // ISO date range matching the period filter — sent to the server so the
  // Solo/Team/All-Players reports and the Activity list filter by real
  // session dates instead of each quiz's last-played date.
  const periodRange = useMemo(() => {
    if (pFilter === "month") {
      const d = new Date(); d.setDate(1); d.setHours(0, 0, 0, 0); d.setMonth(d.getMonth() + pOffset)
      const end = new Date(d); end.setMonth(end.getMonth() + 1)
      return { from: d.toISOString(), to: end.toISOString() }
    }
    if (pFilter === "week") {
      const d = new Date(); const dow = d.getDay()
      d.setDate(d.getDate() - (dow === 0 ? 6 : dow - 1) + pOffset * 7); d.setHours(0, 0, 0, 0)
      const end = new Date(d); end.setDate(end.getDate() + 7)
      return { from: d.toISOString(), to: end.toISOString() }
    }
    return { from: null as string | null, to: null as string | null }
  }, [pFilter, pOffset])

  useEffect(() => {
    if (!socket) return
    fetchSoloReport(periodRange)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socket, periodRange])

  const [sessionRows, setSessionRows] = useState<any[] | null>(null)
  useEffect(() => {
    if (!socket) return
    ;(socket as any).timeout(15000).emit("manager:getSessionsList", { from: periodRange.from, to: periodRange.to }, (err: any, data: any) => {
      if (!err && data?.ok) setSessionRows(data.rows)
    })
  }, [socket, periodRange])

  // Real daily aggregates for the Overview KPIs and trend chart
  const [trend, setTrend] = useState<{ days: any[]; summary: any } | null>(null)
  useEffect(() => {
    if (!socket) return
    ;(socket as any).timeout(15000).emit("manager:getActivityTrend", { from: periodRange.from, to: periodRange.to }, (err: any, res: any) => {
      if (!err && res?.ok) setTrend({ days: res.days, summary: res.summary })
    })
  }, [socket, periodRange])

  // Weekly engagement (active players + retention)
  const [engagement, setEngagement] = useState<any[] | null>(null)
  useEffect(() => {
    if (!socket) return
    ;(socket as any).timeout(15000).emit("manager:getEngagement", (err: any, res: any) => {
      if (!err && res?.ok) setEngagement(res.weeks)
    })
  }, [socket])

  // LDAP-known players with no activity in the selected period
  const [nonParticipants, setNonParticipants] = useState<any[] | null>(null)
  useEffect(() => {
    if (!socket) return
    ;(socket as any).timeout(20000).emit("manager:getNonParticipants", { from: periodRange.from, to: periodRange.to }, (err: any, res: any) => {
      if (!err && res?.ok) setNonParticipants(res.rows)
    })
  }, [socket, periodRange])

  // Per-player accuracy evolution, fetched on demand when a row is expanded
  const [playerTrends, setPlayerTrends] = useState<Record<string, any>>({})
  const fetchPlayerTrend = (name: string) => {
    if (!socket || playerTrends[name]) return
    ;(socket as any).timeout(15000).emit("manager:getPlayerTrend", { name }, (err: any, res: any) => {
      if (!err && res?.ok) setPlayerTrends(prev => ({ ...prev, [name]: res }))
    })
  }

  // Filters live in the URL so refresh/share keeps the same view
  useEffect(() => {
    try {
      const sp = new URLSearchParams(window.location.search)
      const v = sp.get("view"); if (v) setActiveView(v as NavView)
      const p = sp.get("period"); if (p === "month" || p === "week") setPFilter(p)
      const o = Number(sp.get("offset")); if (!Number.isNaN(o) && o) setPOffset(o)
      const r = sp.get("region"); if (r === "BR" || r === "MY" || r === "CN") setRFilter(r)
    } catch {}
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    try {
      const sp = new URLSearchParams(window.location.search)
      const setOrDel = (k: string, val: string | null) => { if (val) sp.set(k, val); else sp.delete(k) }
      setOrDel("view", activeView !== "overview" ? activeView : null)
      setOrDel("period", pFilter !== "all" ? pFilter : null)
      setOrDel("offset", pOffset !== 0 ? String(pOffset) : null)
      setOrDel("region", rFilter !== "all" ? rFilter : null)
      const qs = sp.toString()
      window.history.replaceState(null, "", qs ? `?${qs}` : window.location.pathname)
    } catch {}
  }, [activeView, pFilter, pOffset, rFilter])

  const data = useMemo(() => {
    try {
      return (localList || []).map(q => {
        const stats = Array.isArray(q?.lastSessionStats) ? q.lastSessionStats : []
        return {
          id: q?.id || "",
          subject: q?.subject || "Untitled",
          createdBy: q?.createdBy || "System",
          createdAt: q?.createdAt || "",
          lastPlayedAt: q?.lastPlayedAt || "",
          questions: Array.isArray(q?.questions) ? q.questions : [],
          region: safeRegion(q),
          category: safeCategory(q),
          group: safeGroup(q),
          date: safeParseDate(q?.createdAt),
          playedDate: safeParseDate(q?.lastPlayedAt),
          stats,
          playerCount: stats.length,
        }
      })
    } catch { return [] }
  }, [localList])

  const filtered = useMemo(() => {
    try {
      let list = data
      if (rFilter !== "all") list = list.filter(q => q.region === rFilter)
      if (aFilter !== "all") list = list.filter(q => q.createdBy === aFilter)
      if (pFilter === "month") {
        const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + pOffset)
        list = list.filter(q => { const qd = q.playedDate || q.date; return qd && qd.getMonth() === d.getMonth() && qd.getFullYear() === d.getFullYear() })
      } else if (pFilter === "week") {
        const ws = new Date(); const dow = ws.getDay()
        ws.setDate(ws.getDate() - (dow === 0 ? 6 : dow - 1) + pOffset * 7); ws.setHours(0,0,0,0)
        const we = new Date(ws); we.setDate(we.getDate() + 7)
        list = list.filter(q => { const qd = q.playedDate || q.date; return qd && qd >= ws && qd < we })
      }
      return list
    } catch { return data }
  }, [data, rFilter, pFilter, pOffset, aFilter])

  const metrics = useMemo(() => {
    try {
      let tp = 0, tc = 0, ta = 0, tt = 0
      const up = new Set<string>(), cr = new Set<string>()
      const played = filtered.filter(q => q.playerCount > 0)
      filtered.forEach(q => {
        cr.add(q.createdBy)
        tt += q.questions.reduce((a: number, x: any) => a + (x?.time || 15) + (x?.cooldown || 5), 0)
        q.stats.forEach((p: any) => {
          tp++; up.add(p?.username || p?.name || "")
          ;(p?.answers || []).forEach((a: any) => { ta++; if (a?.isCorrect) tc++ })
        })
      })
      return {
        total: filtered.length, questions: filtered.reduce((a, q) => a + q.questions.length, 0),
        sessions: played.length, players: tp, unique: up.size, creators: cr.size,
        acc: ta > 0 ? Math.round(tc / ta * 100) : 0,
        totalCorrect: tc, totalAnswers: ta,
        avgP: played.length > 0 ? Math.round(tp / played.length * 10) / 10 : 0,
        avgD: played.length > 0 ? Math.round(tt / played.length / 60 * 10) / 10 : 0,
      }
    } catch { return { total: 0, questions: 0, sessions: 0, players: 0, unique: 0, creators: 0, acc: 0, totalCorrect: 0, totalAnswers: 0, avgP: 0, avgD: 0 } }
  }, [filtered])

  // Overview KPIs from real session data (every session counts, accuracy
  // weighted by answers). Falls back to quiz-level metrics while loading.
  const kpi = useMemo(() => {
    const sm = trend?.summary
    return {
      sessions: sm?.sessions ?? metrics.sessions,
      participations: sm?.participations ?? metrics.players,
      unique: sm?.unique_players ?? metrics.unique,
      acc: sm && sm.total > 0 ? Math.round((100 * sm.correct) / sm.total) : metrics.acc,
      avgP: sm && sm.sessions > 0 ? Math.round((sm.participations / sm.sessions) * 10) / 10 : metrics.avgP,
    }
  }, [trend, metrics])

  const activity = useMemo(
    () => groupActivity(trend?.days ?? [], pFilter, periodRange.from, pLabel),
    [trend, pFilter, periodRange.from, pLabel],
  )
  const playedPeriods = activity.bars.filter(bar => bar.quizzes > 0)
  const trendLabels = playedPeriods.map(bar => bar.label)
  const participationSeries = playedPeriods.map(bar => bar.participations)
  const avgPlayersSeries = playedPeriods.map(bar => Math.round(bar.participations / bar.quizzes * 10) / 10)
  const answeredPeriods = playedPeriods.filter(bar => bar.total > 0)
  const accuracySeries = answeredPeriods.map(bar => bar.acc)

  const playerTiers = useMemo(() => {
    try {
      const p: Record<string, { name: string; c: number; t: number }> = {}
      filtered.forEach(q => q.stats.forEach((s: any) => {
        const key = s?.clientId || s?.realName || s?.username || s?.name || ""; if (!key) return
        const _name = applyName(key, s?.realName || s?.username || s?.name || key); if (isExcluded(_name)) return
        if (!p[key]) p[key] = { name: _name, c: 0, t: 0 }
        p[key].name = applyName(key, s?.realName || s?.username || s?.name || key)
        ;(s?.answers || []).forEach((a: any) => { p[key].t++; if (a?.isCorrect) p[key].c++ })
      }))
      const nameMap: Record<string, string> = {}; const merged: typeof p = {}
      Object.entries(p).forEach(([key, val]) => {
        const norm = val.name.toLowerCase().trim()
        if (nameMap[norm]) { const ek = nameMap[norm]; merged[ek].c += val.c; merged[ek].t += val.t }
        else { nameMap[norm] = key; merged[key] = { ...val } }
      })
      const tiers = { green: 0, blue: 0, amber: 0, red: 0 }
      Object.values(merged).forEach(v => {
        const acc = v.t > 0 ? Math.round(v.c / v.t * 100) : 0
        if (acc >= 65) tiers.green++
        else if (acc >= 50) tiers.blue++
        else if (acc >= 35) tiers.amber++
        else tiers.red++
      })
      return tiers
    } catch { return { green: 0, blue: 0, amber: 0, red: 0 } }
  }, [filtered, nameCorrections, applyName])

  const regionStats = useMemo(() => {
    try {
      const s = { BR: { q: 0, p: 0, c: 0, t: 0, time: 0 }, MY: { q: 0, p: 0, c: 0, t: 0, time: 0 }, CN: { q: 0, p: 0, c: 0, t: 0, time: 0 } }
      data.forEach(q => {
        const r = q.region === "MY" ? "MY" : q.region === "CN" ? "CN" : "BR"
        s[r].q++
        s[r].time += q.questions.reduce((a: number, x: any) => a + (x?.time || 15) + (x?.cooldown || 5), 0)
        q.stats.forEach((p: any) => {
          s[r].p++
          ;(p?.answers || []).forEach((a: any) => { s[r].t++; if (a?.isCorrect) s[r].c++ })
        })
      })
      return s
    } catch { return { BR: { q: 0, p: 0, c: 0, t: 0, time: 0 }, MY: { q: 0, p: 0, c: 0, t: 0, time: 0 }, CN: { q: 0, p: 0, c: 0, t: 0, time: 0 } } }
  }, [data])

  const groupStats = useMemo(() => {
    try {
      const gs: Record<string, { q: number; p: number; c: number; t: number }> = {
        ATP: { q: 0, p: 0, c: 0, t: 0 }, ATD: { q: 0, p: 0, c: 0, t: 0 }, Others: { q: 0, p: 0, c: 0, t: 0 },
      }
      filtered.forEach(q => {
        const g = q.group
        if (!gs[g]) gs[g] = { q: 0, p: 0, c: 0, t: 0 }
        gs[g].q++
        q.stats.forEach((p: any) => {
          gs[g].p++
          ;(p?.answers || []).forEach((a: any) => { gs[g].t++; if (a?.isCorrect) gs[g].c++ })
        })
      })
      return gs
    } catch { return { ATP: { q: 0, p: 0, c: 0, t: 0 }, ATD: { q: 0, p: 0, c: 0, t: 0 }, Others: { q: 0, p: 0, c: 0, t: 0 } } }
  }, [filtered])

  const monthly = useMemo(() => {
    try {
      const m: Record<string, { q: number; p: number; c: number; t: number }> = {}
      filtered.forEach(q => {
        const d = q.playedDate || q.date
        if (!d || q.playerCount === 0) return
        const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`
        if (!m[k]) m[k] = { q: 0, p: 0, c: 0, t: 0 }
        m[k].q++; m[k].p += q.playerCount
        q.stats.forEach((p: any) => (p?.answers || []).forEach((a: any) => { m[k].t++; if (a?.isCorrect) m[k].c++ }))
      })
      // Find earliest date across all quizzes (not just played)
      const allDates = filtered.map(q => q.playedDate || q.date).filter(Boolean) as Date[]
      if (allDates.length === 0) return []
      const minDate = allDates.reduce((a, b) => a < b ? a : b)
      const now = new Date()
      const mn = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"]
      const result = []
      let cur = new Date(minDate.getFullYear(), minDate.getMonth(), 1)
      const end = new Date(now.getFullYear(), now.getMonth(), 1)
      while (cur <= end) {
        const k = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, "0")}`
        const v = m[k] || { q: 0, p: 0, c: 0, t: 0 }
        result.push({ key: k, label: `${mn[cur.getMonth()]} ${String(cur.getFullYear()).slice(2)}`, players: v.p, quizzes: v.q, correct: v.c, wrong: v.t - v.c, total: v.t, acc: v.t > 0 ? Math.round(v.c / v.t * 100) : 0 })
        cur = new Date(cur.getFullYear(), cur.getMonth() + 1, 1)
      }
      return result
    } catch { return [] }
  }, [filtered])

  const weeklyInMonth = useMemo(() => {
    if (pFilter !== "month") return []
    try {
      const w: Record<number, { p: number; q: number; c: number; t: number; label: string }> = {}
      filtered.forEach(q => {
        const d = q.playedDate || q.date; if (!d || q.playerCount === 0) return
        const weekNum = Math.floor((d.getDate() - 1) / 7) + 1
        if (!w[weekNum]) w[weekNum] = { p: 0, q: 0, c: 0, t: 0, label: `Wk ${weekNum}` }
        w[weekNum].q++; w[weekNum].p += q.playerCount
        q.stats.forEach((s: any) => (s?.answers || []).forEach((a: any) => { w[weekNum].t++; if (a?.isCorrect) w[weekNum].c++ }))
      })
      return [1, 2, 3, 4, 5].map(i => ({ week: i, label: w[i]?.label || `Wk ${i}`, players: w[i]?.p || 0, quizzes: w[i]?.q || 0, correct: w[i]?.c || 0, wrong: (w[i]?.t || 0) - (w[i]?.c || 0), total: w[i]?.t || 0, acc: (w[i]?.t ?? 0) > 0 ? Math.round(w[i].c / w[i].t * 100) : 0 })).filter((_, i) => i < 4 || (w[5]?.p ?? 0) > 0)
    } catch { return [] }
  }, [filtered, pFilter])

  const weeklyDays = useMemo(() => {
    if (pFilter !== "week") return []
    try {
      const DAY = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"]
      const d: Record<number, { p: number; q: number; c: number; t: number }> = {}
      filtered.forEach(q => {
        const date = q.playedDate || q.date; if (!date || q.playerCount === 0) return
        const dow = date.getDay()
        if (!d[dow]) d[dow] = { p: 0, q: 0, c: 0, t: 0 }
        d[dow].q++; d[dow].p += q.playerCount
        q.stats.forEach((s: any) => (s?.answers || []).forEach((a: any) => { d[dow].t++; if (a?.isCorrect) d[dow].c++ }))
      })
      return [1,2,3,4,5,6,0].map(i => ({ day: DAY[i], players: d[i]?.p || 0, quizzes: d[i]?.q || 0, correct: d[i]?.c || 0, wrong: Math.max((d[i]?.t || 0) - (d[i]?.c || 0), 0), total: d[i]?.t || 0, acc: (d[i]?.t ?? 0) > 0 ? Math.round(d[i].c / d[i].t * 100) : 0 }))
    } catch { return [] }
  }, [filtered, pFilter])

  const [minGames, setMinGames] = useState(2)
  const [topPlayersRegion, setTopPlayersRegion] = useState<"all" | "BR" | "MY" | "CN">("all")
  const [topMetric, setTopMetric] = useState<"avgPts" | "avgCorrect" | "games">("avgPts")

  const topPlayers = useMemo(() => {
    try {
      const source = topPlayersRegion === "all" ? filtered : filtered.filter(q => q.region === topPlayersRegion)
      const p: Record<string, { name: string; q: number; pts: number; c: number; t: number }> = {}
      source.forEach(q => q.stats.forEach((s: any) => {
        const key = s?.clientId || s?.realName || s?.username || s?.name || ""; if (!key) return
        const _tpName = applyName(key, s?.realName || s?.username || s?.name || key); if (isExcluded(_tpName)) return
        if (!p[key]) p[key] = { name: _tpName, q: 0, pts: 0, c: 0, t: 0 }
        p[key].name = applyName(key, s?.realName || s?.username || s?.name || key)
        p[key].q++; p[key].pts += s?.points || 0
        ;(s?.answers || []).forEach((a: any) => { p[key].t++; if (a?.isCorrect) p[key].c++ })
      }))
      const nameMap: Record<string, string> = {}; const merged: typeof p = {}
      Object.entries(p).forEach(([key, val]) => {
        const norm = val.name.toLowerCase().trim()
        if (nameMap[norm]) { const ek = nameMap[norm]; merged[ek].q += val.q; merged[ek].pts += val.pts; merged[ek].c += val.c; merged[ek].t += val.t }
        else { nameMap[norm] = key; merged[key] = { ...val } }
      })
      const threshold = showBelow50 ? 1 : minGames
      const all = Object.entries(merged).filter(([, v]) => v.q >= threshold)
        .map(([, v]) => ({ name: v.name, games: v.q, totalPts: v.pts, avgPts: v.q > 0 ? Math.round(v.pts / v.q) : 0, avgCorrect: v.q > 0 ? Math.round(v.c / v.q * 10) / 10 : 0, acc: v.t > 0 ? Math.round(v.c / v.t * 100) : 0 }))
      if (showBelow50) return all.filter(p => p.acc < 50).sort((a, b) => a.acc - b.acc)
      return all.sort((a, b) => topMetric === "avgPts" ? b.avgPts - a.avgPts || b.acc - a.acc : topMetric === "avgCorrect" ? b.avgCorrect - a.avgCorrect || b.acc - a.acc : b.games - a.games || b.avgPts - a.avgPts).slice(0, 10)
    } catch { return [] }
  }, [filtered, topPlayersRegion, nameCorrections, applyName, minGames, topMetric, showBelow50])

  const topCreators = useMemo(() => {
    try {
      const c: Record<string, { q: number; r: string; display: string }> = {}
      filtered.forEach(q => { const n = q.createdBy; const norm = n.toLowerCase().trim(); if (!c[norm]) c[norm] = { q: 0, r: q.region, display: n }; c[norm].q++ })
      return Object.entries(c).map(([, v]) => ({ name: v.display, quizzes: v.q, region: v.r })).sort((a, b) => b.quizzes - a.quizzes).slice(0, 5)
    } catch { return [] }
  }, [filtered])

  const categories = useMemo(() => {
    try {
      const c: Record<string, { total: number; played: number }> = {}
      filtered.forEach(q => { if (!c[q.category]) c[q.category] = { total: 0, played: 0 }; c[q.category].total++; if (q.playerCount > 0) c[q.category].played++ })
      return Object.entries(c).map(([n, v]) => ({ name: n, count: v.total, played: v.played })).sort((a, b) => b.count - a.count)
    } catch { return [] }
  }, [filtered])

  const hardest = useMemo(() => {
    try {
      return filtered.filter(q => q.playerCount > 2).map(q => {
        let c = 0, t = 0
        q.stats.forEach((p: any) => (p?.answers || []).forEach((a: any) => { t++; if (a?.isCorrect) c++ }))
        return { subject: q.subject, region: q.region, players: q.playerCount, acc: t > 0 ? Math.round(c / t * 100) : 0 }
      }).sort((a, b) => a.acc - b.acc).slice(0, 4)
    } catch { return [] }
  }, [filtered])

  // Real sessions from the database (period-filtered server-side) — the old
  // version listed quizzes by last-played, hiding earlier sessions entirely.
  const recent = useMemo(() => {
    try {
      if (!sessionRows) return []
      const quizById = new Map(data.map(q => [q.id, q]))
      return sessionRows
        .map((r: any) => {
          const q = quizById.get(r.quiz_id)
          return {
            sessionId: r.session_id,
            id: r.quiz_id,
            subject: q?.subject || r.quiz_title,
            createdBy: q?.createdBy || "System",
            region: q?.region || "BR",
            group: q?.group || "",
            questions: q?.questions || [],
            playerCount: r.player_count || 0,
            lastPlayedAt: (() => { try { return new Date(r.ended_at).toLocaleString("en-US") } catch { return r.ended_at || "--" } })(),
            acc: r.total_answers > 0 ? Math.round((r.total_correct / r.total_answers) * 100) : 0,
          }
        })
        .filter((s: any) => rFilter === "all" || s.region === rFilter)
        .slice(0, 20)
    } catch { return [] }
  }, [sessionRows, data, rFilter])

  const authors = useMemo(() => { try { return [...new Set(data.map(q => q.createdBy))].sort() } catch { return [] } }, [data])
  const allCategories = useMemo(() => { try { return [...new Set(data.map(q => q.category))].sort() } catch { return [] } }, [data])

  const [rankingCats, setRankingCats] = useState<string[]>([])
  const [rankingGroups, setRankingGroups] = useState<string[]>([])
  const [weeklyTab, setWeeklyTab] = useState<"region" | "group">("region")
  // Leaderboard rankings follow the shared period filter bar (All time /
  // Month / Week with ‹ › navigation) instead of a private week/month toggle
  const lbRange = useMemo(() => ({
    from: periodRange.from ? new Date(periodRange.from) : null,
    to: periodRange.to ? new Date(periodRange.to) : null,
  }), [periodRange])

  const toggleRankingCat = (cat: string) => setRankingCats(prev => prev.includes(cat) ? prev.filter(c => c !== cat) : [...prev, cat])
  const toggleRankingGroup = (g: string) => setRankingGroups(prev => prev.includes(g) ? prev.filter(x => x !== g) : [...prev, g])

  const weeklyTop = useMemo(() => {
    try {
      let wq = data.filter(q => q.playerCount > 0 && (!lbRange.from || (q.playedDate && q.playedDate >= lbRange.from && (!lbRange.to || q.playedDate < lbRange.to))))
      if (rankingCats.length > 0) wq = wq.filter(q => rankingCats.includes(q.category))
      const byR: Record<string, Record<string, { realName: string; games: number; pts: number; c: number; t: number; nicknames: Set<string> }>> = { BR: {}, MY: {}, CN: {} }
      wq.forEach(q => {
        const r = q.region === "MY" ? "MY" : q.region === "CN" ? "CN" : "BR"
        q.stats.forEach((s: any) => {
          const key = s?.clientId || s?.realName || s?.username || s?.name || ""; if (!key) return
          const display = applyName(key, s?.realName || s?.username || s?.name || "")
          if (isExcluded(display)) return
          const nick = s?.username || s?.name || ""
          if (!byR[r][key]) byR[r][key] = { realName: display, games: 0, pts: 0, c: 0, t: 0, nicknames: new Set() }
          byR[r][key].realName = applyName(key, s?.realName || s?.username || s?.name || byR[r][key].realName)
          if (nick && nick !== display) byR[r][key].nicknames.add(nick)
          byR[r][key].games++; byR[r][key].pts += s?.points || 0
          ;(s?.answers || []).forEach((a: any) => { byR[r][key].t++; if (a?.isCorrect) byR[r][key].c++ })
        })
      })
      const result: Record<string, any[]> = {}
      for (const region of ["BR", "MY", "CN"]) {
        const nm: Record<string, string> = {}; const mg: typeof byR["BR"] = {}
        Object.entries(byR[region]).forEach(([key, val]) => {
          const norm = val.realName.toLowerCase().trim()
          if (nm[norm]) { const ek = nm[norm]; mg[ek].games += val.games; mg[ek].pts += val.pts; mg[ek].c += val.c; mg[ek].t += val.t; val.nicknames.forEach(n => mg[ek].nicknames.add(n)) }
          else { nm[norm] = key; mg[key] = { ...val, nicknames: new Set(val.nicknames) } }
        })
        result[region] = Object.entries(mg)
          .map(([, v]) => ({ name: v.realName, nicknames: Array.from(v.nicknames).slice(0, 2), games: v.games, totalPts: v.pts, avgPts: v.games > 0 ? Math.round(v.pts / v.games) : 0, acc: v.t > 0 ? Math.round(v.c / v.t * 100) : 0 }))
          .filter(p => p.games >= minGames).sort((a, b) => b.totalPts - a.totalPts || b.avgPts - a.avgPts).slice(0, 10)
      }
      return result
    } catch { return { BR: [], MY: [], CN: [] } }
  }, [data, rankingCats, nameCorrections, applyName, minGames, lbRange])

  const weeklyTopByGroup = useMemo(() => {
    try {
      let wq = data.filter(q => q.playerCount > 0 && (!lbRange.from || (q.playedDate && q.playedDate >= lbRange.from && (!lbRange.to || q.playedDate < lbRange.to))))
      if (rankingGroups.length > 0) wq = wq.filter(q => rankingGroups.includes(q.group))
      const byG: Record<string, Record<string, { realName: string; games: number; pts: number; c: number; t: number; nicknames: Set<string> }>> = { ATP: {}, ATD: {}, Others: {} }
      wq.forEach(q => {
        const g = q.group; if (!byG[g]) byG[g] = {}
        q.stats.forEach((s: any) => {
          const key = s?.clientId || s?.realName || s?.username || s?.name || ""; if (!key) return
          const display = applyName(key, s?.realName || s?.username || s?.name || "")
          if (isExcluded(display)) return
          const nick = s?.username || s?.name || ""
          if (!byG[g][key]) byG[g][key] = { realName: display, games: 0, pts: 0, c: 0, t: 0, nicknames: new Set() }
          byG[g][key].realName = applyName(key, s?.realName || s?.username || s?.name || byG[g][key].realName)
          if (nick && nick !== display) byG[g][key].nicknames.add(nick)
          byG[g][key].games++; byG[g][key].pts += s?.points || 0
          ;(s?.answers || []).forEach((a: any) => { byG[g][key].t++; if (a?.isCorrect) byG[g][key].c++ })
        })
      })
      const result: Record<string, any[]> = {}
      for (const g of ["ATP", "ATD", "Others"]) {
        const nm: Record<string, string> = {}; const mg: typeof byG["ATP"] = {}
        Object.entries(byG[g] || {}).forEach(([key, val]) => {
          const norm = val.realName.toLowerCase().trim()
          if (nm[norm]) { const ek = nm[norm]; mg[ek].games += val.games; mg[ek].pts += val.pts; mg[ek].c += val.c; mg[ek].t += val.t; val.nicknames.forEach(n => mg[ek].nicknames.add(n)) }
          else { nm[norm] = key; mg[key] = { ...val, nicknames: new Set(val.nicknames) } }
        })
        result[g] = Object.entries(mg)
          .map(([, v]) => ({ name: v.realName, nicknames: Array.from(v.nicknames).slice(0, 2), games: v.games, totalPts: v.pts, avgPts: v.games > 0 ? Math.round(v.pts / v.games) : 0, acc: v.t > 0 ? Math.round(v.c / v.t * 100) : 0 }))
          .filter(p => p.games >= minGames).sort((a, b) => b.totalPts - a.totalPts || b.avgPts - a.avgPts).slice(0, 10)
      }
      return result
    } catch { return { ATP: [], ATD: [], Others: [] } }
  }, [data, rankingGroups, nameCorrections, applyName, minGames, lbRange])

  // The report is already period-filtered server-side, so it is the single
  // source of truth for every period (all/month/week).
  const combinedRows = useMemo(() => {
    if (!soloReport?.ok) return []
    const soloMap = new Map(soloReport.playerStats.map(p => [p.real_name, p]))
    const teamMap = new Map(soloReport.teamStats.map(p => [p.real_name, p]))
    const allNames = Array.from(new Set([...soloMap.keys(), ...teamMap.keys()]))
    return allNames.map(real_name => ({
      real_name,
      name: soloMap.get(real_name)?.display_name || teamMap.get(real_name)?.display_name || real_name,
      solo_games: soloMap.get(real_name)?.total_attempts ?? 0,
      solo_acc: soloMap.get(real_name)?.avg_accuracy ?? 0,
      solo_correct: soloMap.get(real_name)?.total_correct ?? 0,
      team_games: teamMap.get(real_name)?.games_played ?? 0,
      team_acc: teamMap.get(real_name)?.avg_accuracy ?? 0,
      team_correct: teamMap.get(real_name)?.total_correct ?? 0,
    }))
  }, [soloReport])

  const maxCC = Math.max(...categories.map(c => c.count), 1)
  const rc = ["bg-amber-400", "bg-gray-400", "bg-amber-700", "bg-gray-300", "bg-gray-300"]

  const [participationDate, setParticipationDate] = useState<string>("")
  // Day was the only granularity. A manager asking "who is missing" thinks in
  // months, not in one specific Tuesday.
  const [participationMode, setParticipationMode] = useState<"day" | "month">("day")
  const [participationMonth, setParticipationMonth] = useState<string>("")
  // Off by default: with it on the list stops being "who played" and becomes
  // "everyone", which is a different question and a much longer list.
  const [participationShowAll, setParticipationShowAll] = useState(false)
  const [participationMeta, setParticipationMeta] = useState<{ sessions: number; roster: string[]; rosterDisplayNames: Record<string, string>; months: string[] }>({ sessions: 0, roster: [], rosterDisplayNames: {}, months: [] })
  const [participationSort, setParticipationSort] = useState<"count" | "pts" | "name">("count")
  const [participationRegion, setParticipationRegion] = useState<"all" | "BR" | "MY" | "CN">("all")
  useEffect(() => { if (activeView === "participation") setParticipationRegion(rFilter as "all" | "BR" | "MY" | "CN") }, [rFilter, activeView])

  // Real per-session rows for the picked day, straight from the database —
  // the old version only saw each quiz's LAST session, hiding earlier games.
  const [dayRows, setDayRows] = useState<any[] | null>(null)
  const participationPeriod = participationMode === "day" ? participationDate : participationMonth
  useEffect(() => {
    if (!socket || !participationPeriod) { setDayRows(null); return }
    const args = participationMode === "day" ? { date: participationPeriod } : { month: participationPeriod }
    ;(socket as any).timeout(20000).emit("manager:getDayParticipation", args, (err: any, res: any) => {
      setDayRows(!err && res?.ok ? res.rows : [])
      if (!err && res?.ok) {
        setParticipationMeta({ sessions: res.sessions ?? 0, roster: res.roster ?? [], rosterDisplayNames: res.rosterDisplayNames ?? {}, months: res.months ?? [] })
      }
    })
  }, [socket, participationPeriod, participationMode])

  const dayParticipation = useMemo(() => {
    if (!participationPeriod || !dayRows) return []
    const regionOf = new Map(data.map(q => [q.id, q.region]))
    const players: Record<string, { name: string; identityName: string; count: number; pts: number; c: number; t: number; quizzes: string[] }> = {}
    dayRows.forEach((r: any) => {
      const region = regionOf.get(r.quiz_id) || "BR"
      if (participationRegion !== "all" && region !== participationRegion) return
      const key = r.real_name || ""; if (!key) return
      const identityName = applyName(key, key)
      const display = applyName(key, r.display_name || key)
      if (!players[key]) players[key] = { name: display, identityName, count: 0, pts: 0, c: 0, t: 0, quizzes: [] }
      players[key].count++; players[key].pts += r.points || 0
      players[key].c += r.correct || 0
      players[key].t += (r.correct || 0) + (r.incorrect || 0) + (r.unanswered || 0)
      if (!players[key].quizzes.includes(r.quiz_title)) players[key].quizzes.push(r.quiz_title)
    })
    const nameMap: Record<string, string> = {}; const merged: typeof players = {}
    Object.entries(players).forEach(([key, val]) => {
      const norm = val.identityName.toLowerCase().trim()
      if (nameMap[norm]) {
        const ek = nameMap[norm]; merged[ek].count += val.count; merged[ek].pts += val.pts; merged[ek].c += val.c; merged[ek].t += val.t
        val.quizzes.forEach(q => { if (!merged[ek].quizzes.includes(q)) merged[ek].quizzes.push(q) })
      } else { nameMap[norm] = key; merged[key] = { ...val, quizzes: [...val.quizzes] } }
    })
    // People who played nothing in the period. Only meaningful with no region
    // filter: someone who did not play has no quiz, therefore no region, and
    // would show up under every region tab as if they belonged to it.
    if (participationShowAll && participationRegion === "all") {
      const vistos = new Set(Object.values(merged).map(v => v.identityName.toLowerCase().trim()))
      participationMeta.roster.forEach(rn => {
        const identityName = applyName(rn, rn)
        if (vistos.has(identityName.toLowerCase().trim())) return
        vistos.add(identityName.toLowerCase().trim())
        const display = applyName(rn, participationMeta.rosterDisplayNames[rn] || rn)
        merged["zero:" + rn] = { name: display, identityName, count: 0, pts: 0, c: 0, t: 0, quizzes: [] }
      })
    }
    const result = Object.values(merged).map(p => ({ ...p, avgPts: p.count > 0 ? Math.round(p.pts / p.count) : 0, acc: p.t > 0 ? Math.round(p.c / p.t * 100) : 0 }))
    if (participationSort === "count") result.sort((a, b) => b.count - a.count)
    else if (participationSort === "pts") result.sort((a, b) => b.pts - a.pts)
    else result.sort((a, b) => a.name.localeCompare(b.name))
    return result
  }, [data, dayRows, participationPeriod, participationSort, participationRegion, nameCorrections, applyName,
      participationShowAll, participationMeta])

  // ── RENDER ─────────────────────────────────────────────────────────────────

  const ico = (d: React.ReactNode) => <svg width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.9" viewBox="0 0 24 24" strokeLinecap="round" strokeLinejoin="round">{d}</svg>
  const AREAS: { id: string; label: string; emoji: string; icon: React.ReactNode; views: { id: NavView; label: string }[] }[] = [
    { id: "overview", label: "Overview", emoji: "📊", icon: ico(<><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/></>),
      views: [{ id: "overview", label: "Summary" }, { id: "activity", label: "Activity" }, { id: "participation", label: "Participation" }] },
    { id: "people", label: "People", emoji: "👋", icon: ico(<><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75"/></>),
      views: [{ id: "players", label: "Top Players" }, { id: "leaderboard", label: "Leaderboard" }, { id: "combined", label: "All players" }, { id: "team", label: "Directory" }] },
    { id: "results", label: "Results", emoji: "🏆", icon: ico(<><path d="M18 20V10M12 20V4M6 20v-6"/></>),
      views: [{ id: "team_games", label: "Live games" }, { id: "solo", label: "Solo games" }] },
    { id: "quizzes", label: "Quizzes", emoji: "💡", icon: ico(<><path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"/><line x1="9" y1="12" x2="15" y2="12"/><line x1="9" y1="16" x2="13" y2="16"/></>),
      views: [{ id: "quizzes", label: "Library" }, { id: "question_bank", label: "Question bank" }, { id: "other_regions", label: "Other regions" }] },
  ]
  const currentArea = AREAS.find(a => a.views.some(v => v.id === activeView)) || AREAS[0]
  const gq = globalSearch.trim().toLowerCase()
  const searchHits = {
    sections: gq ? AREAS.flatMap(a => a.views.map(v => ({ id: v.id, label: `${a.label} › ${v.label}` }))).filter(v => v.label.toLowerCase().includes(gq)).slice(0, 4) : [],
    quizzes: gq ? (localList || []).filter((x: any) => (x.subject || "").toLowerCase().includes(gq) || (x.createdBy || "").toLowerCase().includes(gq)
      || (x.questions || []).some((qq: any) => String(qq.question || "").toLowerCase().includes(gq))).slice(0, 8) : [],
  }
  const playList = (localList || []).filter((x: any) => !playSearch.trim() || (x.subject || "").toLowerCase().includes(playSearch.trim().toLowerCase())).slice(0, 60)

  return (
    <div className={styles.shell}>
      <aside className={styles.sidebar} data-collapsed={sidebarCollapsed}>
        <div className={styles.brandRow}>
          {sidebarCollapsed
            ? <span className={styles.collapsedMark} aria-label="Rahoot">R</span>
            : <BrandLockup layout="stacked" tone="dark" />}
        </div>
        <LayoutGroup id="manager-sidebar">
          <nav aria-label="Manager areas" className="flex flex-1 flex-col gap-1 px-3">
            {AREAS.map(area => {
              const on = area.id === currentArea.id
              return (
                <button
                  key={area.id}
                  type="button"
                  onClick={() => setActiveView(area.views[0].id)}
                  aria-current={on ? "page" : undefined}
                  aria-label={area.label}
                  className={styles.navButton}
                  onPointerEnter={() => setNavPlay(p => ({ ...p, [area.id]: (p[area.id] || 0) + 1 }))}
                  onFocus={() => setNavPlay(p => ({ ...p, [area.id]: (p[area.id] || 0) + 1 }))}
                >
                  {on && <motion.span
                    aria-hidden="true"
                    className={styles.navPill}
                    layoutId={reducedMotion ? undefined : "active-area"}
                    transition={{ type: "spring", stiffness: 470, damping: 33 }}
                  />}
                  <span className={styles.navIcon} aria-hidden="true"><NotoEmoji emoji={area.emoji} size={22} play={navPlay[area.id] || 0} hoverPlay={false} /></span>
                  {sidebarCollapsed
                    ? <span className={styles.tip} aria-hidden="true">{area.label}</span>
                    : <span className="overflow-hidden">{area.label}</span>}
                </button>
              )
            })}
          </nav>
        </LayoutGroup>
        <div className="flex flex-col gap-1 border-t border-white/15 px-3 pt-3 pb-2">
          <button
            type="button"
            aria-expanded={!sidebarCollapsed}
            aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            onClick={() => setSidebarCollapsed(value => !value)}
            className={styles.navButton}
          >
            <svg aria-hidden="true" className="mx-2 shrink-0" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="4" width="18" height="16" rx="3" />
              <path d="M9 4v16" />
              <path d={sidebarCollapsed ? "m13 9 3 3-3 3" : "m16 9-3 3 3 3"} />
            </svg>
            {sidebarCollapsed
              ? <span className={styles.tip} aria-hidden="true">Expand sidebar</span>
              : <span>Collapse sidebar</span>}
          </button>
          <Link href="/" aria-label="Exit to player" className={styles.navButton}>
            <svg className="mx-2 shrink-0" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
            {sidebarCollapsed
              ? <span className={styles.tip} aria-hidden="true">Exit to player</span>
              : <span>Exit to player</span>}
          </Link>
          {!sidebarCollapsed && <p className="mt-1 text-center text-[10px] font-semibold text-white/65">Rahoot {APP_VERSION}</p>}
        </div>
      </aside>

      <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="shrink-0 border-b border-[#dfe7ee] bg-white px-6 pt-4 pb-3">
          <div className="flex items-center gap-4">
            <div className="min-w-0">
              <p className={clsx(styles.greeting, "truncate")}>{greeting} <NotoEmoji emoji="👋" size={18} className="inline-block align-[-3px]" /></p>
              <h1 className="text-[32px] leading-none font-black tracking-tight text-[#0c2233]">{currentArea.label}</h1>
            </div>
            <div className="relative ml-auto w-[min(34vw,460px)]">
              <input
                ref={searchRef}
                value={globalSearch}
                onChange={e => setGlobalSearch(e.target.value)}
                onKeyDown={e => { if (e.key === "Escape") { setGlobalSearch(""); (e.target as HTMLInputElement).blur() } }}
                aria-label="Search quizzes or sections"
                placeholder="Find a quiz or jump to a section…"
                className="input-chunky w-full bg-[#f8fbfd] py-2.5 pr-10 pl-4 text-sm font-semibold"
              />
              <kbd className="absolute top-1/2 right-3 -translate-y-1/2 rounded-md border border-[#cfdbe5] px-1.5 text-xs font-black text-[#93a4b3]">/</kbd>
              {globalSearch.trim() && (
                <div className="card-pop absolute top-full right-0 left-0 z-50 mt-2 grid max-h-[60vh] gap-1 overflow-y-auto bg-white p-2 shadow-[0_24px_60px_-20px_rgba(12,34,51,.45),0_0_0_1px_#dfe7ee]">
                  {searchHits.sections.map(v => (
                    <button key={v.id} onClick={() => { setActiveView(v.id); setGlobalSearch("") }}
                      className="btn-chunky flex w-full items-center justify-between bg-[#f5f8fb] px-3 py-2.5 text-left text-sm font-bold">
                      <span>{v.label}</span><span className="text-xs font-semibold text-[#93a4b3]">section</span>
                    </button>
                  ))}
                  {searchHits.quizzes.map((q: any) => (
                    <div key={q.id} className="flex items-center gap-3 rounded-xl px-3 py-2.5 hover:bg-[#f5f8fb]">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-bold text-[#0c2233]">{q.subject}</p>
                        <p className="text-xs text-[#5d7182]">{(q.questions?.length ?? 0)} questions{q.createdBy ? ` · ${q.createdBy}` : ""}</p>
                      </div>
                      <button onClick={() => { setLibrarySearch(q.subject || ""); setActiveView("quizzes"); setGlobalSearch("") }}
                        className="btn-chunky bg-[#e6f5fc] px-3 py-1.5 text-xs font-bold text-[#005f8a]">Open</button>
                      <button onClick={() => onSelect?.(q.id)}
                        className="btn-chunky bg-[#005f8a] px-3 py-1.5 text-xs font-black text-white">▶ Play</button>
                    </div>
                  ))}
                  {searchHits.sections.length + searchHits.quizzes.length === 0 && (
                    <ManagerEmptyState emoji="🔎" title={`Nothing found for “${globalSearch}”`} detail="Try a quiz title, author or section name." />
                  )}
                </div>
              )}
            </div>
            <button type="button" onClick={() => setPlayOpen(true)}
              className={clsx(styles.playNow, "btn-chunky inline-flex items-center gap-2 bg-[#ffd60a] px-5 py-2.5 text-sm font-black text-[#003f5c]")}>
              <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4a1 1 0 0 0-1 1v14a1 1 0 0 0 1.5.86l12-7a1 1 0 0 0 0-1.72l-12-7A1 1 0 0 0 7 4Z" /></svg>
              Play now
            </button>
          </div>
          <div className="mt-3">
            <SegmentedControl label={`${currentArea.label} views`} options={currentArea.views} value={activeView} onChange={setActiveView} size="sm" />
          </div>
        </header>

        {/* ── Play now: pick a quiz, open the TV lobby ─────────────────────── */}
        {playOpen && (
          <div className="fixed inset-0 z-[300] flex items-start justify-center bg-[#0c2233]/50 pt-[10vh] backdrop-blur-sm" onClick={() => setPlayOpen(false)}>
            <div role="dialog" aria-modal="true" aria-label="Play a quiz now"
              className="card-pop w-[min(720px,92vw)] bg-white p-6 shadow-2xl" onClick={e => e.stopPropagation()}
              onKeyDown={e => { if (e.key === "Escape") setPlayOpen(false) }}>
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-xl font-black text-[#0c2233]">Play a quiz now</h2>
                <button onClick={() => setPlayOpen(false)} className="btn-chunky bg-[#edf4f8] px-3 py-1 text-sm font-bold text-[#496375]">Close</button>
              </div>
              <input autoFocus value={playSearch} onChange={e => setPlaySearch(e.target.value)} aria-label="Find a quiz to play" placeholder="Which quiz are we playing?"
                className="input-chunky mb-3 w-full px-4 py-3 text-base font-semibold" />
              <div className="max-h-[52vh] overflow-y-auto">
                {playList.map((q: any) => (
                  <button key={q.id} onClick={() => { setPlayOpen(false); onSelect?.(q.id) }}
                    className="btn-chunky mb-1.5 flex w-full items-center gap-4 bg-[#f5f8fb] px-3 py-3 text-left">
                    <span className="h-11 w-11 shrink-0 rounded-xl" style={{ background: quizCoverStyle(safeCategory(q)).background }} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-base font-extrabold text-[#0c2233]">{q.subject}</span>
                      <span className="text-sm text-[#5d7182]">{q.questions?.length ?? 0} questions{q.createdBy ? ` · ${q.createdBy}` : ""}</span>
                    </span>
                    <span className="rounded-xl bg-[#009edf] px-4 py-2 text-sm font-black text-white">▶ Play</span>
                  </button>
                ))}
                {playList.length === 0 && <ManagerEmptyState emoji="🔎" title="No quiz matches" detail="Try another title or clear the search." />}
              </div>
            </div>
          </div>
        )}

        {/* ── Inline filter bar ────────────────────────────────────────────── */}
        {activeView !== "team" && !(activeView === "quizzes" && editingQuiz) && (
          <div className="shrink-0 flex flex-wrap items-center gap-x-5 gap-y-3 border-b border-[#e6edf3] bg-white px-6 py-3">
            {/* Leaderboard shows all regions side by side and has no author concept,
                so it only gets the shared period controls */}
            {activeView !== "leaderboard" && (
              <div role="group" aria-label="Region" className="flex items-center gap-1.5">
                {(["all","BR","MY","CN"] as RFilter[]).map(r => {
                  const cnt = r === "all" ? regionStats.BR.q + regionStats.MY.q + regionStats.CN.q : regionStats[r]?.q ?? 0
                  const on = rFilter === r
                  return (
                    <button key={r} type="button" onClick={() => setRFilter(r)} aria-pressed={on}
                      className={clsx("flex h-9 items-center gap-2 rounded-full border-2 pr-3.5 pl-2.5 text-sm font-bold transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#ffd60a]",
                        on ? "border-[#005f8a] bg-[#005f8a] text-white" : "border-[#e6edf3] bg-white text-[#385568] hover:border-[#bfe6f7] hover:bg-[#f5fbfe]")}>
                      <NotoEmoji emoji={r === "BR" ? "🇧🇷" : r === "MY" ? "🇲🇾" : r === "CN" ? "🇨🇳" : "✨"} size={18} />
                      {r === "all" ? "All" : r}
                      <span className={clsx("rounded-full px-1.5 text-xs font-extrabold tabular-nums", on ? "bg-white/20" : "bg-[#eef3f7] text-[#5d7182]")}>{cnt}</span>
                    </button>
                  )
                })}
              </div>
            )}
            {activeView !== "quizzes" && (<>
              {activeView !== "leaderboard" && <span aria-hidden="true" className="h-7 w-px bg-[#e6edf3]" />}
              <SegmentedControl
                label="Period"
                value={pFilter}
                onChange={(v) => { setPFilter(v as PFilter); setPOffset(0) }}
                options={[{ id: "all", label: "All time" }, { id: "month", label: "Month" }, { id: "week", label: "Week" }] as { id: PFilter; label: string }[]}
              />
              {pFilter !== "all" && (
                <div role="group" aria-label={pFilter === "month" ? "Choose month" : "Choose week"} className="flex items-center gap-2">
                  <button type="button" onClick={() => setPOffset(p => p - 1)}
                    aria-label={pFilter === "month" ? "Previous month" : "Previous week"}
                    className="grid size-9 place-items-center rounded-full border-2 border-[#e6edf3] bg-white text-[#005f8a] transition-colors hover:border-[#009edf] hover:bg-[#e6f5fc] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#ffd60a]">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>
                  </button>
                  <span aria-live="polite" className={clsx("text-center text-sm font-extrabold text-[#0c2233] tabular-nums", pFilter === "week" ? "min-w-[11.5rem]" : "min-w-[7.5rem]")}>
                    {pLabel}{pOffset === 0 && <span className="ml-1.5 rounded-full bg-[#fff6cc] px-1.5 py-0.5 text-[11px] font-extrabold text-[#6c4500]">now</span>}
                  </span>
                  <button type="button" onClick={() => setPOffset(p => Math.min(p + 1, 0))} disabled={pOffset >= 0}
                    aria-label={pFilter === "month" ? "Next month" : "Next week"}
                    className="grid size-9 place-items-center rounded-full border-2 border-[#e6edf3] bg-white text-[#005f8a] transition-colors hover:border-[#009edf] hover:bg-[#e6f5fc] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#ffd60a] disabled:cursor-not-allowed disabled:border-[#eef3f7] disabled:bg-[#f5f8fb] disabled:text-[#c3d0da] disabled:hover:bg-[#f5f8fb]">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
                  </button>
                </div>
              )}
              {activeView !== "leaderboard" && (
                <label className="ml-auto flex items-center gap-2 text-sm font-bold text-[#5d7182]">
                  Author
                  <span className="relative">
                    <select value={aFilter} onChange={e => setAFilter(e.target.value)} aria-label="Filter by quiz author"
                      className="h-9 min-w-[10rem] cursor-pointer appearance-none rounded-full border-2 border-[#e6edf3] bg-white pr-9 pl-4 text-sm font-bold text-[#0c2233] transition-colors hover:border-[#bfe6f7] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#ffd60a]">
                      <option value="all">All authors</option>
                      {authors.map(a => <option key={a} value={a}>{a}</option>)}
                    </select>
                    <svg className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-[#5d7182]" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
                  </span>
                </label>
              )}
            </>)}
          </div>
        )}
        {activeView === "quizzes" ? (
          <div className="relative min-h-0 flex-1 overflow-hidden">
            <SelectQuizz key={librarySearch} onEditingChange={setEditingQuiz} initialSearch={librarySearch} quizzList={localList} onSelect={onSelect || (() => {})} onListChange={handleListChange} regionFilter={rFilter} />
          </div>
        ) : activeView === "other_regions" ? (
          <div className="flex-1 overflow-auto p-5">
            <OtherRegions onCopied={(quiz) => handleListChange([quiz, ...localListRef.current.filter((q: any) => q.id !== quiz.id)])} />
          </div>
        ) : activeView === "team" ? (
          <div className="flex-1 overflow-auto p-5">
            <ManagerPlayers quizzList={localList} regionFilter={rFilter} />
          </div>
        ) : null}
        <div className={clsx("flex-1 min-h-0 overflow-auto p-5 flex flex-col gap-5", (activeView === "quizzes" || activeView === "team") && "hidden")}>

          {/* ── OVERVIEW ──────────────────────────────────────────────────── */}
          {activeView === "overview" && (<>

            <div className="grid grid-cols-4 gap-4">
              <KpiCard label="Total Quizzes" value={metrics.total} count={{ value: metrics.total }}
                icon={<span aria-hidden="true" className="grid size-10 place-items-center rounded-xl bg-[#e6f5fc]"><NotoEmoji emoji="📚" size={26} /></span>}
                detail={<>{metrics.questions} questions<br />{kpi.sessions} sessions played</>} />
              <KpiCard label="Participations" value={kpi.participations.toLocaleString()} count={{ value: kpi.participations, localized: true }}
                icon={<span aria-hidden="true" className="grid size-10 place-items-center rounded-xl bg-[#e6f5fc]"><NotoEmoji emoji="👋" size={26} /></span>}
                detail={<>{kpi.unique} unique players<br />{metrics.creators} content creators</>}
                series={participationSeries} delta={trendDelta(participationSeries, trendLabels)} />
              <KpiCard label="Avg / Session" value={kpi.avgP} count={{ value: kpi.avgP, fractionDigits: 1 }}
                icon={<span aria-hidden="true" className="grid size-10 place-items-center rounded-xl bg-[#fff0ae]"><NotoEmoji emoji="⚡" size={26} /></span>}
                detail={<>Players per session<br />{metrics.avgD} min avg duration</>}
                series={avgPlayersSeries} delta={trendDelta(avgPlayersSeries, trendLabels)} />
              <KpiCard label="Overall Accuracy" value={`${kpi.acc}%`} count={{ value: kpi.acc, suffix: "%" }}
                icon={<span aria-hidden="true" className="grid size-10 place-items-center rounded-xl bg-[#fff0ae]"><NotoEmoji emoji="🎯" size={26} /></span>}
                detail={<>{kpi.acc >= 65 ? "Good" : kpi.acc >= 50 ? "Getting there" : "Needs work"}<br />Weighted across all answers</>}
                series={accuracySeries} delta={trendDelta(accuracySeries, answeredPeriods.map(bar => bar.label), " pp")} />
            </div>

            <ActivityAccuracyChart bars={activity.bars} subtitle={activity.subtitle} compact={pFilter === "all"} />
            {engagement && engagement.length > 1 && <EngagementChart weeks={engagement} />}

            {/* 3-col */}
            <div className="grid grid-cols-3 gap-3">
              <ChartCard title="Accuracy by month">
                <div className="flex flex-col gap-4">
                  {monthly.map(m => (
                    <div key={m.key}>
                      <div className="mb-2 flex items-center justify-between">
                        <span className="text-sm font-bold text-[#0c2233]">{m.label}</span>
                        <span className={clsx("rounded-full px-2.5 py-0.5 text-[13px] font-extrabold tabular-nums", m.acc >= 50 ? "bg-[#e6f5fc] text-[#007ab8]" : "bg-[#ffecea] text-[#d6503f]")}>{m.acc}%</span>
                      </div>
                      <AccuracyBar value={m.acc} />
                    </div>
                  ))}
                  {monthly.length === 0 && <ManagerEmptyState emoji="📊" title="No months yet" />}
                </div>
              </ChartCard>
              <ChartCard title="Top creators">
                <div className="flex flex-col gap-4">
                  {topCreators.map((c, i) => (
                    <div key={c.name} className="flex items-center gap-3 rounded-2xl bg-[#f5f8fb] px-3 py-2.5">
                      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-white text-lg shadow-[0_0_0_1px_#e6edf3]">{["🥇", "🥈", "🥉"][i] ?? <span className="text-sm font-black text-[#5d7182]">{i + 1}</span>}</span>
                      <div className="flex-1 min-w-0">
                        <div className="truncate text-sm font-extrabold text-[#0c2233]">{c.name}</div>
                        <div className="mt-0.5 flex items-center gap-1.5">
                          <Tag region={c.region}/>
                          <span className="text-xs font-semibold text-[#5d7182]">{c.quizzes} quiz{c.quizzes !== 1 ? "zes" : ""}</span>
                        </div>
                      </div>
                    </div>
                  ))}
                  {topCreators.length === 0 && <ManagerEmptyState emoji="💡" title="No creators yet" />}
                </div>
              </ChartCard>
              <ChartCard title="Categories">
                <div className="flex flex-col gap-4">
                  {categories.slice(0, 6).map(c => (
                    <div key={c.name}>
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-[#0c2233] leading-tight">{c.name}</span>
                        <span className="shrink-0 rounded-full bg-[#f5f8fb] px-2 py-0.5 text-xs font-extrabold text-[#5d7182] tabular-nums">{c.played}/{c.count} played</span>
                      </div>
                      <AccuracyBar value={Math.round(c.count / maxCC * 100)} detail={`${c.count} quizzes`} />
                    </div>
                  ))}
                  {categories.length === 0 && <ManagerEmptyState emoji="📚" title="No categories yet" />}
                </div>
              </ChartCard>
            </div>

            {/* By Region */}
            <div className="grid grid-cols-1 gap-4">
              <ChartCard title="By region" description="Accuracy, quizzes and players per site.">
                <div className="flex gap-4">
                  {(["BR","MY","CN"] as const).map(reg => {
                    const rs = regionStats[reg]
                    const acc = rs.t > 0 ? Math.round(rs.c / rs.t * 100) : 0
                    return (
                      <div key={reg} className={clsx("flex flex-1 items-center gap-4 rounded-2xl px-5 py-4", rs.q > 0 ? "bg-[#f5f8fb]" : "bg-[#f5f8fb]/60")}>
                        <AccRing v={acc} size={72}/>
                        <div>
                          <Tag region={reg}/>
                          <div className="mt-1.5 text-sm font-extrabold text-[#0c2233] tabular-nums">{rs.q} {rs.q === 1 ? "quiz" : "quizzes"} · {rs.p} {rs.p === 1 ? "player" : "players"}</div>
                          <div className="mt-0.5 text-xs font-semibold text-[#5d7182]">{rs.q > 0 ? (acc >= 65 ? "Doing great 🔥" : acc >= 50 ? "On track 👍" : "Room to grow 💪") : "No games yet"}</div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </ChartCard>
            </div>

            {/* Performance row — Accuracy Breakdown | Player Tiers | Group Performance */}
            <div className="grid grid-cols-3 gap-4">
              <AccuracyDonut correct={metrics.totalCorrect} total={metrics.totalAnswers} />

              {/* Panel B — Player Tiers */}
              <ChartCard title="Player Tiers" description="How many players sit in each accuracy band.">
                {(() => {
                  const tierData = [
                    { label: "65%+", emoji: "🔥", count: playerTiers.green, color: "#22b07d", top: "#3fd19b" },
                    { label: "50–64%", emoji: "😎", count: playerTiers.blue, color: "#009edf", top: "#4cc3f0" },
                    { label: "35–49%", emoji: "💪", count: playerTiers.amber, color: "#f2a900", top: "#ffd060" },
                    { label: "< 35%", emoji: "🤔", count: playerTiers.red, color: "#ff6f5e", top: "#ffa79c" },
                  ]
                  const maxTier = Math.max(...tierData.map(t => t.count), 1)
                  return (
                    <div className="flex flex-col gap-4 pt-1">
                      {tierData.map(t => (
                        <div key={t.label} className="flex items-center gap-3">
                          <NotoEmoji emoji={t.emoji} size={24} />
                          <span className="w-16 shrink-0 text-[13px] font-bold text-[#0c2233] tabular-nums">{t.label}</span>
                          <div className="h-4 flex-1 overflow-hidden rounded-full bg-[#eef3f7]">
                            {t.count > 0 && <div className={clsx(managerUi.rowBar, "h-full rounded-full")} style={{ width: `${Math.max(8, (t.count / maxTier) * 100)}%`, background: `linear-gradient(90deg, ${t.color}, ${t.top})` }}/>}
                          </div>
                          <span className="w-8 shrink-0 text-right text-[15px] font-black text-[#0c2233] tabular-nums">{t.count}</span>
                        </div>
                      ))}
                      {(playerTiers.green + playerTiers.blue + playerTiers.amber + playerTiers.red) === 0 && (
                        <ManagerEmptyState emoji="👀" title="No players yet" />
                      )}
                    </div>
                  )
                })()}
              </ChartCard>

              {/* Panel C — Group Performance */}
              <ChartCard title="Groups" description="Accuracy per team group.">
                <div className="grid grid-cols-3 gap-3">
                  {(["ATP","ATD","Others"] as const).map(g => {
                    const gs = groupStats[g] || { q: 0, p: 0, c: 0, t: 0 }
                    const acc = gs.t > 0 ? Math.round(gs.c / gs.t * 100) : 0
                    const col = GROUP_COLORS[g]
                    return (
                      <div key={g} className="flex flex-col items-center gap-2.5 rounded-2xl bg-[#f5f8fb] px-2 py-4">
                        <AccRing v={acc} size={68}/>
                        <span className={clsx("rounded-full px-2.5 py-0.5 text-xs font-extrabold", col.bg, col.text)}>{g}</span>
                        <div className="text-xs font-bold text-[#5d7182] tabular-nums">{gs.q} {gs.q === 1 ? "quiz" : "quizzes"}</div>
                      </div>
                    )
                  })}
                </div>
              </ChartCard>
            </div>

            {/* Hardest Questions — full width */}
            <div className="card-pop rounded-[20px] bg-white p-6">
              <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
                <h3 className="flex items-center gap-2 text-base font-extrabold text-[#0c2233]"><NotoEmoji emoji="🤔" size={22} /> Hardest questions</h3>
                <div className="flex items-center gap-3">
                  <SegmentedControl size="sm" label="Hardest questions period" value={String(diffDays)}
                    onChange={(v) => setDiffDays(Number(v) as typeof diffDays)}
                    options={([[7, "7 days"], [30, "30 days"], [90, "90 days"], [0, "All time"]] as const).map(([d, label]) => ({ id: String(d), label }))} />
                  <button onClick={() => setActiveView("question_bank")} className="rounded-full px-3 py-1.5 text-[13px] font-bold text-[#005f8a] transition-colors hover:bg-[#e6f5fc]">Question bank →</button>
                </div>
              </div>
              <div className="flex flex-col gap-2.5">
                {(diffLoading || diffQuestions === null) && (
                  <div className="flex flex-col items-center justify-center py-6 gap-2">
                    <div className="w-5 h-5 rounded-full border-2 border-primary border-t-transparent animate-spin" />
                    <p className="text-[13px] text-[#5d7182]">Loading question data…</p>
                  </div>
                )}
                {!diffLoading && diffQuestions && diffQuestions.slice(0, 5).map((q, i) => {
                  const [ink, bg, bar] = q.errorRate >= 70 ? ["#b4233f", "#fde1e6", "#e21b3c"] : q.errorRate >= 50 ? ["#8a5a00", "#fff0c2", "#f0a500"] : ["#005f8a", "#e1f3fb", "#009edf"]
                  const when = (() => { try { return q.lastAnswered ? new Date(q.lastAnswered).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "" } catch { return "" } })()
                  return (
                    <div key={i} className="flex items-center gap-4 rounded-2xl bg-[#f5f8fb] px-4 py-3.5 transition-colors hover:bg-[#eaf4fa]">
                      <span className="grid size-9 shrink-0 place-items-center rounded-xl text-[15px] font-black tabular-nums" style={{ background: bg, color: ink }}>{i + 1}</span>
                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-2 text-[15px] leading-snug font-bold text-[#0c2233]">{q.questionTitle}</p>
                        <div className="mt-2 flex items-center gap-3">
                          <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-white shadow-[inset_0_0_0_1px_#dfe7ee]">
                            <div className="h-full rounded-full" style={{ width: `${Math.max(q.errorRate, 3)}%`, background: `linear-gradient(90deg, ${bar}cc, ${bar})` }} />
                          </div>
                          <span className="shrink-0 text-xs font-semibold text-[#5d7182] tabular-nums">{q.timesAnswered} answers{when ? ` · ${when}` : ""}</span>
                        </div>
                      </div>
                      <span className="shrink-0 rounded-full px-3 py-1.5 text-[13px] font-black tabular-nums" style={{ background: bg, color: ink }}>{q.errorRate}% wrong</span>
                    </div>
                  )
                })}
                {!diffLoading && diffQuestions !== null && diffQuestions.length === 0 && <p className="text-sm text-gray-400 text-center py-4">{diffDays > 0 ? `No sessions in the last ${diffDays} days — try a wider period` : "No data yet — play more sessions first"}</p>}
              </div>
            </div>
          </>)}

          {/* ── TOP PLAYERS ───────────────────────────────────────────────── */}
          {activeView === "players" && (
            <div className="rounded-[14px] border border-[#dfe7ee] bg-white p-5 shadow-sm">
              <div className="mb-2 flex items-center justify-between flex-wrap gap-3">
                <h3 className="text-base font-semibold text-gray-800">{showBelow50 ? "Players below 50% accuracy" : "Top players"}</h3>
                <div className="flex items-center gap-2 flex-wrap">
                  <SegmentedControl label="Top player metric" value={topMetric} onChange={setTopMetric} options={[
                    { id: "avgPts", label: "Avg pts" },
                    { id: "avgCorrect", label: "Avg correct" },
                    { id: "games", label: "Total games" },
                  ]} />
                  <button
                    onClick={() => setShowBelow50(v => !v)}
                    className={clsx("btn-chunky rounded-full px-3 py-1.5 text-xs font-bold",
                      showBelow50 ? "bg-red-500 text-white" : "bg-gray-100 text-gray-400 hover:bg-red-50 hover:text-red-500")}>
                    Below 50%
                  </button>
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs text-gray-400">Min games:</span>
                    {[1, 2, 3, 5].map(n => (
                      <button key={n} onClick={() => setMinGames(n)}
                        className={clsx("btn-chunky rounded-full px-2.5 py-1.5 text-xs font-bold",
                          minGames === n ? "bg-[#005f8a] text-white" : "bg-gray-100 text-gray-400 hover:bg-gray-200")}>{n}+</button>
                    ))}
                  </div>
                </div>
              </div>
              <p className="mb-5 text-sm text-gray-400">
                {showBelow50 ? `${topPlayers.length} player${topPlayers.length !== 1 ? "s" : ""} with accuracy below 50% · at least 1 game` : `Sorted by ${topMetric === "avgPts" ? "avg points" : topMetric === "avgCorrect" ? "avg correct answers" : "total games played"} · Min ${minGames} ${minGames === 1 ? "game" : "games"}`}
              </p>
              <DataTable>
                <DataTableHeader className="flex gap-3 px-3">
                  <TH cls="w-8 text-center">#</TH>
                  <TH cls="flex-1">Player</TH>
                  <TH cls="w-16 text-center">Games</TH>
                  <TH cls="w-20 text-center">{topMetric === "avgPts" ? "Avg pts" : topMetric === "avgCorrect" ? "Avg cor" : "Total pts"}</TH>
                  <TH cls="w-36 text-right">Accuracy</TH>
                </DataTableHeader>
                {topPlayers.map((p, i) => (
                  <DataTableRow key={p.name + i} className={clsx("flex items-center gap-3 px-3 py-2", !showBelow50 && i < 3 && "bg-amber-50/40")}>
                    <div className="w-8 shrink-0 text-center">
                      {!showBelow50 && i < 3 ? <RankMedal rank={i + 1} /> : <span className={clsx("inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold text-white", rc[i] || "bg-gray-300")}>{i+1}</span>}
                    </div>
                    <div className="flex min-w-0 flex-1 items-center gap-2.5">
                      <InitialsAvatar name={p.name} />
                      <span className="truncate text-sm font-bold text-[#0c2233]">{p.name}</span>
                    </div>
                    <span className="w-16 shrink-0 text-center text-sm text-gray-500">{p.games}</span>
                    <span className="w-20 shrink-0 text-center text-sm font-bold text-gray-700">{topMetric === "avgPts" ? p.avgPts : topMetric === "avgCorrect" ? p.avgCorrect : p.totalPts}</span>
                    <div className="w-36 shrink-0 flex justify-end"><AccBar v={p.acc}/></div>
                  </DataTableRow>
                ))}
                {topPlayers.length === 0 && <ManagerEmptyState emoji="🎯"
                  title={showBelow50 ? "No players below 50% accuracy" : `No players with ${minGames}+ games yet`}
                  detail="Try a wider period or a different filter." />}
              </DataTable>
            </div>
          )}

          {/* ── LEADERBOARD ───────────────────────────────────────────────── */}
          {activeView === "leaderboard" && (
            <div className="rounded-[14px] border border-[#dfe7ee] bg-white shadow-sm">
              <div className="px-6 pt-4 pb-3 border-b border-gray-100">
                <div className="flex items-center justify-between flex-wrap gap-3">
                  <div>
                    <h3 className="text-base font-semibold text-gray-800">Leaderboard — Top 10</h3>
                    <p className="text-sm text-gray-400 mt-1">{pLabel}</p>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <SegmentedControl label="Leaderboard grouping" value={weeklyTab} onChange={setWeeklyTab} options={[
                      { id: "region", label: "By Region" },
                      { id: "group", label: "By Group" },
                    ]} />
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs text-gray-400">Min:</span>
                      {[1,2,3,5].map(n => <button key={n} onClick={() => setMinGames(n)} className={clsx("btn-chunky rounded-full px-2.5 py-1.5 text-xs font-bold", minGames === n ? "bg-[#005f8a] text-white" : "bg-gray-100 text-gray-400 hover:bg-gray-200")}>{n}+</button>)}
                    </div>
                  </div>
                </div>
              </div>

              {weeklyTab === "region" && (
                <div className="p-4 flex flex-col gap-3">
                  <div className="flex flex-wrap gap-2">
                    <button onClick={() => setRankingCats([])} className={clsx("btn-chunky rounded-full px-3 py-1.5 text-xs font-bold", rankingCats.length === 0 ? "bg-[#005f8a] text-white" : "bg-gray-100 text-gray-500 hover:bg-gray-200")}>All categories</button>
                    {allCategories.map(cat => <button key={cat} onClick={() => toggleRankingCat(cat)} className={clsx("btn-chunky rounded-full px-3 py-1.5 text-xs font-bold", rankingCats.includes(cat) ? "bg-[#005f8a] text-white" : "bg-gray-100 text-gray-500 hover:bg-gray-200")}>{cat}</button>)}
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    {(["BR", "MY", "CN"] as const).map(region => (
                      <div key={region} className="rounded-xl border border-[#dfe7ee]" style={{ borderTop: `3px solid ${region === "BR" ? "#16a34a" : region === "MY" ? "#2563eb" : "#dc2626"}` }}>
                        <div className="px-4 py-2 flex items-center gap-2 bg-gray-50/60 border-b border-gray-100">
                          <Tag region={region}/><span className="text-sm font-semibold text-gray-700">Top 10</span><span className="ml-auto text-xs text-gray-400">Score · Avg</span>
                        </div>
                        {(weeklyTop[region] || []).length === 0 ? <ManagerEmptyState emoji="🏁" title="No games in this period" detail="Try a wider date range." /> : (
                          <DataTable className="m-2">
                            <DataTableHeader className="flex gap-2 px-2">
                              <TH cls="w-8 text-center">#</TH><TH cls="flex-1">Player</TH><TH cls="w-10 text-center">G</TH><TH cls="w-20 text-right">Score</TH><TH cls="w-16 text-right">Acc</TH>
                            </DataTableHeader>
                            {(weeklyTop[region] || []).map((p: any, i: number) => (
                              <DataTableRow key={i} className={clsx("flex items-center gap-2 px-2 py-1.5", i < 3 && "bg-amber-50/50")}>
                                <div className="w-8 shrink-0 text-center text-sm leading-none"><RankMedal rank={i + 1} /></div>
                                <InitialsAvatar name={p.name} />
                                <div className="flex-1 min-w-0">
                                  <div className="text-[13px] font-bold text-[#0c2233] truncate">{p.name}</div>
                                  {p.nicknames.length > 0 && <div className="text-xs text-gray-400 truncate">aka {p.nicknames[0]}</div>}
                                </div>
                                <div className="w-10 shrink-0 text-center text-sm text-gray-500">{p.games}</div>
                                <div className="w-20 shrink-0 text-right"><span className="text-[13px] font-bold text-gray-800 tabular-nums">{p.totalPts}</span><span className="block text-[10px] text-gray-400 tabular-nums">{p.avgPts}/game</span></div>
                                <div className="w-16 shrink-0 flex justify-end"><AccBadge v={p.acc}/></div>
                              </DataTableRow>
                            ))}
                          </DataTable>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {weeklyTab === "group" && (
                <div className="p-4 flex flex-col gap-3">
                  <div className="flex flex-wrap gap-2">
                    <button onClick={() => setRankingGroups([])} className={clsx("btn-chunky rounded-full px-3 py-1.5 text-xs font-bold", rankingGroups.length === 0 ? "bg-[#005f8a] text-white" : "bg-gray-100 text-gray-500 hover:bg-gray-200")}>All groups</button>
                    {(["ATP","ATD","Others"] as const).map(g => <button key={g} onClick={() => toggleRankingGroup(g)} className={clsx("btn-chunky rounded-full px-3 py-1.5 text-xs font-bold", rankingGroups.includes(g) ? "bg-[#005f8a] text-white" : "bg-gray-100 text-gray-500 hover:bg-gray-200")}>{g}</button>)}
                  </div>
                  <div className="grid grid-cols-[repeat(auto-fit,minmax(250px,1fr))] gap-3">
                    {(["ATP","ATD","Others"] as const).map(g => {
                      const col = GROUP_COLORS[g]
                      return (
                        <div key={g} className="rounded-xl border border-[#dfe7ee]" style={{ borderTop: `3px solid ${col.border}` }}>
                          <div className="px-4 py-2 flex items-center gap-2 bg-gray-50/60 border-b border-gray-100">
                            <GroupTag group={g}/><span className="text-sm font-semibold text-gray-700">Top 10</span><span className="ml-auto text-xs text-gray-400">Pts</span>
                          </div>
                          {(weeklyTopByGroup[g] || []).length === 0 ? <ManagerEmptyState emoji="🏁" title="No games in this period" detail="Try a wider date range." /> : (
                            <DataTable className="m-2">
                              <DataTableHeader className="flex gap-2 px-2">
                                <TH cls="w-7 text-center">#</TH><TH cls="flex-1">Player</TH><TH cls="w-10 text-center">G</TH><TH cls="w-20 text-right">Score</TH><TH cls="w-14 text-right">Acc</TH>
                              </DataTableHeader>
                              {(weeklyTopByGroup[g] || []).map((p: any, i: number) => (
                                <DataTableRow key={i} className={clsx("flex items-center gap-2 px-2 py-1.5", i < 3 && "bg-amber-50/50")}>
                                  <div className="w-7 shrink-0 text-center text-sm leading-none"><RankMedal rank={i + 1} /></div>
                                  <InitialsAvatar name={p.name} />
                                  <div className="flex-1 min-w-0">
                                    <div className="text-[13px] font-bold text-[#0c2233] truncate">{p.name}</div>
                                    {p.nicknames.length > 0 && <div className="text-xs text-gray-400 truncate">{p.nicknames[0]}</div>}
                                  </div>
                                  <div className="w-10 shrink-0 text-center text-sm text-gray-500">{p.games}</div><div className="w-20 shrink-0 text-right"><span className="text-[13px] font-bold text-gray-800 tabular-nums">{p.totalPts}</span><span className="block text-[10px] text-gray-400 tabular-nums">{p.avgPts}/game</span></div>
                                  <div className="w-14 shrink-0 flex justify-end"><AccBadge v={p.acc}/></div>
                                </DataTableRow>
                              ))}
                            </DataTable>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ── PARTICIPATION BY DAY ──────────────────────────────────────── */}
          {activeView === "participation" && (<div className="flex flex-col gap-5">
            <div className="rounded-2xl bg-white shadow-sm border border-gray-100 overflow-hidden">
              <div className="px-6 pt-4 pb-3 border-b border-gray-100">
                <div className="flex items-center justify-between flex-wrap gap-3">
                  <div>
                    <h3 className="text-base font-semibold text-gray-800">Participation by {participationMode}</h3>
                    <p className="text-sm text-gray-400 mt-1">
                      {participationMode === "day"
                        ? "Who took part on a specific date, and how many times"
                        : "Who took part over the whole month, and how many sessions each played"}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <div className="flex rounded-lg overflow-hidden border border-gray-200">
                      {(["day","month"] as const).map((m, mi) => (
                        <button key={m} onClick={() => setParticipationMode(m)}
                          className={clsx("px-3 py-1.5 text-xs font-semibold transition-colors", mi > 0 ? "border-l border-gray-200" : "",
                            participationMode === m ? "bg-[#005f8a] text-white" : "bg-white text-gray-500 hover:bg-gray-50")}>
                          {m === "day" ? "Day" : "Month"}
                        </button>
                      ))}
                    </div>

                    {participationMode === "day" ? (
                      <input type="date" value={participationDate} onChange={e => setParticipationDate(e.target.value)}
                        className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm font-medium text-gray-600 outline-none focus:border-primary bg-white"/>
                    ) : (
                      <input type="month" value={participationMonth} onChange={e => setParticipationMonth(e.target.value)}
                        className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm font-medium text-gray-600 outline-none focus:border-primary bg-white"/>
                    )}

                    <button onClick={() => setParticipationShowAll(v => !v)}
                      disabled={participationRegion !== "all"}
                      title={participationRegion !== "all"
                        ? "Only without a region filter: someone who did not play has no quiz, so no region either"
                        : "Include everyone who has ever signed in, even with zero sessions"}
                      className={clsx("px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors",
                        participationRegion !== "all" ? "border-gray-200 bg-white text-gray-300 cursor-not-allowed"
                        : participationShowAll ? "border-primary bg-primary text-white"
                        : "border-gray-200 bg-white text-gray-500 hover:bg-gray-50")}>
                      Show all users
                    </button>

                    <div className="flex rounded-lg overflow-hidden border border-gray-200">
                      {(["count","pts","name"] as const).map((s, si) => (
                        <button key={s} onClick={() => setParticipationSort(s)}
                          className={clsx("px-3 py-1.5 text-xs font-semibold transition-colors", si > 0 ? "border-l border-gray-200" : "",
                            participationSort === s ? "bg-[#005f8a] text-white" : "bg-white text-gray-500 hover:bg-gray-50")}>
                          {s === "count" ? "Sessions" : s === "pts" ? "Points" : "Name"}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
              {!participationPeriod ? (
                <div className="flex flex-col items-center justify-center py-20 gap-3">
                  <svg width="40" height="40" fill="none" stroke="#d1d5db" strokeWidth="1.5" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                  <span className="text-sm font-medium text-gray-500">Pick a {participationMode} to view participation</span>
                  <span className="text-sm text-gray-400">See each player's session count and performance for that {participationMode}</span>
                  {participationMode === "month" && participationMeta.months.length > 0 && (
                    <div className="flex gap-1.5 flex-wrap justify-center mt-1">
                      {participationMeta.months.slice(0, 6).map(m => (
                        <button key={m} onClick={() => setParticipationMonth(m)}
                          className="rounded-lg border border-gray-200 px-2.5 py-1 text-xs font-semibold text-gray-500 hover:bg-gray-50">{m}</button>
                      ))}
                    </div>
                  )}
                </div>
              ) : dayParticipation.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-20 gap-2">
                  <span className="text-sm font-medium text-gray-500">No sessions in this {participationMode}</span>
                  <span className="text-sm text-gray-400">Try another {participationMode} or change the region filter</span>
                </div>
              ) : (
                <div className="p-6">
                  <div className="mb-4 flex items-center gap-3">
                    <span className="text-sm font-semibold text-primary bg-primary/8 rounded-full px-3 py-1">{dayParticipation.length} player{dayParticipation.length !== 1 ? "s" : ""}</span>
                    <span className="text-sm text-gray-400">· {participationMeta.sessions} session{participationMeta.sessions !== 1 ? "s" : ""} held</span>
                    <span className="text-sm text-gray-400">· {dayParticipation.reduce((a, p) => a + p.count, 0)} entries</span>
                    {participationShowAll && (() => {
                      const zero = dayParticipation.filter(p => p.count === 0).length
                      return <span className={clsx("text-sm font-semibold rounded-full px-3 py-1", zero ? "text-red-600 bg-red-50" : "text-green-700 bg-green-50")}>
                        {zero} did not take part
                      </span>
                    })()}
                    {participationRegion !== "all" && <Tag region={participationRegion}/>}
                  </div>
                  <DataTable className="max-h-[520px] overflow-y-auto">
                    <DataTableHeader className="flex gap-3 px-3">
                      <TH cls="w-8 text-center">#</TH><TH cls="flex-1">Player</TH><TH cls="w-24 text-center">Sessions</TH><TH cls="w-20 text-center">Avg pts</TH><TH cls="w-36 text-right">Accuracy</TH>
                    </DataTableHeader>
                    {dayParticipation.map((p, i) => (
                      <DataTableRow key={i} className="flex items-center gap-3 px-3 py-2.5">
                        <div className="w-8 shrink-0 text-center">
                          {i < 3 ? <NotoEmoji emoji={["🥇","🥈","🥉"][i]} size={24} /> : <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#eef3f7] text-xs font-black text-[#5d7182] tabular-nums">{i+1}</span>}
                        </div>
                        <InitialsAvatar name={p.name} />
                        <div className="flex-1 min-w-0">
                          <div className="text-[14px] font-bold text-[#0c2233] truncate">{p.name}</div>
                          {p.quizzes.length > 0 && <div className="text-xs text-[#5d7182] truncate mt-0.5">{p.quizzes.slice(0,2).join(" · ")}{p.quizzes.length > 2 ? ` +${p.quizzes.length-2}` : ""}</div>}
                        </div>
                        <div className="w-24 shrink-0 flex justify-center">
                          <span className={clsx("inline-flex items-center justify-center rounded-full px-3 py-0.5 text-sm font-bold",
                            p.count >= 3 ? "bg-green-100 text-green-700" : p.count >= 2 ? "bg-blue-100 text-blue-700" : "bg-gray-100 text-gray-600")}>
                            {p.count}×
                          </span>
                        </div>
                        <div className="w-20 shrink-0 text-center text-[15px] font-black text-[#0c2233] tabular-nums">{p.avgPts}</div>
                        <div className="w-36 shrink-0 flex justify-end"><ProgressPill value={p.acc} /></div>
                      </DataTableRow>
                    ))}
                  </DataTable>
                </div>
              )}
            </div>

            {/* Non-participants — LDAP-known players with no games in the period */}
            <div className="rounded-2xl bg-white shadow-sm border border-gray-100 overflow-hidden">
              <div className="px-6 pt-4 pb-3 border-b border-gray-100 flex items-center justify-between flex-wrap gap-3">
                <div>
                  <h3 className="text-base font-semibold text-gray-800">Didn&apos;t play — {pLabel}</h3>
                  <p className="text-sm text-gray-400 mt-1">Known players with no classic or solo activity in the selected period</p>
                </div>
                <div className="flex items-center gap-2">
                  {nonParticipants && (
                    <span className="rounded-full bg-red-50 px-3 py-1 text-sm font-semibold text-red-500">{nonParticipants.length} player{nonParticipants.length !== 1 ? "s" : ""}</span>
                  )}
                  <button
                    onClick={() => nonParticipants && downloadCsv("non-participants.csv", nonParticipants.map((r: any) => ({ player: r.display_name || r.real_name, last_classic: r.last_classic || "never", last_solo: r.last_solo || "never" })))}
                    className="btn-chunky bg-[#edf4f8] px-3 py-1.5 text-xs font-bold text-[#005f8a]">
                    Export CSV
                  </button>
                </div>
              </div>
              <div className="p-6">
                {!nonParticipants ? (
                  <p className="text-sm text-gray-400 text-center py-6">Loading…</p>
                ) : nonParticipants.length === 0 ? (
                  <p className="text-sm text-gray-400 text-center py-6">Everyone played in this period 🎉</p>
                ) : (
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-2" style={{ maxHeight: 320, overflowY: "auto" }}>
                    {nonParticipants.map((r: any) => {
                      const last = r.last_classic || r.last_solo
                      const ago = last ? (() => { try { const days = Math.floor((Date.now() - new Date(last).getTime()) / 86400000); return days === 0 ? "today" : `${days}d ago` } catch { return "" } })() : null
                      return (
                        <div key={r.real_name} className="flex items-center justify-between gap-2 rounded-lg bg-gray-50 px-3 py-2">
                          <span className="truncate text-[13px] font-medium text-gray-700">{r.display_name || r.real_name}</span>
                          <span className={clsx("shrink-0 text-[10px] font-semibold", ago ? "text-gray-400" : "text-red-400")}>{ago ? `last ${ago}` : "never played"}</span>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>)}


          {/* ── SOLO GAMES ────────────────────────────────────────────────── */}
          {(activeView === "solo") && (
            <div className="flex flex-col gap-5">
              <div className="flex items-center justify-between">
                <div/>
                <button onClick={() => { setSoloReport(null); fetchSoloReport(periodRange) }}
                  disabled={soloLoading}
                  className="btn-chunky flex items-center gap-1.5 bg-[#edf4f8] px-3 py-1.5 text-xs font-bold text-[#005f8a]">
                  <svg width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path d="M23 4v6h-6"/><path d="M1 20v-6h6"/><path d="M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15"/></svg>
                  Refresh
                </button>
              </div>
              {soloLoading && <div className="text-center py-12 text-sm text-gray-400">Loading solo data…</div>}
              {soloReport && !soloReport.ok && <div className="rounded-2xl bg-red-50 px-6 py-4 text-sm text-red-600">Failed to load: {(soloReport as any).error}</div>}
              {soloReport && soloReport.ok && (() => {
                const qs = soloReport.quizStats
                const psAll = soloReport.playerStats
                const det = soloReport.detail
                const totalAttempts = qs.reduce((s, q) => s + q.total_attempts, 0)
                const uniquePlayers = psAll.length
                const avgAcc = psAll.length > 0 ? Math.round(psAll.reduce((s, p) => s + p.avg_accuracy, 0) / psAll.length) : 0
                const q2 = soloSearch.trim().toLowerCase()
                const dir = soloSort.dir === "asc" ? 1 : -1
                const ps = [...(q2 ? psAll.filter(p => `${p.display_name || ""} ${p.real_name || ""}`.toLowerCase().includes(q2)) : psAll)].sort((a, b) => {
                  switch (soloSort.key) {
                    case "name":     return dir * (a.display_name || a.real_name).localeCompare(b.display_name || b.real_name)
                    case "attempts": return dir * (a.total_attempts - b.total_attempts)
                    case "quizzes":  return dir * (a.quizzes_played - b.quizzes_played)
                    case "correct":  return dir * (a.total_correct - b.total_correct)
                    case "points":   return dir * ((a.best_points || 0) - (b.best_points || 0))
                    default:         return dir * ((a.avg_accuracy - b.avg_accuracy) || (a.total_correct - b.total_correct))
                  }
                })
                return (<>
                  <div className="grid grid-cols-3 gap-4">
                    {[
                      { label: "Total Attempts", val: totalAttempts, icon: "#009edf", stroke: <path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2M9 12h6M9 16h4"/> },
                      { label: "Active Players", val: uniquePlayers, icon: "#22c55e", stroke: <><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75"/></> },
                      { label: "Avg Accuracy", val: avgAcc, suffix: "%", icon: "#f59e0b", stroke: <path d="M22 11.08V12a10 10 0 11-5.93-9.14"/> },
                    ].map(c => (
                      <KpiCard key={c.label} label={c.label} value={c.suffix ? `${c.val}${c.suffix}` : c.val} count={{ value: c.val, suffix: c.suffix }}
                        icon={<span aria-hidden="true" className="grid size-10 place-items-center rounded-xl" style={{ background: c.icon === "#009edf" ? "#e6f5fc" : c.icon === "#22c55e" ? "#e3f7ee" : "#fff6cc" }}><NotoEmoji emoji={c.icon === "#009edf" ? "🎉" : c.icon === "#22c55e" ? "👋" : "🎯"} size={26} /></span>} />
                    ))}
                  </div>

                  {/* Quiz breakdown */}
                  <ChartCard title="By Quiz">
                    {qs.length === 0 ? (
                      <ManagerEmptyState emoji="🎮" title="No solo attempts yet" detail="Share a solo quiz link to get the first result." />
                    ) : (
                      <DataTable className="flex flex-col">
                        <DataTableHeader className="grid gap-3 px-3 py-1.5" style={{ gridTemplateColumns: "1fr 80px 80px 120px 100px" }}>
                          <span>Quiz</span><span className="text-center">Players</span><span className="text-center">Attempts</span><span>Accuracy</span><span>Last played</span>
                        </DataTableHeader>
                        {qs.map(q => {
                          const acc = Math.round(q.avg_accuracy || 0)
                          const color = acc < 50 ? "#e21b3c" : "#007ab8"
                          const ago = q.last_played ? (() => { try { const d = new Date(q.last_played); const diff = Date.now() - d.getTime(); const days = Math.floor(diff/86400000); return days === 0 ? "Today" : days === 1 ? "Yesterday" : `${days}d ago` } catch { return "" } })() : ""
                          return (
                            // A linha leva ao relatorio do quiz ja aberto na
                            // pratica solo. Esta tela responde "quanto se
                            // praticou"; o relatorio responde "o que erraram",
                            // pergunta por pergunta — e nao havia caminho de
                            // uma para a outra.
                            <DataTableRow key={q.quiz_id}
                                 onClick={() => router.push(`/reports/${(q.quiz_id || "").replace(".json", "")}?session=solo:all`)}
                                 title="Open this solo practice report"
                                 className="grid gap-3 items-center px-3 py-2 cursor-pointer" style={{ gridTemplateColumns: "1fr 80px 80px 120px 100px" }}>
                              <span className="text-sm font-medium text-primary truncate" title={q.quiz_title}>{q.quiz_title}</span>
                              <span className="text-sm font-black text-[#0c2233] text-center tabular-nums">{q.unique_players}</span>
                              <span className="text-sm font-black text-[#0c2233] text-center tabular-nums">{q.total_attempts}</span>
                              <div className="flex items-center gap-2">
                                <div className="flex-1"><AccuracyBar value={acc} /></div>
                                <span className="text-xs font-bold w-10 text-right" style={{ color }}>{acc}%</span>
                              </div>
                              <span className="text-xs text-gray-400">{ago}</span>
                            </DataTableRow>
                          )
                        })}
                      </DataTable>
                    )}
                  </ChartCard>

                  {/* Player breakdown */}
                  <div className="rounded-2xl bg-white p-6 shadow-sm border border-gray-100">
                    <div className="mb-4 flex items-center justify-between flex-wrap gap-3">
                      <h3 className="text-base font-extrabold text-[#0c2233]">By Player</h3>
                      <div className="flex items-center gap-2 flex-wrap">
                        <input
                          value={soloSearch}
                          onChange={e => setSoloSearch(e.target.value)}
                          placeholder="Search players..."
                          className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-600 outline-none focus:border-primary bg-white w-44"
                        />
                        <button
                          onClick={() => downloadCsv("solo-players.csv", ps.map(p => ({ player: p.display_name || p.real_name, quizzes: p.quizzes_played, attempts: p.total_attempts, correct: p.total_correct, best_points: p.best_points ?? 0, accuracy_pct: Math.round(p.avg_accuracy || 0) })))}
                          className="btn-chunky bg-[#edf4f8] px-3 py-1.5 text-xs font-bold text-[#005f8a]">
                          Export CSV
                        </button>
                        {/* O export acima agrega por pessoa e responde "quem foi
                            bem". Este desce ate a PERGUNTA e responde "o que o
                            time erra", que e a leitura que muda o treinamento. */}
                        <button
                          onClick={() => {
                            ;(socket as any)?.timeout(20000).emit("manager:getSoloAnswers", {}, (err: any, r: any) => {
                              if (err || !r?.ok || !r.rows?.length) {
                                alert("No per-question data yet.")
                                return
                              }
                              downloadCsv("solo-answers.csv", r.rows)
                            })
                          }}
                          className="btn-chunky bg-[#edf4f8] px-3 py-1.5 text-xs font-bold text-[#005f8a]">
                          Export answers
                        </button>
                      </div>
                    </div>
                    {ps.length === 0 ? (
                      <p className="text-sm text-gray-400 text-center py-8">{q2 ? "No players match your search" : "No solo attempts yet"}</p>
                    ) : (
                      <DataTable className="flex flex-col">
                        <DataTableHeader className="grid gap-3 px-3 py-1.5" style={{ gridTemplateColumns: "1fr 60px 70px 60px 70px 110px 24px" }}>
                          <SortableTH label="Player" k="name" sort={soloSort} onSort={setSoloSort} defaultDir="asc" />
                          <SortableTH label="Quizzes" k="quizzes" sort={soloSort} onSort={setSoloSort} cls="justify-center" />
                          <SortableTH label="Attempts" k="attempts" sort={soloSort} onSort={setSoloSort} cls="justify-center" />
                          <SortableTH label="Correct" k="correct" sort={soloSort} onSort={setSoloSort} cls="justify-center" />
                          <SortableTH label="Best pts" k="points" sort={soloSort} onSort={setSoloSort} cls="justify-center" />
                          <SortableTH label="Accuracy" k="acc" sort={soloSort} onSort={setSoloSort} />
                          <span/>
                        </DataTableHeader>
                        {ps.map(p => {
                          const acc = Math.round(p.avg_accuracy || 0)
                          const color = acc < 50 ? "#e21b3c" : "#007ab8"
                          const isExp = soloExpandedPlayer === p.real_name
                          const pDetail = det.filter(d => d.real_name === p.real_name)
                          return (
                            <div key={p.real_name} className="border-b border-[#eef3f7] last:border-0">
                              <DataTableRow className="grid gap-3 items-center px-3 py-2 cursor-pointer"
                                style={{ gridTemplateColumns: "1fr 60px 70px 60px 70px 110px 24px" }}
                                onClick={() => { setSoloExpandedPlayer(isExp ? null : p.real_name); if (!isExp) fetchPlayerTrend(p.real_name) }}>
                                <span className="flex min-w-0 items-center gap-2.5"><InitialsAvatar name={String(p.display_name || p.real_name)} /><span className="truncate text-sm font-bold text-[#0c2233]">{p.display_name || p.real_name}</span></span>
                                <span className="text-sm font-semibold text-[#0c2233] text-center tabular-nums">{p.quizzes_played}</span>
                                <span className="text-sm font-semibold text-[#0c2233] text-center tabular-nums">{p.total_attempts}</span>
                                <span className="text-sm font-semibold text-[#0c2233] text-center tabular-nums">{p.total_correct}</span>
                                <span className="text-sm font-black text-[#0c2233] text-center tabular-nums">{p.best_points ?? 0}</span>
                                <div className="flex items-center gap-2">
                                  <div className="flex-1"><AccuracyBar value={acc} /></div>
                                  <span className="text-xs font-bold w-10 text-right" style={{ color }}>{acc}%</span>
                                </div>
                                <svg width="14" height="14" fill="none" stroke="#cbd5e1" strokeWidth="2.5" viewBox="0 0 24 24" className={clsx("shrink-0 transition-transform", isExp && "rotate-90")}><path d="M9 18l6-6-6-6"/></svg>
                              </DataTableRow>
                              {isExp && pDetail.length > 0 && (
                                <div className="border-t border-gray-100 bg-gray-50 px-5 py-3 flex flex-col gap-1.5">
                                  <TrendSparkline rows={playerTrends[p.real_name]?.solo} label="attempts" />
                                  <div className="grid gap-3 pb-1.5 pt-1 text-[9px] font-bold uppercase tracking-widest text-gray-400" style={{ gridTemplateColumns: "1fr 60px 60px 90px" }}>
                                    <span>Quiz</span><span className="text-center">Tries</span><span className="text-center">Best score</span><span>Best accuracy</span>
                                  </div>
                                  {pDetail.map(d => {
                                    const da = Math.round(d.best_accuracy || 0)
                                    const dc = da >= 65 ? "#22c55e" : da >= 50 ? "#009edf" : da >= 35 ? "#f59e0b" : "#ef4444"
                                    return (
                                      <div key={d.quiz_id} className="grid gap-3 items-center rounded-lg px-3 py-2 bg-white border border-gray-100" style={{ gridTemplateColumns: "1fr 60px 60px 90px" }}>
                                        <span className="text-xs font-medium text-gray-600 truncate" title={d.quiz_title}>{d.quiz_title}</span>
                                        <span className="text-xs text-gray-500 text-center tabular-nums">{d.attempts}</span>
                                        <span className="text-xs font-bold text-gray-700 text-center tabular-nums">{d.best_points}</span>
                                        <span className="text-xs font-bold" style={{ color: dc }}>{da}%</span>
                                      </div>
                                    )
                                  })}
                                </div>
                              )}
                            </div>
                          )
                        })}
                      </DataTable>
                    )}
                  </div>
                </>)
              })()}
            </div>
          )}


          {/* ── TEAM GAMES ────────────────────────────────────────────────── */}
          {(activeView === "team_games") && (
            <div className="flex flex-col gap-5">
              <div className="flex items-center justify-between">
                <div/>
                <button onClick={() => { setSoloReport(null); fetchSoloReport(periodRange) }}
                  disabled={soloLoading}
                  className="btn-chunky flex items-center gap-1.5 bg-[#edf4f8] px-3 py-1.5 text-xs font-bold text-[#005f8a]">
                  <svg width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path d="M23 4v6h-6"/><path d="M1 20v-6h6"/><path d="M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15"/></svg>
                  Refresh
                </button>
              </div>
              {soloLoading && <div className="text-center py-12 text-sm text-gray-400">Loading classic data…</div>}
              {soloReport && !soloReport.ok && <div className="rounded-2xl bg-red-50 px-6 py-4 text-sm text-red-600">Failed to load: {(soloReport as any).error}</div>}
              {soloReport && soloReport.ok && (() => {
                const qs = soloReport.teamQuizStats ?? []
                const psAll = soloReport.teamStats ?? []
                const det = soloReport.teamDetail ?? []
                const totalSessions = qs.reduce((s, q) => s + q.total_sessions, 0)
                const uniquePlayers = psAll.length
                const avgAcc = psAll.length > 0 ? Math.round(psAll.reduce((s, p) => s + p.avg_accuracy, 0) / psAll.length) : 0
                const q2 = teamSearch.trim().toLowerCase()
                const dir = teamSort.dir === "asc" ? 1 : -1
                const ps = [...(q2 ? psAll.filter(p => `${p.display_name || ""} ${p.real_name || ""}`.toLowerCase().includes(q2)) : psAll)].sort((a, b) => {
                  switch (teamSort.key) {
                    case "name":    return dir * (a.display_name || a.real_name).localeCompare(b.display_name || b.real_name)
                    case "games":   return dir * (a.games_played - b.games_played)
                    case "rank":    return dir * (a.avg_rank - b.avg_rank)
                    case "correct": return dir * (a.total_correct - b.total_correct)
                    case "points":  return dir * ((a.best_points || 0) - (b.best_points || 0))
                    default:        return dir * ((a.avg_accuracy - b.avg_accuracy) || (a.total_correct - b.total_correct))
                  }
                })
                return (<>
                  <div className="grid grid-cols-3 gap-4">
                    {[
                      { label: "Total Sessions", val: totalSessions, icon: "#009edf", stroke: <path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2M9 7a4 4 0 100-8 4 4 0 000 8zM23 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75"/> },
                      { label: "Active Players", val: uniquePlayers, icon: "#22c55e", stroke: <><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75"/></> },
                      { label: "Avg Accuracy", val: avgAcc, suffix: "%", icon: "#f59e0b", stroke: <path d="M22 11.08V12a10 10 0 11-5.93-9.14"/> },
                    ].map(c => (
                      <KpiCard key={c.label} label={c.label} value={c.suffix ? `${c.val}${c.suffix}` : c.val} count={{ value: c.val, suffix: c.suffix }}
                        icon={<span aria-hidden="true" className="grid size-10 place-items-center rounded-xl" style={{ background: c.icon === "#009edf" ? "#e6f5fc" : c.icon === "#22c55e" ? "#e3f7ee" : "#fff6cc" }}><NotoEmoji emoji={c.icon === "#009edf" ? "🎉" : c.icon === "#22c55e" ? "👋" : "🎯"} size={26} /></span>} />
                    ))}
                  </div>

                  {/* Quiz breakdown */}
                  <ChartCard title="By Quiz">
                    {qs.length === 0 ? (
                      <ManagerEmptyState emoji="🏁" title="No classic sessions yet" detail="Start a live game or try a wider date range." />
                    ) : (
                      <DataTable className="flex flex-col">
                        <DataTableHeader className="grid gap-3 px-3 py-1.5" style={{ gridTemplateColumns: "1fr 80px 80px 120px 100px" }}>
                          <span>Quiz</span><span className="text-center">Players</span><span className="text-center">Sessions</span><span>Accuracy</span><span>Last played</span>
                        </DataTableHeader>
                        {qs.map(q => {
                          const acc = Math.round(q.avg_accuracy || 0)
                          const color = acc < 50 ? "#e21b3c" : "#007ab8"
                          const ago = q.last_played ? (() => { try { const d = new Date(q.last_played); const diff = Date.now() - d.getTime(); const days = Math.floor(diff/86400000); return days === 0 ? "Today" : days === 1 ? "Yesterday" : `${days}d ago` } catch { return "" } })() : ""
                          return (
                            <DataTableRow key={q.quiz_id} className="grid gap-3 items-center px-3 py-2" style={{ gridTemplateColumns: "1fr 80px 80px 120px 100px" }}>
                              <span className="text-sm font-medium text-gray-700 truncate" title={q.quiz_title}>{q.quiz_title}</span>
                              <span className="text-sm font-black text-[#0c2233] text-center tabular-nums">{q.unique_players}</span>
                              <span className="text-sm font-black text-[#0c2233] text-center tabular-nums">{q.total_sessions}</span>
                              <div className="flex items-center gap-2">
                                <div className="flex-1"><AccuracyBar value={acc} /></div>
                                <span className="text-xs font-bold w-10 text-right" style={{ color }}>{acc}%</span>
                              </div>
                              <span className="text-xs text-gray-400">{ago}</span>
                            </DataTableRow>
                          )
                        })}
                      </DataTable>
                    )}
                  </ChartCard>

                  {/* Player breakdown */}
                  <div className="rounded-2xl bg-white p-6 shadow-sm border border-gray-100">
                    <div className="mb-4 flex items-center justify-between flex-wrap gap-3">
                      <h3 className="text-base font-extrabold text-[#0c2233]">By Player</h3>
                      <div className="flex items-center gap-2 flex-wrap">
                        <input
                          value={teamSearch}
                          onChange={e => setTeamSearch(e.target.value)}
                          placeholder="Search players..."
                          className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-600 outline-none focus:border-primary bg-white w-44"
                        />
                        <button
                          onClick={() => downloadCsv("classic-players.csv", ps.map(p => ({ player: p.display_name || p.real_name, games: p.games_played, avg_rank: Math.round(p.avg_rank || 0), correct: p.total_correct, best_points: p.best_points ?? 0, accuracy_pct: Math.round(p.avg_accuracy || 0) })))}
                          className="btn-chunky bg-[#edf4f8] px-3 py-1.5 text-xs font-bold text-[#005f8a]">
                          Export CSV
                        </button>
                      </div>
                    </div>
                    {ps.length === 0 ? (
                      <p className="text-sm text-gray-400 text-center py-8">{q2 ? "No players match your search" : "No classic sessions yet"}</p>
                    ) : (
                      <DataTable className="flex flex-col">
                        <DataTableHeader className="grid gap-3 px-3 py-1.5" style={{ gridTemplateColumns: "1fr 60px 70px 60px 70px 110px 24px" }}>
                          <SortableTH label="Player" k="name" sort={teamSort} onSort={setTeamSort} defaultDir="asc" />
                          <SortableTH label="Games" k="games" sort={teamSort} onSort={setTeamSort} cls="justify-center" />
                          <SortableTH label="Avg rank" k="rank" sort={teamSort} onSort={setTeamSort} cls="justify-center" defaultDir="asc" />
                          <SortableTH label="Correct" k="correct" sort={teamSort} onSort={setTeamSort} cls="justify-center" />
                          <SortableTH label="Best pts" k="points" sort={teamSort} onSort={setTeamSort} cls="justify-center" />
                          <SortableTH label="Accuracy" k="acc" sort={teamSort} onSort={setTeamSort} />
                          <span/>
                        </DataTableHeader>
                        {ps.map(p => {
                          const acc = Math.round(p.avg_accuracy || 0)
                          const color = acc < 50 ? "#e21b3c" : "#007ab8"
                          const isExp = teamExpandedPlayer === p.real_name
                          const pDetail = det.filter(d => d.real_name === p.real_name)
                          return (
                            <div key={p.real_name} className="border-b border-[#eef3f7] last:border-0">
                              <DataTableRow className="grid gap-3 items-center px-3 py-2 cursor-pointer"
                                style={{ gridTemplateColumns: "1fr 60px 70px 60px 70px 110px 24px" }}
                                onClick={() => { setTeamExpandedPlayer(isExp ? null : p.real_name); if (!isExp) fetchPlayerTrend(p.real_name) }}>
                                <span className="flex min-w-0 items-center gap-2.5"><InitialsAvatar name={String(p.display_name || p.real_name)} /><span className="truncate text-sm font-bold text-[#0c2233]">{p.display_name || p.real_name}</span></span>
                                <span className="text-sm font-semibold text-[#0c2233] text-center tabular-nums">{p.games_played}</span>
                                <span className="text-sm font-semibold text-[#0c2233] text-center tabular-nums">#{Math.round(p.avg_rank)}</span>
                                <span className="text-sm font-semibold text-[#0c2233] text-center tabular-nums">{p.total_correct}</span>
                                <span className="text-sm font-black text-[#0c2233] text-center tabular-nums">{p.best_points ?? 0}</span>
                                <div className="flex items-center gap-2">
                                  <div className="flex-1"><AccuracyBar value={acc} /></div>
                                  <span className="text-xs font-bold w-10 text-right" style={{ color }}>{acc}%</span>
                                </div>
                                <svg width="14" height="14" fill="none" stroke="#cbd5e1" strokeWidth="2.5" viewBox="0 0 24 24" className={clsx("shrink-0 transition-transform", isExp && "rotate-90")}><path d="M9 18l6-6-6-6"/></svg>
                              </DataTableRow>
                              {isExp && pDetail.length > 0 && (
                                <div className="border-t border-gray-100 bg-gray-50 px-5 py-3 flex flex-col gap-1.5">
                                  <TrendSparkline rows={playerTrends[p.real_name]?.classic} label="sessions" />
                                  <div className="grid gap-3 pb-1.5 pt-1 text-[9px] font-bold uppercase tracking-widest text-gray-400" style={{ gridTemplateColumns: "1fr 60px 60px 60px 90px" }}>
                                    <span>Quiz</span><span className="text-center">Sessions</span><span className="text-center">Best rank</span><span className="text-center">Correct</span><span>Accuracy</span>
                                  </div>
                                  {pDetail.map(d => {
                                    const da = Math.round(d.avg_accuracy || 0)
                                    const dc = da >= 65 ? "#22c55e" : da >= 50 ? "#009edf" : da >= 35 ? "#f59e0b" : "#ef4444"
                                    return (
                                      <div key={d.quiz_id} className="grid gap-3 items-center rounded-lg px-3 py-2 bg-white border border-gray-100" style={{ gridTemplateColumns: "1fr 60px 60px 60px 90px" }}>
                                        <span className="text-xs font-medium text-gray-600 truncate" title={d.quiz_title}>{d.quiz_title}</span>
                                        <span className="text-xs text-gray-500 text-center tabular-nums">{d.sessions}</span>
                                        <span className="text-xs font-bold text-gray-700 text-center">#{d.best_rank}</span>
                                        <span className="text-xs text-gray-700 text-center tabular-nums">{d.total_correct}</span>
                                        <span className="text-xs font-bold" style={{ color: dc }}>{da}%</span>
                                      </div>
                                    )
                                  })}
                                </div>
                              )}
                            </div>
                          )
                        })}
                      </DataTable>
                    )}
                  </div>
                </>)
              })()}
            </div>
          )}

          {/* ── COMBINED (All Players) ─────────────────────────────────────── */}
          {(activeView === "combined") && (
            <div className="flex flex-col gap-5">
              {soloLoading && <div className="text-center py-12 text-sm text-gray-400">Loading…</div>}
              {!soloLoading && (() => {
                const cq = combinedSearch.trim().toLowerCase()
                const rows = combinedRows
                .filter(r => !cq || r.name.toLowerCase().includes(cq) || r.real_name.toLowerCase().includes(cq))
                  .filter(r => !combinedMinGames || (r.team_games + r.solo_games) >= 3)

                const cDir = combinedSort.dir === "asc" ? 1 : -1
                const sorted = [...rows].sort((a, b) => {
                  switch (combinedSort.key) {
                    case "name":       return cDir * a.name.localeCompare(b.name)
                    case "solo_acc":   return cDir * (a.solo_acc - b.solo_acc)
                    case "solo_games": return cDir * (a.solo_games - b.solo_games)
                    case "team_games": return cDir * (a.team_games - b.team_games)
                    default:           return cDir * (a.team_acc - b.team_acc)
                  }
                })

                return (
                  <div className="rounded-2xl bg-white p-6 shadow-sm border border-gray-100">
                    <div className="mb-4 flex items-center justify-between flex-wrap gap-3">
                      <h3 className="text-base font-semibold text-gray-800">All Players — Classic &amp; Solo</h3>
                      <div className="flex items-center gap-2 flex-wrap">
                        <input
                          value={combinedSearch}
                          onChange={e => setCombinedSearch(e.target.value)}
                          placeholder="Search players..."
                          className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-600 outline-none focus:border-primary bg-white w-44"
                        />
                        <label className={clsx("flex cursor-pointer select-none items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors",
                          combinedMinGames ? "border-primary/40 bg-primary/5 text-primary" : "border-gray-200 bg-white text-gray-500 hover:text-gray-700")}
                          title="Hide players with fewer than 3 games — single-game 100% scores distort accuracy rankings">
                          <input type="checkbox" checked={combinedMinGames} onChange={e => setCombinedMinGames(e.target.checked)} role="switch" className="toggle-chunky" />
                          ≥ 3 games
                        </label>
                        <button
                          onClick={() => downloadCsv("all-players.csv", sorted.map(r => ({ player: r.name, classic_games: r.team_games, classic_accuracy_pct: Math.round(r.team_acc), solo_attempts: r.solo_games, solo_accuracy_pct: Math.round(r.solo_acc) })))}
                          className="btn-chunky bg-[#edf4f8] px-3 py-1.5 text-xs font-bold text-[#005f8a]">
                          Export CSV
                        </button>
                      </div>
                    </div>

                    {sorted.length === 0 ? (
                      <p className="text-sm text-gray-400 text-center py-8">No data yet</p>
                    ) : (
                      <DataTable className="flex flex-col">
                        <DataTableHeader className="grid gap-2 px-3 py-1.5"
                          style={{ gridTemplateColumns: "1fr repeat(2, 130px) repeat(2, 80px)" }}>
                          <SortableTH label="Player" k="name" sort={combinedSort} onSort={setCombinedSort} defaultDir="asc" />
                          <SortableTH label="Classic accuracy" k="team_acc" sort={combinedSort} onSort={setCombinedSort} />
                          <SortableTH label="Solo accuracy" k="solo_acc" sort={combinedSort} onSort={setCombinedSort} />
                          <SortableTH label="Classic games" k="team_games" sort={combinedSort} onSort={setCombinedSort} cls="justify-center" />
                          <SortableTH label="Solo" k="solo_games" sort={combinedSort} onSort={setCombinedSort} cls="justify-center" />
                        </DataTableHeader>
                        {sorted.map(r => {
                          const ta = Math.round(r.team_acc), sa = Math.round(r.solo_acc)
                          const tc = ta < 50 ? "#e21b3c" : "#007ab8"
                          const sc = sa < 50 ? "#e21b3c" : "#007ab8"
                          return (
                            <DataTableRow key={r.real_name} className="grid gap-2 items-center px-3 py-2"
                              style={{ gridTemplateColumns: "1fr repeat(2, 130px) repeat(2, 80px)" }}>
                              <span className="flex min-w-0 items-center gap-2.5"><InitialsAvatar name={String(r.name)} /><span className="truncate text-sm font-bold text-[#0c2233]">{r.name}</span></span>
                              <div className="flex items-center gap-2">
                                {r.team_games > 0 ? (<>
                                  <div className="flex-1"><AccuracyBar value={ta} /></div>
                                  <span className="text-xs font-bold w-9 text-right" style={{ color: tc }}>{ta}%</span>
                                </>) : <span className="text-xs text-gray-300">—</span>}
                              </div>
                              <div className="flex items-center gap-2">
                                {r.solo_games > 0 ? (<>
                                  <div className="flex-1"><AccuracyBar value={sa} /></div>
                                  <span className="text-xs font-bold w-9 text-right" style={{ color: sc }}>{sa}%</span>
                                </>) : <span className="text-xs text-gray-300">—</span>}
                              </div>
                              <span className={clsx("text-sm tabular-nums text-center font-semibold", r.team_games > 0 ? "text-gray-700" : "text-gray-300")}>{r.team_games > 0 ? r.team_games : "—"}</span>
                              <span className={clsx("text-sm tabular-nums text-center font-semibold", r.solo_games > 0 ? "text-gray-700" : "text-gray-300")}>{r.solo_games > 0 ? r.solo_games : "—"}</span>
                            </DataTableRow>
                          )
                        })}
                      </DataTable>
                    )}
                  </div>
                )
              })()}
            </div>
          )}

          {/* ── RECENT ACTIVITY ───────────────────────────────────────────── */}
          {activeView === "activity" && (
            <div className="rounded-2xl bg-white p-6 shadow-sm border border-gray-100">
              <h3 className="mb-5 text-base font-semibold text-gray-800">Recent activity</h3>
              <div className="flex flex-col gap-2.5">
                {recent.map((s, i) => {
                  const cancelled = localCancelled[s.id] || []
                  const isExpanded = expandedSession === s.sessionId
                  return (
                    <div key={i} className="rounded-xl overflow-hidden border border-transparent hover:border-gray-200 transition-all bg-gray-50">
                      <div className="flex items-center gap-3 px-4 py-4">
                        <div className="flex flex-1 min-w-0 items-center gap-3 cursor-pointer" onClick={() => router.push(`/reports/${(s.id || "").replace(".json", "")}`)}>
                          <AccRing v={s.acc} size={48}/>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-semibold text-gray-700">{s.subject}</span>
                              <GroupTag group={s.group}/>
                              {cancelled.length > 0 && <span className="shrink-0 rounded bg-red-100 px-1.5 py-0.5 text-xs font-bold text-red-600">{cancelled.length} cancelled</span>}
                            </div>
                            <div className="text-sm text-gray-400 mt-1">{s.lastPlayedAt?.split(",")[0]?.trim() || "--"} · {s.createdBy} · {s.playerCount} players</div>
                          </div>
                          <Tag region={s.region}/>
                          <svg width="14" height="14" fill="none" stroke="#cbd5e1" strokeWidth="2.5" viewBox="0 0 24 24" className="shrink-0"><path d="M9 18l6-6-6-6"/></svg>
                        </div>
                        <button onClick={() => setExpandedSession(isExpanded ? null : s.sessionId)}
                          className={clsx("btn-chunky shrink-0 px-3 py-1.5 text-xs font-semibold",
                            cancelled.length > 0 ? "bg-red-100 text-red-700 hover:bg-red-200" : isExpanded ? "bg-primary/10 text-primary" : "bg-gray-200 text-gray-500 hover:bg-gray-300")}>
                          {isExpanded ? "▲ Close" : `Questions${cancelled.length > 0 ? ` (${cancelled.length}✕)` : ""}`}
                        </button>
                      </div>
                      {isExpanded && (
                        <div className="border-t border-gray-100 bg-white px-5 py-4">
                          <p className="mb-3 text-sm text-gray-400">Flag questions as cancelled — data is kept but marked as invalid for scoring.</p>
                          {(s.questions || []).map((q: any, qi: number) => {
                            const isCancelled = cancelled.includes(qi)
                            return (
                              <div key={qi} className={clsx("flex items-center justify-between rounded-lg px-3 py-2.5 mb-1.5 last:mb-0", isCancelled ? "bg-red-50" : "hover:bg-gray-50")}>
                                <span className={clsx("flex-1 text-sm", isCancelled ? "line-through text-gray-400" : "text-gray-700")}>
                                  <span className="mr-2 font-bold text-gray-400">{qi+1}.</span>
                                  {q.question}
                                  {isCancelled && <span className="ml-2 rounded bg-red-200 px-1.5 py-0.5 text-xs font-bold text-red-700">CANCELLED</span>}
                                </span>
                                <button onClick={() => toggleCancelQuestion(s.id, qi)}
                                  className={clsx("btn-chunky ml-4 shrink-0 px-3 py-1.5 text-xs font-semibold",
                                    isCancelled ? "bg-red-100 text-red-600 hover:bg-red-200" : "bg-gray-100 text-gray-500 hover:bg-red-50 hover:text-red-600")}>
                                  {isCancelled ? "Restore" : "Cancel Q"}
                                </button>
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  )
                })}
                {recent.length === 0 && <ManagerEmptyState emoji="🎮" title="No sessions played yet" detail="Start a game to see it here." />}
              </div>
            </div>
          )}

          {/* ── QUESTION BANK ─────────────────────────────────────────────── */}
          {activeView === "question_bank" && (
            <div className="flex flex-col gap-5">
              <div className="flex items-center justify-between flex-wrap gap-3">
                <div>
                  <h3 className="text-base font-semibold text-gray-800">Question Bank</h3>
                  <p className="text-sm text-gray-400 mt-1">Every question from every quiz — search, select, and build a new quiz. The period only changes the play stats.</p>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <div className="flex rounded-lg overflow-hidden border border-gray-200">
                    {([[7, "7 days"], [30, "30 days"], [90, "90 days"], [0, "All time"]] as const).map(([d, label], i) => (
                      <button key={d} onClick={() => setDiffDays(d)}
                        className={clsx("px-3 py-1 text-xs font-semibold transition-colors", i > 0 ? "border-l border-gray-200" : "",
                          diffDays === d ? "bg-[#005f8a] text-white" : "bg-white text-gray-500 hover:bg-gray-50")}>{label}</button>
                    ))}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs text-gray-400">Min error:</span>
                    {[0, 30, 50, 70].map(n => (
                      <button key={n} onClick={() => setBankMinError(n)}
                        className={clsx("btn-chunky rounded-full px-2.5 py-1.5 text-xs font-bold",
                          bankMinError === n ? "bg-[#005f8a] text-white" : "bg-gray-100 text-gray-400 hover:bg-gray-200")}>{n}%+</button>
                    ))}
                  </div>
                  <SegmentedControl label="Question status" value={bankShow}
                    onChange={value => { setBankShow(value); setBankLimit(300) }}
                    options={[{ id: "all", label: "All" }, { id: "unplayed", label: "Not played" }, { id: "played", label: "Played" }, { id: "selected", label: "Selected" }]} />
                  <input value={bankSearch} onChange={e => { setBankSearch(e.target.value); setBankLimit(300) }} aria-label="Search question bank" placeholder="Find a question or quiz…"
                    className="input-chunky w-56 px-3 py-1 text-xs" />
                  <button onClick={() => { setBankQuestions(null); fetchBankQuestions() }} disabled={bankLoading}
                    className="btn-chunky flex items-center gap-1.5 bg-[#edf4f8] px-3 py-1.5 text-xs font-bold text-[#005f8a]">
                    <svg width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path d="M23 4v6h-6"/><path d="M1 20v-6h6"/><path d="M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15"/></svg>
                    Refresh
                  </button>
                </div>
              </div>


              {bankLoading && <div className="text-center py-12 text-sm text-gray-400">Loading questions…</div>}
              {!bankLoading && bankLoadError && <div className="rounded-xl bg-red-50 border border-red-100 px-4 py-3 text-sm text-red-600">{bankLoadError}</div>}
              {bankQuestions && (() => {
                const sq = bankSearch.trim().toLowerCase()
                const rf = (rFilter || "all").toLowerCase()
                const inRegion = (q: BankQuestion) => rf === "all" || !q.regions?.length ||
                  q.regions.some(r => r.toLowerCase().includes("global") || r.toLowerCase().includes(rf))
                const sourceCount = new Map<string, number>()
                bankQuestions.filter(inRegion).forEach(q => q.quizzes.forEach(n => sourceCount.set(n, (sourceCount.get(n) || 0) + 1)))
                const sources = [...sourceCount].map(([name, count]) => ({ name, count })).sort((a, b) => a.name.localeCompare(b.name))
                const matching = bankQuestions.filter(q =>
                  (bankShow !== "played" || q.errorRate != null) &&
                  (bankShow !== "unplayed" || q.errorRate == null) &&
                  (bankMinError === 0 || (q.errorRate != null && q.errorRate >= bankMinError)) &&
                  inRegion(q) &&
                  (!sq || q.questionTitle.toLowerCase().includes(sq) || q.quizzes.some(n => n.toLowerCase().includes(sq)) || (q.answers || []).some(a => a.toLowerCase().includes(sq))))
                const fromSources = matching.filter(q => bankSources.length === 0 || q.quizzes.some(n => bankSources.includes(n)))
                const filtered_dq = bankShow === "selected" ? matching.filter(q => bankSelected.has(bkey(q))) : fromSources
                const selectedIn = (keys: Set<string>) => bankQuestions.filter(q => keys.has(bkey(q)))
                const pick = (count: number, keep: Set<string>) => {
                  const drawn = drawQuestions(drawPool(fromSources, selectedIn(keep), versionsOf), count)
                  setBankSelected(new Set([...keep, ...drawn.map(bkey)]))
                  setBankDraw({ keys: drawn.map(bkey), requested: count, picked: drawn.length, withVersions: drawn.filter(q => (versionsOf.get(q)?.length || 1) > 1).length })
                }
                const shown = filtered_dq.slice(0, bankLimit)
                const hiddenSelected = [...bankSelected].filter(t => !shown.some(q => bkey(q) === t)).length
                const allSelected = shown.length > 0 && shown.every(q => bankSelected.has(bkey(q)))
                return (
                  <>
                  <RandomPickBar mode={bankMode} onModeChange={mode => { setBankMode(mode); setBankDraw(null); setBankError(null) }} count={bankCount} onCountChange={setBankCount} sources={sources} chosen={bankSources} onChosenChange={names => { setBankSources(names); setBankLimit(300) }}
                    available={drawPool(fromSources, selectedIn(bankSelected), versionsOf).length}
                    result={bankDraw && { requested: bankDraw.requested, picked: bankDraw.picked, withVersions: bankDraw.withVersions }}
                    onPick={count => pick(count, bankSelected)}
                    onPickAgain={() => { if (bankDraw) pick(bankDraw.requested, new Set([...bankSelected].filter(k => !bankDraw.keys.includes(k)))) }}
                    onReview={() => setBankShow("selected")} />
                  <div className="rounded-2xl bg-white shadow-sm border border-gray-100 overflow-hidden">
                    {/* Save bar */}
                    {bankSelected.size > 0 && (
                      <div className="px-5 py-3 border-b border-gray-100 bg-primary/5 flex items-center gap-3 flex-wrap">
                        <span className="text-sm font-semibold text-primary">{bankSelected.size} question{bankSelected.size !== 1 ? "s" : ""} selected{bankMode === "each" ? `, ${Math.floor(Number(bankCount)) || 0} for each person` : ""}</span>
                        {hiddenSelected > 0 && <button onClick={() => setBankShow("selected")} className="text-xs font-semibold text-amber-600 underline">{hiddenSelected} not on screen — review</button>}
                        <select value={bankRegion || (rFilter !== "all" ? ({ BR: "Brazil (BR)", MY: "Malaysia (MY)", CN: "China (CN)" } as any)[rFilter] || "" : "")}
                          onChange={e => setBankRegion(e.target.value)}
                          aria-label="Quiz region" className="input-chunky px-2 py-1.5 text-sm">
                          <option value="">Region: same as the questions</option>
                          {["Brazil (BR)", "Malaysia (MY)", "China (CN)", "Global (All teams)"].map(r => <option key={r} value={r}>{r}</option>)}
                        </select>
                        <input value={bankTitle} onChange={e => setBankTitle(e.target.value)}
                          aria-label="Quiz name"
                          className="input-chunky flex-1 min-w-40 px-3 py-1.5 text-sm"
                          placeholder="Give your quiz a name" />
                        <input value={bankAuthor} onChange={e => setBankAuthor(e.target.value)}
                          aria-label="Quiz author"
                          className="input-chunky w-48 px-3 py-1.5 text-sm"
                          placeholder="Who made this quiz?" />
                        <button onClick={saveBankQuiz} disabled={bankSaving}
                          className="btn-chunky bg-[#005f8a] px-4 py-1.5 text-sm font-semibold text-white">
                          {bankSaving ? "Saving…" : "Create Quiz"}
                        </button>
                        <button onClick={() => { setBankSelected(new Set()); setBankDraw(null) }} className="btn-chunky bg-white px-3 py-1.5 text-sm font-bold text-[#496375]">Clear</button>
                        {bankError && <span role="alert" className="w-full text-xs font-bold text-red-700">{bankError} 🤔</span>}
                      </div>
                    )}
                    {bankSaved && (
                      <div className="px-5 py-2.5 bg-green-50 border-b border-green-100 text-sm text-green-700 font-medium flex items-center gap-2">
                        <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>
                        Quiz saved: <span className="font-bold">{bankSaved.subject}</span>
                        <span className="text-green-600/80">— you can find it in My Quizzes</span>
                        <button onClick={() => { setActiveView("quizzes"); setBankSaved(null) }}
                          className="btn-chunky bg-[#286015] px-3 py-1.5 text-xs font-semibold text-white">Open My Quizzes</button>
                        <button onClick={() => setBankSaved(null)} className="btn-chunky ml-auto bg-white px-2 py-1 text-green-700" aria-label="Dismiss quiz saved">✕</button>
                      </div>
                    )}
                    {/* Header */}
                    <div className="px-4 py-2.5 border-b border-gray-100 bg-gray-50/60 flex items-center gap-3">
                      <input type="checkbox" checked={allSelected} onChange={() => {
                        if (allSelected) setBankSelected(prev => { const n = new Set(prev); shown.forEach(q => n.delete(bkey(q))); return n })
                        else setBankSelected(prev => { const n = new Set(prev); shown.forEach(q => n.add(bkey(q))); return n })
                      }} className="w-4 h-4 rounded border-gray-300 accent-primary cursor-pointer" />
                      <span className="flex-1 text-[10px] font-bold uppercase tracking-widest text-gray-400">Question</span>
                      <span className="w-20 text-[10px] font-bold uppercase tracking-widest text-gray-400 text-center">Last seen</span>
                      <span className="w-20 text-[10px] font-bold uppercase tracking-widest text-gray-400 text-center">Answered</span>
                      <span className="w-16 text-[10px] font-bold uppercase tracking-widest text-gray-400 text-center">Errors</span>
                      <span className="w-24 text-[10px] font-bold uppercase tracking-widest text-gray-400 text-right">Error rate</span>
                    </div>

                    {filtered_dq.length === 0 ? (
                      <div className="py-16 text-center text-sm text-gray-400">{sq ? "No question matches this search" : `No questions with ${bankMinError}%+ error rate yet`}</div>
                    ) : (
                      <div style={{ maxHeight: "600px", overflowY: "auto" }}>
                        {filtered_dq.length > shown.length && <div className="px-4 py-2 text-xs text-gray-400 bg-gray-50/60">Showing {shown.length} of {filtered_dq.length} questions — search or use the filters to narrow it down, or scroll to the end for more.</div>}
                        {shown.map((q, i) => {
                          const sel = bankSelected.has(bkey(q))
                          const er = q.errorRate ?? 0
                          const color = er >= 70 ? "#ef4444" : er >= 50 ? "#f59e0b" : er >= 30 ? "#009edf" : "#22c55e"
                          return (
                            <div key={bkey(q) + i} onClick={() => setBankSelected(prev => { const n = new Set(prev); sel ? n.delete(bkey(q)) : n.add(bkey(q)); return n })}
                              className={clsx("flex items-center gap-3 px-4 py-3 border-b border-gray-50 last:border-0 cursor-pointer transition-colors", sel ? "bg-primary/5" : "hover:bg-gray-50")}>
                              <input type="checkbox" checked={sel} readOnly className="w-4 h-4 rounded border-gray-300 accent-primary pointer-events-none shrink-0" />
                              <span className="flex-1 min-w-0 text-sm text-gray-700 leading-snug">
                                <span className="flex items-start gap-2">
                                  <span className="min-w-0">{q.questionTitle}</span>
                                  {(q.hasImage || q.hasVideo || q.hasAudio) && <span className="shrink-0 rounded-full bg-[#e6f5fc] px-2 py-0.5 text-[10px] font-bold text-[#005f8a]">{q.hasVideo ? "🎬 video" : q.hasAudio ? "🔊 audio" : "🖼 image"}</span>}
                                  {(q.versions || 1) > 1 && <span title="The same text is used with a different image or answers in other quizzes. Each version is listed on its own." className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">{q.versions} versions</span>}
                                  {q.cancelled && <span title="A manager cancelled this question in the reports. The random pick leaves it out." className="shrink-0 rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700">Cancelled</span>}
                                </span>
                                {q.answers && q.answers.length > 0 && (
                                  <span className="mt-1 flex flex-wrap gap-1">
                                    {q.answers.map((a, k) => (
                                      <span key={k} className={clsx("max-w-[18rem] truncate rounded-md px-1.5 py-0.5 text-[11px]", (q.correct || []).includes(k) ? "bg-green-100 font-bold text-green-800" : "bg-gray-100 text-gray-500")}>{(q.correct || []).includes(k) ? "✓ " : ""}{a}</span>
                                    ))}
                                  </span>
                                )}
                                {q.quizzes.length > 0 && <span className="block text-[11px] text-gray-400 truncate">{q.quizzes.join(" · ")}</span>}</span>
                              {q.key && <button type="button" onClick={e => { e.stopPropagation(); openBankPreview(q) }} className="btn-chunky shrink-0 bg-[#edf4f8] px-2.5 py-1 text-xs font-bold text-[#005f8a]">Preview</button>}
                              <span className="w-20 shrink-0 text-center text-xs tabular-nums text-gray-400">{q.lastAnswered ? (() => { try { return new Date(q.lastAnswered).toLocaleDateString("en-US", { month: "short", day: "numeric" }) } catch { return "—" } })() : "—"}</span>
                              <span className="w-20 shrink-0 text-center text-sm tabular-nums text-gray-500">{q.timesAnswered}×</span>
                              <span className="w-16 shrink-0 text-center text-sm tabular-nums text-gray-500">{q.timesWrong}×</span>
                              {q.errorRate == null ? (
                                <span className="w-24 shrink-0 text-right text-xs text-gray-300">Not played</span>
                              ) : (
                              <div className="w-24 shrink-0 flex items-center justify-end">
                                <span className="rounded-full px-2.5 py-1 text-xs font-black tabular-nums" style={{ color, background: `${color}1f` }}>{q.errorRate}% wrong</span>
                              </div>
                              )}
                            </div>
                          )
                        })}
                        {filtered_dq.length > shown.length && (
                          <button onClick={() => setBankLimit(l => l + 300)} className="btn-chunky w-full bg-[#edf4f8] py-3 text-sm font-bold text-[#005f8a]">
                            Show {Math.min(300, filtered_dq.length - shown.length)} more
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                  </>
                )
              })()}
              {bankPreview && (
                <div role="dialog" aria-modal="true" aria-label="Question preview" onClick={() => setBankPreview(null)}
                  className="fixed inset-0 z-[200] flex items-center justify-center bg-[#0c2233]/50 p-6">
                  <div onClick={e => e.stopPropagation()} className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
                    <div className="mb-3 flex items-start justify-between gap-4">
                      <p className="text-lg font-extrabold text-[#0c2233]">{bankPreview.q.questionTitle}</p>
                      <button onClick={() => setBankPreview(null)} aria-label="Close preview" className="btn-chunky bg-gray-100 px-2.5 py-1 text-sm font-bold">✕</button>
                    </div>
                    {bankPreview.error && <p className="text-sm text-red-600">{bankPreview.error}</p>}
                    {!bankPreview.full && !bankPreview.error && <p className="py-6 text-center text-sm text-gray-400">Loading…</p>}
                    {bankPreview.full?.image && (/^(data:image|https?:|\/)/.test(String(bankPreview.full.image))
                      // eslint-disable-next-line @next/next/no-img-element
                      ? <img src={bankPreview.full.image} alt="" className="mb-4 max-h-80 w-full rounded-xl object-contain bg-gray-50" /> : null)}
                    {bankPreview.full?.video && <video src={bankPreview.full.video} controls className="mb-4 max-h-80 w-full rounded-xl" />}
                    {bankPreview.full?.audio && <audio src={bankPreview.full.audio} controls className="mb-4 w-full" />}
                    {bankPreview.full && (
                      <div className="grid gap-2 sm:grid-cols-2">
                        {(bankPreview.full.answers || []).map((a: string, k: number) => {
                          const sol = Array.isArray(bankPreview.full.solution) ? bankPreview.full.solution : [bankPreview.full.solution]
                          const img = Array.isArray(bankPreview.full.answerImages) ? bankPreview.full.answerImages[k] : null
                          return (
                            <div key={k} className={clsx("rounded-xl border-2 px-3 py-2 text-sm", sol.includes(k) ? "border-green-500 bg-green-50 font-bold text-green-900" : "border-gray-200 text-gray-700")}>
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              {img && <img src={img} alt="" className="mb-1 max-h-32 w-full rounded-lg object-contain" />}
                              {sol.includes(k) ? "✓ " : ""}{a}
                            </div>
                          )
                        })}
                      </div>
                    )}
                    {bankPreview.full && <p className="mt-3 text-xs text-gray-400">{bankPreview.full.time ? `${bankPreview.full.time} s to answer · ` : ""}from {bankPreview.q.quizzes.join(" · ")}</p>}
                    <div className="mt-4 flex justify-end gap-2">
                      <button onClick={() => { const k = bkey(bankPreview.q); setBankSelected(prev => { const n = new Set(prev); n.has(k) ? n.delete(k) : n.add(k); return n }) }}
                        className="btn-chunky bg-[#005f8a] px-4 py-2 text-sm font-bold text-white">{bankSelected.has(bkey(bankPreview.q)) ? "Remove from selection" : "Add to selection"}</button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

        </div>
      </div>


    </div>
  )
}
