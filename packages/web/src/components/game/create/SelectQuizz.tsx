"use client"

import { QuizzWithId } from "@rahoot/common/types/game"
import Button from "@rahoot/web/components/Button"
import FieldFeedback from "@rahoot/web/components/FieldFeedback"
import NotoEmoji from "@rahoot/web/components/NotoEmoji"
import clsx from "clsx"
import React, { useState, useEffect, useRef, useCallback } from "react"
import toast from "react-hot-toast"
import { useSocket } from "@rahoot/web/contexts/socketProvider"
import { useRouter, useSearchParams } from "next/navigation"
import { ManagerEmptyState, ProgressPill, quizCoverStyle } from "@rahoot/web/components/manager/ui"
import managerStyles from "@rahoot/web/components/manager/ui.module.css"
import { drawSize, MAX_POOL } from "@rahoot/common/utils/questionDraw"

// Textarea que quebra linha e cresce com o conteúdo (auto-size), substituindo
// o input de uma linha que truncava textos longos no editor.
function AutoTextarea({ value, onChange, className, placeholder, style, label, invalid }: {
  value: string
  onChange: (_v: string) => void
  className?: string
  placeholder?: string
  style?: React.CSSProperties
  label: string
  invalid?: boolean
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const resize = () => {
    const el = ref.current
    if (!el) return
    el.style.height = "auto"
    el.style.height = el.scrollHeight + "px"
  }
  useEffect(() => { resize() }, [value])
  return (
    <textarea
      ref={ref}
      rows={1}
      value={value}
      placeholder={placeholder}
      aria-label={label}
      aria-invalid={invalid}
      aria-describedby={invalid ? "editor-save-feedback" : undefined}
      onChange={(e) => onChange(e.target.value)}
      onInput={resize}
      className={className}
      style={{ resize: "none", overflow: "hidden", display: "block", ...style }}
    />
  )
}

type Props = {
  quizzList: QuizzWithId[]
  onSelect: (_id: string, _mode?: "classic" | "team") => void
  initialSearch?: string
  onListChange?: (_list: any[]) => void
  regionFilter?: "all" | "BR" | "MY" | "CN"
  onEditingChange?: (_editing: boolean) => void
}

const SHAPE_STYLES = [
  { color: "var(--color-answer-red)", shape: "triangle" as const },
  { color: "var(--color-answer-blue)", shape: "diamond" as const },
  { color: "var(--color-answer-yellow)", shape: "circle" as const },
  { color: "var(--color-answer-green)", shape: "square" as const },
]

const REGIONS = ["Brazil (BR)", "Malaysia (MY)", "China (CN)", "Global (All teams)"]
const CATEGORIES = ["General", "Tooth Anatomy", "Orthodontics", "Rule Refresh", "Weekly Review", "Quality Check", "Dental Anatomy", "Introduction", "Reinforcement", "Custom"]
const GROUPS = ["ATP", "ATD", "Others"]
const ANSWER_COLORS = ["bg-answer-red", "bg-answer-blue", "bg-answer-yellow", "bg-answer-green"]
const ANSWER_LABELS = ["A", "B", "C", "D"]

// ─── helpers ─────────────────────────────────────────────────────────────────

const ShapeIcon = ({ index }: { index: number }) => {
  const s = SHAPE_STYLES[index % SHAPE_STYLES.length]
  return (
    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg shape-icon" style={{ background: s.color }}>
      {s.shape === "triangle" && <div className="h-0 w-0" style={{ borderLeft: "8px solid transparent", borderRight: "8px solid transparent", borderBottom: "14px solid white" }} />}
      {s.shape === "diamond" && <div className="h-3.5 w-3.5 rotate-45 bg-white" />}
      {s.shape === "circle" && <div className="h-4 w-4 rounded-full bg-white" />}
      {s.shape === "square" && <div className="h-3 w-3 bg-white" />}
    </div>
  )
}

const AccuracyBadge = ({ value }: { value: number }) => (
  <span className={clsx("inline-flex rounded px-2 py-0.5 text-[11px] font-semibold",
    value >= 70 ? "bg-green-100 text-green-800" : value >= 50 ? "bg-blue-100 text-blue-800" :
    value >= 35 ? "bg-amber-100 text-amber-800" : "bg-red-100 text-red-800"
  )}>{value}%</span>
)

const compressImage = (file: File, maxW = 800, maxH = 600, quality = 0.82): Promise<string> =>
  new Promise((res, rej) => {
    const reader = new FileReader()
    reader.onload = (ev) => {
      const img = new window.Image()
      img.onload = () => {
        let w = img.width, h = img.height
        if (w > h) { if (w > maxW) { h = Math.round(h * maxW / w); w = maxW } }
        else { if (h > maxH) { w = Math.round(w * maxH / h); h = maxH } }
        const c = document.createElement("canvas")
        c.width = w; c.height = h
        c.getContext("2d")?.drawImage(img, 0, 0, w, h)
        res(c.toDataURL("image/jpeg", quality))
      }
      img.onerror = rej
      img.src = ev.target?.result as string
    }
    reader.onerror = rej
    reader.readAsDataURL(file)
  })

const blankQuestion = () => ({
  question: "", answers: ["", "", "", ""], answerImages: [null, null, null, null] as (string | null)[],
  solution: 0 as number | number[], cooldown: 5, time: 15, image: "", multipleAnswers: false
})

const DRAFT_PREFIX = "rahoot_draft_"
const saveDraft = (key: string, data: any) => {
  try { localStorage.setItem(DRAFT_PREFIX + key, JSON.stringify({ ...data, savedAt: Date.now() })) } catch {}
}
const loadDraft = (key: string) => {
  try { const s = localStorage.getItem(DRAFT_PREFIX + key); return s ? JSON.parse(s) : null } catch { return null }
}
const clearDraft = (key: string) => { try { localStorage.removeItem(DRAFT_PREFIX + key) } catch {} }

// ─── Download XLSX template ───────────────────────────────────────────────────
const downloadTemplate = async () => {
  const XLSX = await import("xlsx")
  const ws = XLSX.utils.aoa_to_sheet([
    ["question", "answer1", "answer2", "answer3", "answer4", "correct_answer (1-4)", "time_seconds", "cooldown_seconds"],
    ["What is 2 + 2?", "3", "4", "5", "6", "2", "15", "5"],
    ["Capital of Brazil?", "São Paulo", "Brasília", "Rio de Janeiro", "Salvador", "2", "20", "5"],
    ["What color is the sky?", "Red", "Green", "Blue", "Yellow", "3", "15", "5"],
  ])
  ws["!cols"] = [{ wch: 40 }, { wch: 20 }, { wch: 20 }, { wch: 20 }, { wch: 20 }, { wch: 22 }, { wch: 16 }, { wch: 18 }]
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, "Questions")
  XLSX.writeFile(wb, "rahoot_question_template.xlsx")
}

// ─── Parse import file → questions ───────────────────────────────────────────
const parseImportFile = async (file: File): Promise<any[]> => {
  const name = file.name.toLowerCase()
  if (name.endsWith(".json")) {
    const text = await file.text()
    const parsed = JSON.parse(text)
    const arr = Array.isArray(parsed) ? parsed : parsed.questions || []
    return arr.map((q: any) => {
      const ans = [...(q.answers || ["", "", "", ""])]
      while (ans.length < 4) ans.push("")
      return { question: String(q.question ?? ""), answers: ans, answerImages: [null, null, null, null], solution: Number(q.solution ?? 0), cooldown: Number(q.cooldown ?? 5), time: Number(q.time ?? 15), image: q.image || "" }
    })
  }
  // CSV or XLSX
  const XLSX = await import("xlsx")
  let wb: any
  if (name.endsWith(".csv")) {
    const text = await file.text()
    wb = XLSX.read(text, { type: "string" })
  } else {
    const buf = await file.arrayBuffer()
    wb = XLSX.read(buf, { type: "array" })
  }
  const ws = wb.Sheets[wb.SheetNames[0]]
  const rows: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1 })
  // Skip header row
  return rows.slice(1).filter((r: any[]) => r[0]).map((r: any[]) => ({
    question: String(r[0] || ""),
    answers: [String(r[1] || ""), String(r[2] || ""), String(r[3] || ""), String(r[4] || "")],
    answerImages: [null, null, null, null],
    solution: Math.max(0, Math.min(3, Number(r[5] || 1) - 1)),
    time: Number(r[6] || 15),
    cooldown: Number(r[7] || 5),
    image: "",
  }))
}

// ─── Parse full quiz import ───────────────────────────────────────────────────
const parseQuizImport = async (file: File): Promise<{ subject: string; questions: any[] } | null> => {
  const name = file.name.toLowerCase()
  if (name.endsWith(".json")) {
    const text = await file.text()
    const parsed = JSON.parse(text)
    if (parsed.subject && Array.isArray(parsed.questions)) return parsed
    if (Array.isArray(parsed)) return { subject: "Imported Quiz", questions: parsed }
    return null
  }
  const XLSX = await import("xlsx")
  let wb: any
  if (name.endsWith(".csv")) {
    wb = XLSX.read(await file.text(), { type: "string" })
  } else {
    wb = XLSX.read(await file.arrayBuffer(), { type: "array" })
  }
  const ws = wb.Sheets[wb.SheetNames[0]]
  const rows: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1 })
  const questions = rows.slice(1).filter((r: any[]) => r[0]).map((r: any[]) => ({
    question: String(r[0] || ""),
    answers: [String(r[1] || ""), String(r[2] || ""), String(r[3] || ""), String(r[4] || "")],
    answerImages: [null, null, null, null],
    solution: Math.max(0, Math.min(3, Number(r[5] || 1) - 1)),
    time: Number(r[6] || 15), cooldown: Number(r[7] || 5), image: "",
  }))
  return { subject: wb.SheetNames[0] !== "Sheet1" ? wb.SheetNames[0] : "Imported Quiz", questions }
}

// ─── Main component ───────────────────────────────────────────────────────────
const SelectQuizz = ({ quizzList, onSelect, onListChange, regionFilter = "all", initialSearch = "", onEditingChange }: Props) => {
  const [localList, setLocalList] = useState<any[]>([])
  const [searchQuery, setSearchQuery] = useState(initialSearch)
  const [sortBy, setSortBy] = useState("recent")
  const [gamesFilter, setGamesFilter] = useState("all")
  const [periodFilter, setPeriodFilter] = useState("all")
  const router = useRouter()

  useEffect(() => { setLocalList(quizzList) }, [quizzList])

  const [selected, setSelected] = useState<string | null>(null)

  // "Play again" no relatorio chega com ?quiz=<id> e ja deixa o quiz escolhido.
  // Antes aquele botao chamava router.back(), que voltava no historico do
  // navegador — quase sempre esta mesma lista, sem nada selecionado, e o
  // treinador tinha de procurar o quiz de novo.
  //
  // Deixa SELECIONADO, nao inicia: abrir sala ao vivo por link seria fácil
  // demais de disparar sem querer, e quem confirma o inicio continua sendo a
  // pessoa. Roda uma vez, quando a lista chega — depois disso a escolha e de
  // quem esta usando a tela.
  const params = useSearchParams()
  const jaPreSelecionou = useRef(false)
  useEffect(() => {
    if (jaPreSelecionou.current || !quizzList?.length) return
    const pedido = params?.get("quiz")
    if (!pedido) { jaPreSelecionou.current = true; return }
    const alvo = pedido.endsWith(".json") ? pedido : `${pedido}.json`
    const achou = quizzList.find((q: any) => q.id === alvo || q.id === pedido)
    if (achou) setSelected(achou.id)
    jaPreSelecionou.current = true
  }, [quizzList, params])
  const [isCreating, setIsCreating] = useState(false)
  useEffect(() => { onEditingChange?.(isCreating) }, [isCreating, onEditingChange])
  useEffect(() => () => onEditingChange?.(false), [onEditingChange])
  const [editId, setEditId] = useState<string | null>(null)
  const { socket } = useSocket()
  const anySocket = socket as any

  // Editor state
  const [subject, setSubject] = useState("")
  const [createdBy, setCreatedBy] = useState("")
  const [region, setRegion] = useState(REGIONS[0])
  const [category, setCategory] = useState(CATEGORIES[0])
  const [group, setGroup] = useState(GROUPS[0])
  // Mirrors DEFAULT_MAX_ATTEMPTS in the socket package; a quiz that does not
  // say otherwise gets this many solo attempts per person.
  const [soloAttempts, setSoloAttempts] = useState<number>(3)
  // Politica de revisao do solo. Padrao "after_attempts": ver o gabarito
  // durante as tentativas transformaria a revisao em folha de respostas.
  const [soloReview, setSoloReview] = useState<string>("after_attempts")
  // Questions each person gets in solo mode; 0 = the whole quiz.
  const [soloDraw, setSoloDraw] = useState<number>(0)
  // Only a value changed here is sent: this copy of the quiz may be old.
  const [soloDrawEdited, setSoloDrawEdited] = useState(false)
  const [questions, setQuestions] = useState<any[]>([blankQuestion()])
  const [draftKey, setDraftKey] = useState("new")
  const [countdown, setCountdown] = useState(60)
  const [savePulse, setSavePulse] = useState(false)
  const [attemptedSave, setAttemptedSave] = useState(false)
  const countdownRef = useRef(60)
  const latestDraft = useRef<any>({})
  const questionsEndRef = useRef<HTMLDivElement>(null)

  // Import quiz modal
  const [importPreview, setImportPreview] = useState<{ subject: string; questions: any[] } | null>(null)
  const [importSubjectOverride, setImportSubjectOverride] = useState("")

  // Keep a ref to latest draft data so the interval can read it without stale closure
  useEffect(() => {
    latestDraft.current = { subject, createdBy, region, category, group, soloAttempts, soloReview, soloDraw, soloDrawEdited, questions }
  }, [subject, createdBy, region, category, group, soloAttempts, soloReview, soloDraw, soloDrawEdited, questions])

  // Reset countdown whenever content changes
  useEffect(() => {
    if (!isCreating) return
    countdownRef.current = 60
    setCountdown(60)
  }, [subject, createdBy, region, category, group, questions, isCreating])

  // 60-second auto-save ticker
  useEffect(() => {
    if (!isCreating) return
    const iv = setInterval(() => {
      countdownRef.current = Math.max(0, countdownRef.current - 1)
      setCountdown(countdownRef.current)
      if (countdownRef.current === 0) {
        saveDraft(draftKey, latestDraft.current)
        setSavePulse(true)
        setTimeout(() => setSavePulse(false), 2500)
        countdownRef.current = 60
        setCountdown(60)
      }
    }, 1000)
    return () => clearInterval(iv)
  }, [isCreating, draftKey])

  // ─ date parsing ─
  const parseDateStr = (dateStr: string): number => {
    if (!dateStr) return 0
    try {
      const [datePart, timePart] = dateStr.split(",").map((s: string) => s.trim())
      const parts = datePart.split("/")
      if (parts.length === 3) {
        let day: number, month: number, year: number
        if (Number(parts[2]) > 100) { day = Number(parts[0]); month = Number(parts[1]) - 1; year = Number(parts[2]) }
        else { month = Number(parts[0]) - 1; day = Number(parts[1]); year = Number(parts[2]) }
        const hours = timePart ? Number(timePart.split(":")[0]) : 0
        const mins = timePart ? Number(timePart.split(":")[1]) : 0
        return new Date(year, month, day, hours, mins).getTime()
      }
    } catch {}
    return 0
  }

  const filteredList = localList
    .filter((q) => {
      if (regionFilter !== "all") {
        const r = (q.region || "").toLowerCase()
        if (regionFilter === "BR" && !r.includes("br") && !r.includes("brazil")) return false
        if (regionFilter === "MY" && !r.includes("my") && !r.includes("malaysia")) return false
        if (regionFilter === "CN" && !r.includes("cn") && !r.includes("china")) return false
      }
      const matchesSearch = !searchQuery || q.subject?.toLowerCase().includes(searchQuery.toLowerCase()) || q.createdBy?.toLowerCase().includes(searchQuery.toLowerCase())
      if (!matchesSearch) return false
      if (periodFilter === "all") return true
      const ts = parseDateStr(q.lastPlayedAt || q.createdAt || "")
      if (!ts) return periodFilter === "never"
      const now = Date.now()
      if (periodFilter === "today") return now - ts < 86400000
      if (periodFilter === "week") return now - ts < 604800000
      if (periodFilter === "month") return now - ts < 2592000000
      if (periodFilter === "never") return !(q.lastSessionStats?.length > 0) && !(q.totalSoloAttempts > 0)
      return true
    })
    .filter((q) => {
      const g = q.totalGamesPlayed || 0
      if (gamesFilter === "all") return true
      if (gamesFilter === "0")   return g === 0
      if (gamesFilter === "1")   return g >= 1
      if (gamesFilter === "5")   return g >= 5
      if (gamesFilter === "10")  return g >= 10
      return true
    })
    .sort((a, b) => {
      if (sortBy === "players") {
        const pa = a.lastSessionStats?.length || 0
        const pb = b.lastSessionStats?.length || 0
        if (pa === 0 && pb === 0) return parseDateStr(b.createdAt || "") - parseDateStr(a.createdAt || "")
        if (pa === 0) return 1
        if (pb === 0) return -1
        return pb - pa
      }
      if (sortBy === "questions") return (b.questions?.length || 0) - (a.questions?.length || 0)
      // "recent" sort: latest activity first — played (lastPlayedAt) or created (createdAt) — so a
      // quiz that was just created shows at the top instead of under every played quiz
      const actA = Math.max(parseDateStr(a.lastPlayedAt || "") || 0, parseDateStr(a.createdAt || "") || 0)
      const actB = Math.max(parseDateStr(b.lastPlayedAt || "") || 0, parseDateStr(b.createdAt || "") || 0)
      return actB - actA
    })

  const getQuizAccuracy = (quiz: any) => {
    const stats = quiz.lastSessionStats || []
    if (!stats.length) return -1
    let correct = 0, total = 0
    stats.forEach((p: any) => (p.answers || []).forEach((a: any) => { total++; if (a.isCorrect) correct++ }))
    return total > 0 ? Math.round((correct / total) * 100) : -1
  }

  // ─ editor open helpers ─
  const openEditor = (opts: { editId: string | null; subject: string; createdBy: string; region: string; category: string; group: string; soloAttempts: number; soloReview?: string; soloDraw?: number; questions: any[] }) => {
    setAttemptedSave(false)
    const key = opts.editId || "new"
    const draft = loadDraft(key)
    if (draft && draft.savedAt) {
      const ageMin = Math.round((Date.now() - draft.savedAt) / 60000)
      const label = ageMin < 2 ? "just now" : ageMin < 60 ? `${ageMin} min ago` : `${Math.round(ageMin / 60)}h ago`
      const restore = window.confirm(`Unsaved draft found (saved ${label}). Restore it?\n\nOK = restore draft\nCancel = start fresh`)
      if (restore) {
        setSubject(draft.subject || opts.subject)
        setCreatedBy(draft.createdBy || opts.createdBy)
        setRegion(draft.region || opts.region)
        setCategory(draft.category || opts.category)
        setGroup(draft.group || opts.group)
        setSoloAttempts(Number(draft.soloAttempts) > 0 ? Number(draft.soloAttempts) : opts.soloAttempts)
        setSoloReview(draft.soloReview || opts.soloReview || "after_attempts")
        setSoloDraw(Number(opts.editId && !draft.soloDrawEdited ? opts.soloDraw : draft.soloDraw) || 0)
        setSoloDrawEdited(!!draft.soloDrawEdited)
        setQuestions(draft.questions?.length ? draft.questions : opts.questions)
        setEditId(opts.editId); setDraftKey(key); setIsCreating(true)
        return
      } else { clearDraft(key) }
    }
    setEditId(opts.editId); setSubject(opts.subject); setCreatedBy(opts.createdBy)
    setRegion(opts.region); setCategory(opts.category); setGroup(opts.group)
    setSoloAttempts(opts.soloAttempts)
    setSoloReview(opts.soloReview || "after_attempts")
    setSoloDraw(opts.soloDraw || 0)
    setSoloDrawEdited(false)
    setQuestions(opts.questions); setDraftKey(key); setIsCreating(true)
  }

  const openNewQuizz = () => openEditor({ editId: null, subject: "", createdBy: "", region: REGIONS[0], category: CATEGORIES[0], group: GROUPS[0], soloAttempts: 3, soloReview: "after_attempts", questions: [blankQuestion()] })

  const handleEdit = (quizz: any, e: React.MouseEvent) => {
    e.stopPropagation()
    const qs = JSON.parse(JSON.stringify(quizz.questions || [])).map((q: any) => {
      const a = [...(q.answers || [])]; while (a.length < 4) a.push("")
      const ai = [...(q.answerImages || [null, null, null, null])]; while (ai.length < 4) ai.push(null)
      return { ...q, answers: a, answerImages: ai }
    })
    openEditor({ editId: quizz.id, subject: quizz.subject, createdBy: quizz.createdBy || "", region: quizz.region || REGIONS[0], category: quizz.category || CATEGORIES[0], group: quizz.group || GROUPS[0], soloAttempts: Number(quizz.solo?.maxAttempts) > 0 ? Number(quizz.solo.maxAttempts) : 3, soloReview: quizz.solo?.review || "after_attempts", soloDraw: Number(quizz.solo?.draw) || 0, questions: qs })
  }

  const handleCopy = (quizz: any, e: React.MouseEvent) => {
    e.stopPropagation()
    const qs = JSON.parse(JSON.stringify(quizz.questions || [])).map((q: any) => {
      const a = [...(q.answers || [])]; while (a.length < 4) a.push("")
      const ai = [...(q.answerImages || [null, null, null, null])]; while (ai.length < 4) ai.push(null)
      return { ...q, answers: a, answerImages: ai }
    })
    openEditor({ editId: null, subject: quizz.subject + " (Copy)", createdBy: quizz.createdBy || "", region: quizz.region || REGIONS[0], category: quizz.category || CATEGORIES[0], group: quizz.group || GROUPS[0], soloAttempts: Number(quizz.solo?.maxAttempts) > 0 ? Number(quizz.solo.maxAttempts) : 3, soloReview: quizz.solo?.review || "after_attempts", soloDraw: Number(quizz.solo?.draw) || 0, questions: qs })
  }

  const handleSelect = (id: string) => () => setSelected(selected === id ? null : id)
  const selectedQuiz: any = (localList as any[]).find((q: any) => q.id === selected) || null
  const handleSubmit = () => {
    if (!selected) return toast.error("Please select a quiz.")
    anySocket?.emit("manager:updateLastPlayed", selected)
    localStorage.setItem("active_quiz_id", selected)
    onSelect(selected)
  }
  const handleDelete = (id: string, e: React.MouseEvent) => {
    e.stopPropagation()
    if (confirm("Permanently delete this quiz?")) {
      anySocket?.emit("manager:deleteQuiz", id)
      setLocalList((prev) => { const next = prev.filter((q) => q.id !== id); onListChange?.(next); return next })
      toast.success("Quiz deleted!")
    }
  }
  const handleGoToStats = (id: string, e: React.MouseEvent) => {
    e.stopPropagation()
    router.push(`/reports/${id.replace(".json", "")}`)
  }

  // What is saved: the questions without the blank answers.
  const filteredQs = questions.map((q) => {
    const imgs = q.answerImages || [null, null, null, null]
    const pairs = q.answers.map((a: string, i: number) => ({ text: a, img: imgs[i] ?? null }))
    const kept = pairs.filter((p: { text: string; img: string | null }) => p.text.trim() !== "" || p.img)
    return { ...q, question: String(q.question ?? ""), answers: kept.map((p: { text: string; img: string | null }) => p.text), answerImages: kept.map((p: { text: string; img: string | null }) => p.img) }
  })
  const canAsk = drawSize({ questions: filteredQs, cancelledQuestions: (localList.find((q: any) => q.id === editId) as any)?.cancelledQuestions, solo: { draw: soloDraw } })
  const saveError = !subject.trim()
    ? "Give your quiz a title."
    : !createdBy.trim()
      ? "Add your name so the team knows who made it."
      : questions.some((q) => !String(q.question ?? "").trim())
        ? "Add text to each question before saving."
        : soloDraw && soloDraw >= questions.length
          ? `"Solo questions each" must be less than the ${questions.length} questions of the quiz. Leave it empty to give everyone the whole quiz.`
          : soloDraw && questions.length > MAX_POOL
            ? `A quiz with "Solo questions each" can have up to ${MAX_POOL} questions.`
            : soloDraw && canAsk < soloDraw
              ? `Only ${canAsk} questions can be asked in solo mode: the others are cancelled or have no right answer. Lower "Solo questions each".`
              : ""

  const handleSaveQuiz = () => {
    if (saveError) {
      setAttemptedSave(true)
      return
    }
    const existing = localList.find((q: any) => q.id === editId)
    const createdAt = editId && existing?.createdAt ? existing.createdAt : new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date())
    const finalId = editId || ((subject.toLowerCase().replace(/[^a-z0-9]/g, "-").replace(/^-+/, "") || "quiz") + "-" + Date.now() + ".json")
    const newQuiz: any = { ...(existing || {}), id: finalId, subject, createdBy, createdAt, lastPlayedAt: existing?.lastPlayedAt || null, region, category, group, questions: filteredQs, solo: { ...(existing?.solo || {}), maxAttempts: soloAttempts, review: soloReview, draw: soloDraw } }
    const draft = { key: draftKey, data: latestDraft.current }
    anySocket?.timeout(20_000).emit("manager:createQuiz", editId && !soloDrawEdited ? { ...newQuiz, solo: { ...newQuiz.solo, draw: undefined } } : newQuiz, (error: unknown, saved: any) => {
      if (error || !saved?.ok) {
        saveDraft(draft.key, draft.data)
        setLocalList((prev) => { const others = prev.filter((q) => q.id !== finalId); const next = existing ? [...others, existing] : others; onListChange?.(next); return next })
        toast.error("We could not confirm that the quiz was saved. Open it again and restore the draft.", { duration: 10_000 })
        return
      }
      toast.success(editId ? "Quiz updated!" : "Quiz created!")
      if (!saved.questionIds?.some(Boolean)) return
      const withIds = (q: any) => q.id !== finalId ? q : { ...q, questions: q.questions.map((x: any, i: number) => saved.questionIds[i] ? { ...x, qid: saved.questionIds[i] } : x) }
      setLocalList((prev) => { const next = prev.map(withIds); onListChange?.(next); return next })
    })
    setLocalList((prev) => { const clean = prev.filter((q) => q.id !== finalId && q.id !== editId); const next = [...clean, newQuiz]; onListChange?.(next); return next })
    setSelected(finalId)
    clearDraft(draftKey)
    setIsCreating(false)
  }

  // ─ question helpers ─
  const addQuestion = () => {
    setQuestions(prev => [...prev, blankQuestion()])
    setTimeout(() => questionsEndRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50)
  }
  const updateQuestion = (i: number, f: string, v: any) => { const q = [...questions]; q[i] = { ...q[i], [f]: v }; setQuestions(q) }
  const updateAnswer = (qi: number, ai: number, v: string) => { const q = [...questions]; q[qi].answers[ai] = v; setQuestions(q) }
  const updateAnswerImage = (qi: number, ai: number, v: string | null) => {
    const q = [...questions]; const imgs = [...(q[qi].answerImages || [null, null, null, null])]; imgs[ai] = v; q[qi] = { ...q[qi], answerImages: imgs }; setQuestions(q)
  }
  const removeQuestion = (i: number) => { if (questions.length === 1) return toast.error("Must have at least one question!"); const q = [...questions]; q.splice(i, 1); setQuestions(q) }

  const handleQuestionImageUpload = (qIndex: number) => async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; if (!file) return
    toast.loading("Uploading image...", { id: "qimg" })
    try { const b64 = await compressImage(file); updateQuestion(qIndex, "image", b64); toast.success("Image added!", { id: "qimg" }) }
    catch { toast.error("Image failed", { id: "qimg" }) }
    e.target.value = ""
  }

  const handleAnswerImageUpload = (qi: number, ai: number) => async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; if (!file) return
    toast.loading("Uploading...", { id: "aimg" })
    try { const b64 = await compressImage(file, 400, 300, 0.75); updateAnswerImage(qi, ai, b64); toast.success("Image added!", { id: "aimg" }) }
    catch { toast.error("Failed", { id: "aimg" }) }
    e.target.value = ""
  }

  const handleImportQuestions = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; if (!file) return
    toast.loading("Parsing file...", { id: "import" })
    try {
      const parsed = await parseImportFile(file)
      if (!parsed.length) { toast.error("No valid questions found", { id: "import" }); return }
      setQuestions((prev) => [...prev.filter((q) => String(q.question ?? "").trim()), ...parsed])
      toast.success(`${parsed.length} questions imported!`, { id: "import" })
    } catch (err) { toast.error("Failed to parse file", { id: "import" }) }
    e.target.value = ""
  }

  const handleQuizImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; if (!file) return
    toast.loading("Reading file...", { id: "qimport" })
    try {
      const data = await parseQuizImport(file)
      if (!data) { toast.error("Invalid format", { id: "qimport" }); return }
      setImportPreview(data); setImportSubjectOverride(data.subject)
      toast.dismiss("qimport")
    } catch { toast.error("Failed to read file", { id: "qimport" }) }
    e.target.value = ""
  }

  const confirmQuizImport = () => {
    if (!importPreview) return
    openEditor({
      editId: null,
      subject: importSubjectOverride || importPreview.subject,
      createdBy: "", region: REGIONS[0], category: CATEGORIES[0], group: GROUPS[0], soloAttempts: 3,
      soloReview: "after_attempts",
      questions: importPreview.questions.map((q: any) => {
        const a = [...(q.answers || [])]; while (a.length < 4) a.push("")
        return { ...q, answers: a, answerImages: [null, null, null, null] }
      }),
    })
    setImportPreview(null)
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // EDITOR VIEW
  // ─────────────────────────────────────────────────────────────────────────────
  if (isCreating) {
    const pct = countdown / 60
    const r = 6, circ = 2 * Math.PI * r
    return (
      <div className="relative mx-auto flex h-full w-full max-w-[1400px] flex-col px-5 pt-4">
        {/* Editor toolbar — stays fixed at top */}
        <div className="card-pop mb-3 shrink-0 border border-[#dce7ee] bg-white">

          {/* Row 1: title + primary actions */}
          <div className="flex items-center gap-3 px-4 py-3">
            <button
              onClick={() => setIsCreating(false)}
              title="Back to list"
              className="btn-chunky flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-gray-200 bg-gray-50 text-gray-500 hover:bg-gray-100"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="h-4 w-4"><path d="M15 18l-6-6 6-6"/></svg>
            </button>

            <div className="flex-1 min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-widest text-gray-400">{editId ? "Editing" : "New Quiz"}</p>
              <p className="truncate text-sm font-bold text-gray-800">{subject || "Untitled Quiz"}</p>
            </div>

            <FieldFeedback message={savePulse ? "Draft saved" : ""} tone="success" />
            {!savePulse && (
              <div className="chip shrink-0 bg-[#edf4f8] text-[#526b7e] tabular-nums">
                  <svg width="14" height="14" viewBox="0 0 14 14" className="shrink-0 -rotate-90">
                    <circle cx="7" cy="7" r={r} fill="none" stroke="#e5e7eb" strokeWidth="2"/>
                    <circle cx="7" cy="7" r={r} fill="none" stroke="#009edf" strokeWidth="2"
                      strokeDasharray={circ}
                      strokeDashoffset={circ * pct}
                      strokeLinecap="round"
                      style={{ transition: "stroke-dashoffset 1s linear" }}
                    />
                  </svg>
                  <span>Auto-save {countdown}s</span>
              </div>
            )}

            <button
              onClick={() => setIsCreating(false)}
              className="btn-chunky hidden sm:block rounded-lg px-3 py-1.5 text-xs font-semibold text-gray-400 hover:text-gray-600 hover:bg-gray-100"
            >
              Cancel
            </button>
            <Button onClick={handleSaveQuiz} variant="accent" className="shrink-0 px-5 py-1.5 text-sm">
              {editId ? "Update" : "Save Quiz"}
            </Button>
          </div>

          <FieldFeedback id="editor-save-feedback" message={attemptedSave ? saveError : ""} className="px-4 [&:not(:empty)]:pb-3" />

          {/* Row 2: secondary toolbar */}
          <div className="flex items-center gap-2 rounded-b-[var(--radius-card)] border-t border-gray-100 bg-[#f0f6fa] px-4 py-2">
            <span className="mr-1 text-[10px] font-bold uppercase tracking-widest text-gray-400">Questions</span>
            <button
              onClick={downloadTemplate}
              className="btn-chunky flex items-center gap-1.5 rounded-md border border-gray-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-gray-600 hover:border-primary hover:text-primary"
            >
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="h-3.5 w-3.5 shrink-0">
                <path d="M8 2v7M5 6l3 3 3-3M2 12h12"/>
              </svg>
              Download Template
            </button>
            <label className="btn-chunky flex min-h-10 cursor-pointer items-center gap-1.5 border focus-within:[outline:var(--focus-ring)] border-gray-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-gray-600 hover:border-primary hover:text-primary">
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="h-3.5 w-3.5 shrink-0">
                <path d="M8 10V3M5 6l3-3 3 3M2 12h12"/>
              </svg>
              Import Questions
              <input type="file" className="sr-only" accept=".csv,.xlsx,.json" onChange={handleImportQuestions} />
            </label>
            <div className="ml-auto h-5 w-px bg-gray-200" />
            <label className="btn-chunky flex min-h-10 cursor-pointer items-center gap-1.5 border focus-within:[outline:var(--focus-ring)] border-gray-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-gray-600 hover:border-primary hover:text-primary">
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="h-3.5 w-3.5 shrink-0">
                <path d="M2 4h12M2 8h8M2 12h5M11 10v5M9 12l2 2 2-2"/>
              </svg>
              Import Full Quiz
              <input type="file" className="sr-only" accept=".json,.csv,.xlsx" onChange={handleQuizImportFile} />
            </label>
          </div>
        </div>

        {/* Scrollable quiz content */}
        <div className="editor-scroll relative -mx-2 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-2 pb-6">

        {/* Quiz metadata */}
        <div className="card-pop border border-[#dce7ee] bg-white p-4">
          <div className="flex gap-2 flex-wrap">
            <div className="flex-[3] min-w-[160px]">
              <label htmlFor="quiz-title" className="mb-1.5 block text-xs font-bold text-[#526b7e]">Quiz title</label>
              <input className="input-chunky min-h-10 w-full px-3 py-2 text-sm font-semibold" id="quiz-title" aria-invalid={attemptedSave && !subject.trim()} aria-describedby="editor-save-feedback" placeholder="e.g. Anatomy quick round" value={subject} onChange={(e) => setSubject(e.target.value)} />
            </div>
            <div className="flex-[2] min-w-[120px]">
              <label htmlFor="quiz-author" className="mb-1.5 block text-xs font-bold text-[#526b7e]">Author</label>
              <input className="input-chunky min-h-10 w-full px-3 py-2 text-sm font-semibold" id="quiz-author" aria-invalid={attemptedSave && !createdBy.trim()} aria-describedby="editor-save-feedback" placeholder="Your name" value={createdBy} onChange={(e) => setCreatedBy(e.target.value)} />
            </div>
            <div className="flex-[2] min-w-[110px]">
              <label htmlFor="quiz-region" className="mb-1.5 block text-xs font-bold text-[#526b7e]">Region</label>
              <select className="input-chunky min-h-10 w-full px-3 py-2 text-sm font-semibold" id="quiz-region" value={region} onChange={(e) => setRegion(e.target.value)}>{REGIONS.map((r) => <option key={r}>{r}</option>)}</select>
            </div>
            <div className="flex-[2] min-w-[110px]">
              <label htmlFor="quiz-category" className="mb-1.5 block text-xs font-bold text-[#526b7e]">Category</label>
              <select className="input-chunky min-h-10 w-full px-3 py-2 text-sm font-semibold" id="quiz-category" value={category} onChange={(e) => setCategory(e.target.value)}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
            </div>
            <div className="flex-1 min-w-[80px]">
              <label htmlFor="quiz-group" className="mb-1.5 block text-xs font-bold text-[#526b7e]">Group</label>
              <select className="input-chunky min-h-10 w-full px-3 py-2 text-sm font-semibold" id="quiz-group" value={group} onChange={(e) => setGroup(e.target.value)}>{GROUPS.map((g) => <option key={g}>{g}</option>)}</select>
            </div>
            <div className="flex-1 min-w-[92px]">
              <label htmlFor="quiz-solo-tries" className="mb-1.5 block text-xs font-bold text-[#526b7e]" title="How many times each person may take this quiz in solo mode. Live sessions are not affected.">Solo tries</label>
              <input type="number" min={1} max={99} className="input-chunky min-h-10 w-full px-3 py-2 text-sm font-semibold" id="quiz-solo-tries" value={soloAttempts} onChange={(e) => setSoloAttempts(Math.min(99, Math.max(1, Number(e.target.value) || 1)))} />
            </div>
            <div className="flex-1 min-w-[150px]">
              <label htmlFor="quiz-solo-review" className="mb-1.5 block text-xs font-bold text-[#526b7e]" title="Whether a designer may see the correct answers when reviewing their own solo attempt. Live sessions are not affected.">Solo review</label>
              <select className="input-chunky min-h-10 w-full px-3 py-2 text-sm font-semibold" id="quiz-solo-review" value={soloReview} onChange={(e) => setSoloReview(e.target.value)}>
                <option value="after_attempts">Answers after last try</option>
                <option value="always">Answers right away</option>
                <option value="never">No answers, only right/wrong</option>
              </select>
            </div>
            <div className="flex-1 min-w-[120px]">
              <label htmlFor="quiz-solo-draw" className="mb-1.5 block text-xs font-bold text-[#526b7e]" title="A different test for each person: solo mode draws this many of the quiz's questions for each one, who gets the same ones when trying again. Empty = everyone gets the whole quiz. A live game always plays all of them.">Solo questions each</label>
              <input type="number" min={1} max={MAX_POOL} placeholder="All" className="input-chunky min-h-10 w-full px-3 py-2 text-sm font-semibold" id="quiz-solo-draw" value={soloDraw || ""} onChange={(e) => { setSoloDrawEdited(true); setSoloDraw(Math.max(0, Math.floor(Number(e.target.value)) || 0)) }} />
            </div>
          </div>
        </div>

        {/* Questions */}
        <div className="flex flex-col gap-3">
          {questions.map((q: any, qi: number) => (
            <div key={qi} className="card-pop border border-[#dce7ee] bg-white p-4">
              {/* Question header */}
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-primary">Question {qi + 1}</span>
                <div className="flex items-center gap-3">
                  <label className="flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-gray-500 hover:text-primary transition-colors select-none">
                    <input
                      type="checkbox"
                      checked={!!q.multipleAnswers}
                      onChange={() => {
                        const isMulti = !q.multipleAnswers
                        const currentSol = q.solution
                        const newSol = isMulti
                          ? (Array.isArray(currentSol) ? currentSol : [currentSol])
                          : (Array.isArray(currentSol) ? (currentSol[0] ?? 0) : currentSol)
                        const updated = [...questions]
                        updated[qi] = { ...updated[qi], multipleAnswers: isMulti, solution: newSol }
                        setQuestions(updated)
                      }}
                      className="toggle-chunky"
                    />
                    Multiple answers
                  </label>
                  <button onClick={() => removeQuestion(qi)} className="btn-chunky bg-red-50 px-3 py-2 text-xs font-bold text-[#9e1633]">Remove</button>
                </div>
              </div>

              {/* Question text */}
              <AutoTextarea
                className="input-chunky mb-3 min-h-10 w-full px-3 py-2.5 text-sm font-semibold leading-relaxed"
                label={`Question ${qi + 1} text`}
                invalid={attemptedSave && !String(q.question ?? "").trim()}
                placeholder="What do you want to ask?"
                value={String(q.question ?? "")}
                onChange={(v) => updateQuestion(qi, "question", v)}
              />

              {/* Question image */}
              <div className="mb-3">
                {q.image ? (
                  <div className="relative rounded-xl overflow-hidden border border-gray-200 bg-gray-50 group">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={q.image} alt="" className="w-full object-contain max-h-56 rounded-xl ring-1 ring-inset ring-black/10" style={{ background: "#f8f9fa" }} />
                    <div className="absolute top-2 right-2 flex gap-1.5 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity">
                      <label className="cursor-pointer flex items-center gap-1 rounded-lg bg-black/60 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-primary transition-colors">
                        ✎ Change
                        <input type="file" className="sr-only" accept="image/*" onChange={handleQuestionImageUpload(qi)} />
                      </label>
                      <button onClick={() => updateQuestion(qi, "image", "")} className="btn-chunky rounded-lg bg-red-500/80 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-red-600">✕ Remove</button>
                    </div>
                  </div>
                ) : (
                  <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-gray-200 bg-gray-50 py-6 text-gray-400 hover:border-primary hover:bg-primary/5 hover:text-primary transition-colors">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="h-8 w-8 opacity-50">
                      <rect x="3" y="3" width="18" height="18" rx="3"/>
                      <circle cx="8.5" cy="8.5" r="1.5"/>
                      <polyline points="21 15 16 10 5 21"/>
                    </svg>
                    <div className="text-center">
                      <div className="text-xs font-bold">Add question image</div>
                      <div className="text-[10px] opacity-60 mt-0.5">Click to upload · PNG, JPG, GIF</div>
                    </div>
                    <input type="file" className="sr-only" accept="image/*" onChange={handleQuestionImageUpload(qi)} />
                  </label>
                )}
              </div>

              {/* Answer options */}
              <div className="mb-3 grid grid-cols-2 gap-2">
                {q.answers.map((a: string, ai: number) => (
                  <div key={ai} className={clsx("rounded-xl overflow-hidden flex min-h-20 items-stretch shadow-sm transition focus-within:shadow-md focus-within:brightness-[1.04]", ANSWER_COLORS[ai], (Array.isArray(q.solution) ? q.solution.includes(ai) : q.solution === ai) ? "ring-2 ring-green-400 ring-offset-1" : "")}>
                    {/* Color/image zone — stretches with the card height, with a soft divider */}
                    <div className="relative w-20 shrink-0 self-stretch bg-black/10 overflow-hidden group/img shadow-[inset_-1px_0_0_rgba(0,0,0,0.12)]">
                      {q.answerImages?.[ai] ? (
                        <>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={q.answerImages[ai]!} alt="" className="w-full h-full object-cover" />
                          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 opacity-0 group-hover/img:opacity-100 group-focus-within/img:opacity-100 bg-black/40 transition-opacity">
                            <label className="cursor-pointer rounded bg-white/25 px-2 py-0.5 text-[9px] font-bold text-white hover:bg-white/40">
                              Change
                              <input type="file" className="sr-only" accept="image/*" onChange={handleAnswerImageUpload(qi, ai)} />
                            </label>
                            <button type="button" onClick={(e) => { e.stopPropagation(); updateAnswerImage(qi, ai, null) }} className="btn-chunky rounded bg-red-500/80 px-2 py-0.5 text-[9px] font-bold text-white hover:bg-red-600">Remove</button>
                          </div>
                        </>
                      ) : (
                        <label className="flex h-full w-full cursor-pointer items-center justify-center hover:bg-black/10 transition-colors">
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="h-6 w-6 text-white/40 group-hover/img:text-white/60">
                            <rect x="3" y="3" width="18" height="18" rx="3"/>
                            <circle cx="8.5" cy="8.5" r="1.5"/>
                            <polyline points="21 15 16 10 5 21"/>
                          </svg>
                          <input type="file" className="sr-only" accept="image/*" onChange={handleAnswerImageUpload(qi, ai)} />
                        </label>
                      )}
                    </div>
                    {/* Text area */}
                    <div className="flex flex-1 items-center gap-2.5 px-3.5 py-2.5 min-w-0">
                      {q.multipleAnswers ? (
                        <input
                          type="checkbox"
                          aria-label={`Mark answer ${ANSWER_LABELS[ai]} correct`}
                          checked={Array.isArray(q.solution) && q.solution.includes(ai)}
                          onChange={() => {
                            const sols: number[] = Array.isArray(q.solution) ? q.solution : [q.solution]
                            const next = sols.includes(ai) ? sols.filter(s => s !== ai) : [...sols, ai]
                            updateQuestion(qi, "solution", next)
                          }}
                          className="h-5 w-5 cursor-pointer accent-accent shrink-0"
                        />
                      ) : (
                        <input type="radio" aria-label={`Mark answer ${ANSWER_LABELS[ai]} correct`} name={`sol-${qi}`} checked={q.solution === ai} onChange={() => updateQuestion(qi, "solution", ai)} className="h-5 w-5 cursor-pointer accent-accent shrink-0" />
                      )}
                      {q.answerImages?.[ai] ? (
                        <span className="flex-1 text-sm font-semibold text-white/50 italic min-w-0 truncate">
                          {a || "Image answer"}
                        </span>
                      ) : (
                        <AutoTextarea
                          className="input-chunky min-w-0 flex-1 border-white/35 bg-black/15 px-2.5 py-1.5 text-[15px] font-semibold leading-relaxed text-white placeholder:text-white/85"
                          label={`Question ${qi + 1}, answer ${ANSWER_LABELS[ai]}`}
                          placeholder={`Answer ${ANSWER_LABELS[ai]}`}
                          value={a}
                          onChange={(v) => updateAnswer(qi, ai, v)}
                        />
                      )}
                      {(Array.isArray(q.solution) ? q.solution.includes(ai) : q.solution === ai) && <span className="flex h-5 w-5 shrink-0 items-center justify-center self-center rounded-full bg-green-400 text-[11px] font-bold text-white shadow-sm ring-2 ring-white/40">✓</span>}
                    </div>
                  </div>
                ))}
              </div>

              {/* Time + Cooldown */}
              <div className="flex gap-4">
                <label className="flex items-center gap-1 text-xs font-semibold text-gray-400">
                  Time (sec) <input type="number" className="input-chunky min-h-10 w-18 p-1 text-center text-sm font-semibold tabular-nums" value={q.time} onChange={(e) => updateQuestion(qi, "time", Number(e.target.value))} />
                </label>
                <label className="flex items-center gap-1 text-xs font-semibold text-gray-400">
                  Cooldown <input type="number" className="input-chunky min-h-10 w-18 p-1 text-center text-sm font-semibold tabular-nums" value={q.cooldown} onChange={(e) => updateQuestion(qi, "cooldown", Number(e.target.value))} />
                </label>
              </div>
            </div>
          ))}
        </div>

        <button
          className="btn-chunky rounded-xl border-2 border-dashed border-gray-300 bg-white p-3 text-sm font-semibold text-gray-400 hover:border-primary hover:text-primary"
          onClick={addQuestion}
        >+ Add New Question</button>
        <div ref={questionsEndRef} />

        </div>{/* end scroll wrapper */}
      </div>
    )
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // LIST VIEW
  // ─────────────────────────────────────────────────────────────────────────────
  return (
    <div className="relative flex flex-col h-full">
      {/* Import quiz modal */}
      {importPreview && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-sm p-6 flex flex-col gap-4 shadow-2xl">
            <h3 className="text-base font-bold text-gray-800">Import Quiz</h3>
            <p className="text-sm text-gray-500">{importPreview.questions.length} questions found. Give it a title:</p>
            <input
              className="input-chunky min-h-10 w-full p-2.5 text-sm font-semibold"
              value={importSubjectOverride}
              onChange={(e) => setImportSubjectOverride(e.target.value)}
              aria-label="Imported quiz title"
              placeholder="Name your imported quiz"
            />
            <div className="flex gap-2 justify-end">
              <button onClick={() => setImportPreview(null)} className="btn-chunky bg-[#edf4f8] px-4 py-2 text-sm font-semibold text-navy">Cancel</button>
              <Button onClick={confirmQuizImport} variant="accent">Import & Edit</Button>
            </div>
          </div>
        </div>
      )}

      <div className="relative flex-1 overflow-auto min-h-0 px-5 pt-4 pb-2">
      {/* Controls */}
      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-[14px] border border-[#dfe7ee] bg-white p-3.5">
        <input type="text" className="input-chunky min-h-10 min-w-[190px] flex-1 px-4 py-2 text-sm font-semibold" aria-label="Search quizzes" placeholder="Find a quiz or author…" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />
        <select aria-label="Filter by last played" value={periodFilter} onChange={(e) => setPeriodFilter(e.target.value)} className="input-chunky min-h-10 px-3 py-2 text-xs font-semibold">
          <option value="all">All time</option>
          <option value="today">Today</option>
          <option value="week">This week</option>
          <option value="month">This month</option>
          <option value="never">Never played</option>
        </select>
        <select aria-label="Filter by session count" value={gamesFilter} onChange={(e) => setGamesFilter(e.target.value)} className="input-chunky min-h-10 px-3 py-2 text-xs font-semibold">
          <option value="all">All sessions</option>
          <option value="0">0 sessions</option>
          <option value="1">1+ sessions</option>
          <option value="5">5+ sessions</option>
          <option value="10">10+ sessions</option>
        </select>
        <select aria-label="Sort quizzes" value={sortBy} onChange={(e) => setSortBy(e.target.value)} className="input-chunky min-h-10 px-3 py-2 text-xs font-semibold">
          <option value="recent">Sort: Most recent</option>
          <option value="players">Sort: Most played</option>
          <option value="questions">Sort: Most questions</option>
        </select>
        <Button variant="accent" onClick={openNewQuizz}>+ New Quiz</Button>
      </div>

      {filteredList.length === 0 && (
        <div className="card-pop bg-white">
          <ManagerEmptyState emoji={quizzList.length ? "🔎" : "🧩"}
            title={quizzList.length ? "No quizzes match these filters" : "Your quiz library is ready"}
            detail={quizzList.length ? "Try a different search or filter." : "Create your first quiz with the New Quiz button."} />
        </div>
      )}

      {/* Library cards */}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(270px,1fr))] gap-4 pb-3">
        {filteredList.map(quizz => {
          const acc = getQuizAccuracy(quizz)
          const playerCount = quizz.lastSessionStats?.length || 0
          const soloCount = quizz.totalSoloAttempts || 0
          const lastPlayed = quizz.lastPlayedAt
            || (quizz.lastSoloAt ? new Date(quizz.lastSoloAt).toLocaleDateString("en-US") + " (solo)" : "")
          const isSelected = selected === quizz.id
          const category = typeof quizz.category === "string" ? quizz.category.trim() || "General" : "General"
          const { index, background } = quizCoverStyle(category)
          const questionCount = quizz.questions?.length || 0
          const perPerson = drawSize(quizz)
          return (
            <article key={quizz.id}
              className={clsx(managerStyles.quizCard, "card-pop relative flex cursor-pointer flex-col gap-2.5 border-2 bg-white p-3",
                isSelected ? "border-[#ffd60a]" : "border-[#dfe7ee] hover:border-[#009edf]")}
              onClick={handleSelect(quizz.id)}
            >
              <div className={managerStyles.quizCover} style={{ background }}>
                <span className="absolute top-3 left-3" aria-hidden="true"><ShapeIcon index={index} /></span>
                {quizz.group && (
                  <span className="chip absolute top-3 right-3 bg-white/95 px-2 text-[10px] font-extrabold text-[#003f5c]">{quizz.group}</span>
                )}
                <span className="min-w-0 truncate pr-1 text-xs font-extrabold">{category}</span>
                <span className="chip ml-auto shrink-0 bg-[#0c2233]/65 px-2 text-[11px] font-bold" title={perPerson ? `Solo: each person gets ${perPerson} of the ${questionCount} questions. A live game plays all of them.` : undefined}>{perPerson ? `${perPerson} of ` : ""}{questionCount} {questionCount === 1 ? "question" : "questions"}</span>
              </div>
              <div className="min-w-0">
                <h3 className="min-h-10">
                  <button type="button" aria-pressed={isSelected}
                    onClick={e => { e.stopPropagation(); handleSelect(quizz.id)() }}
                    className="line-clamp-2 text-left text-[15px] leading-tight font-extrabold text-[#0c2233] hover:text-[#005f8a]">
                    {quizz.subject}
                  </button>
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate text-xs font-semibold text-[#496375]">{quizz.createdBy || "System"}</span>
                  <span title={lastPlayed ? `Last played ${lastPlayed}` : undefined}
                    className="chip max-w-full truncate bg-[#edf4f8] px-2 text-[10px] font-bold text-[#496375]">
                    {lastPlayed ? `Played ${lastPlayed.split(",")[0].trim()}` : "Never played"}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-3 text-xs font-semibold text-[#496375] tabular-nums">
                <span><b className="text-[#0c2233]">{playerCount}</b> players</span>
                <span><b className="text-[#0c2233]">{quizz.totalGamesPlayed || 0}</b> live</span>
                <span title="Individual solo attempts"><b className={soloCount ? "text-[#005f8a]" : "text-[#0c2233]"}>{soloCount}</b> solo</span>
                <span className="ml-auto">{acc >= 0 ? <ProgressPill value={acc} track={false} /> : <span className="chip bg-[#edf4f8] px-2 text-[11px] font-semibold text-[#496375]">--</span>}</span>
              </div>
              <div className="mt-auto flex items-center gap-1.5 border-t border-[#edf4f8] pt-2.5">
                <button type="button" onClick={(e) => { e.stopPropagation(); onSelect(quizz.id) }}
                  className={clsx(managerStyles.quizPlay, "btn-chunky flex items-center gap-1.5 bg-[#ffd60a] px-3 py-2 text-xs font-black text-[#003f5c]")}>
                  <svg aria-hidden="true" width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><path d="M7 3.5v17l14-8.5-14-8.5Z" /></svg>Play
                </button>
                <button type="button" onClick={(e) => handleEdit(quizz, e)} className="btn-chunky bg-[#e6f5fc] px-3 py-2 text-xs font-bold text-[#005f8a]">Edit</button>
                <span className="flex-1" />
                <button type="button" onClick={(e) => handleCopy(quizz, e)} className="btn-chunky grid h-9 w-9 place-items-center bg-[#edf4f8] text-[#005f8a]" title="Copy" aria-label="Copy quiz">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></svg>
                </button>
                <button type="button" onClick={(e) => handleGoToStats(quizz.id, e)} className="btn-chunky grid h-9 w-9 place-items-center bg-[#edf4f8] text-[#005f8a]" title="Stats" aria-label="Quiz stats">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 19v-5m6 5V5m6 14v-9" /></svg>
                </button>
                <button type="button" onClick={(e) => handleDelete(quizz.id, e)} className="btn-chunky grid h-9 w-9 place-items-center bg-red-50 text-red-700" title="Delete" aria-label="Delete quiz">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16m-2 0-1 13H7L6 7m3 0V4h6v3m-5 4v5m4-5v5" /></svg>
                </button>
              </div>
            </article>
          )
        })}
      </div>

      </div>{/* end scrollable */}
      {/* Mode picker: always visible, outside the scroll area */}
      <div className="relative shrink-0 border-t border-[#dfe7ee] bg-gradient-to-b from-[#f5f8fb] to-white px-6 pt-4 pb-5 shadow-[0_-6px_24px_rgba(12,34,51,0.06)]">
        <div className="mb-3 flex items-center justify-between gap-3">
          <p className="text-[15px] font-extrabold text-[#0c2233]">
            {selectedQuiz ? <>How do you want to play <span className="text-[#009edf]">{selectedQuiz.subject}</span>?</> : "How do you want to play?"}
          </p>
          {selectedQuiz && <span className="rounded-full bg-[#e6f5fc] px-3 py-1 text-xs font-bold text-[#005f8a]">{(selectedQuiz.questions || []).length} questions</span>}
        </div>
        <div className="relative">
          <div className={clsx("grid gap-4 sm:grid-cols-3 transition-[filter,opacity] duration-300", !selected && "pointer-events-none opacity-80 blur-[2px] saturate-[.6]")} aria-hidden={!selected || undefined}>
            <ModeCard emoji="🎉" title="Classic" tag="Live" accent="#009edf" tint="#e6f5fc"
              text="Everyone joins with a PIN, answers on their PC and watches the podium on the TV.">
              <button type="button" onClick={handleSubmit} className="btn-chunky w-full px-4 py-3 text-[15px] font-extrabold text-white" style={{ background: "#009edf" }}>Start live session</button>
            </ModeCard>
            <SoloCard selected={selected} selectedQuiz={selectedQuiz} />
            <ModeCard emoji="⚡" title="Team vs Team" tag="Live" accent="#f07a1a" tint="#fff1e4"
              text="Players pick Team A or B. Scores are balanced by team size, so uneven groups stay fair.">
              <button type="button" onClick={() => selected && onSelect(selected, "team")} className="btn-chunky w-full px-4 py-3 text-[15px] font-extrabold text-white" style={{ background: "#f07a1a" }}>Start Team vs Team</button>
            </ModeCard>
          </div>
          {!selected && (
            <div className="pointer-events-none absolute inset-0 grid place-items-center">
              <span className="flex items-center gap-2 rounded-full bg-[#0c2233] px-5 py-2.5 text-[15px] font-extrabold text-white shadow-[0_10px_30px_-8px_rgba(12,34,51,.55)]">
                <NotoEmoji emoji="👀" size={24} /> Pick a quiz above first
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function SoloCard({ selected, selectedQuiz }: { selected: string | null; selectedQuiz: any | null }) {
  const [copied, setCopied] = React.useState(false)
  const soloEnabled = selectedQuiz?.solo?.enabled !== false
  const url = typeof window !== "undefined" ? window.location.origin + "/solo/" + encodeURIComponent(selected || "") : ""
  const handleCopy = async () => {
    if (!soloEnabled) return
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(url)
      } else {
        const ta = document.createElement("textarea")
        ta.value = url
        ta.style.cssText = "position:fixed;opacity:0;top:0;left:0"
        document.body.appendChild(ta)
        ta.focus()
        ta.select()
        document.execCommand("copy")
        document.body.removeChild(ta)
      }
      setCopied(true)
      toast.success("Link copied. Paste it into Moodle.", { icon: "🔗" })
      setTimeout(() => setCopied(false), 1800)
    } catch {
      toast.error("Could not copy the link. Try again.", { icon: "🤔" })
    }
  }
  return (
    <ModeCard emoji="🧠" title="Solo" tag="Moodle" accent="#22b07d" tint="#e3f7ee" muted={!soloEnabled}
      text="Each person plays alone at their own pace and gets their score and answer review. No podium.">
      {soloEnabled ? (
        <div className="flex w-full items-center gap-2">
          <div className="min-w-0 flex-1 truncate rounded-xl border-2 border-[#dfe7ee] bg-[#f5f8fb] px-3 py-2.5 font-mono text-xs text-[#5d7182]" title={url}>{url}</div>
          <button type="button" onClick={handleCopy}
            className="btn-chunky shrink-0 px-4 py-2.5 text-sm font-extrabold text-white" style={{ background: copied ? "#138a5e" : "#22b07d" }}>
            {copied ? "\u2713 Copied" : "Copy Moodle link"}
          </button>
        </div>
      ) : (
        <p className="w-full rounded-xl bg-[#f5f8fb] px-3 py-3 text-center text-sm font-bold text-[#8aa0b0]">Solo is turned off for this quiz</p>
      )}
    </ModeCard>
  )
}

function ModeCard({ emoji, title, tag, text, accent, tint, muted, children }: {
  emoji: string; title: string; tag: string; text: string; accent: string; tint: string; muted?: boolean; children: React.ReactNode
}) {
  const [play, setPlay] = useState(0)
  return (
    <div onPointerEnter={() => setPlay(n => n + 1)}
      className={clsx("group flex flex-col gap-3 rounded-[20px] border-2 bg-white p-4 shadow-[0_2px_0_#dfe7ee] transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-[0_14px_30px_-18px_rgba(12,34,51,.45)]", muted && "opacity-70")}
      style={{ borderColor: `${accent}33` }}>
      <div className="flex items-center gap-3">
        <span className="grid size-12 shrink-0 place-items-center rounded-2xl" style={{ background: tint }}>
          <NotoEmoji emoji={emoji} size={30} play={play} hoverPlay={false} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[17px] leading-tight font-black text-[#0c2233]">{title}</p>
          <span className="mt-0.5 inline-block rounded-full px-2 py-0.5 text-[11px] font-extrabold tracking-wide uppercase" style={{ background: tint, color: accent }}>{tag}</span>
        </div>
      </div>
      <p className="flex-1 text-[13.5px] leading-snug font-medium text-[#5d7182]">{text}</p>
      {children}
    </div>
  )
}

export default SelectQuizz
