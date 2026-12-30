"use client"

import StatusPanel from "@rahoot/web/components/StatusPanel"
import { useParams, useRouter, useSearchParams} from "next/navigation"
import { useEffect, useState } from "react"
import { drawSize } from "@rahoot/common/utils/questionDraw"
import toast from "react-hot-toast"
import { useSocket } from "@rahoot/web/contexts/socketProvider"
import clsx from "clsx"
import { AccuracyBar } from "@rahoot/web/components/manager/charts"
import { ChartCard, DataTable, DataTableHeader, DataTableRow, KpiCard } from "@rahoot/web/components/manager/ui"

const answerColors = ["bg-answer-red", "bg-answer-blue", "bg-answer-yellow", "bg-answer-green"]

const AccBadge = ({ v }: { v: number }) => (
  <span className={clsx("inline-flex rounded-md px-2.5 py-0.5 text-xs font-semibold",
    v >= 70 ? "bg-green-100 text-green-800" : v >= 50 ? "bg-blue-100 text-blue-800" :
    v >= 35 ? "bg-amber-100 text-amber-800" : "bg-red-100 text-red-800")}>{v}%</span>
)

const ScoreRing = ({ correct, total, size = 44 }: { correct: number; total: number; size?: number }) => {
  const pct = total > 0 ? correct / total : 0
  const r = (size - 8) / 2
  const circ = 2 * Math.PI * r
  const filled = pct * circ
  const color = pct >= 0.7 ? "#22c55e" : pct >= 0.4 ? "#f59e0b" : "#ef4444"
  return (
    <div className="relative shrink-0 flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} style={{ transform: "rotate(-90deg)", position: "absolute" }}>
        <circle cx={size/2} cy={size/2} r={r} fill="none" stroke="#e5e7eb" strokeWidth="5" />
        <circle cx={size/2} cy={size/2} r={r} fill="none" stroke={color} strokeWidth="5"
          strokeDasharray={filled + " " + (circ - filled)} strokeLinecap="butt" />
      </svg>
      <span className="text-[10px] font-bold leading-none" style={{ color }}>{correct}/{total}</span>
    </div>
  )
}

// ─── Excel Export ──────────────────────────────────────────────────────────────
async function exportToExcel(quiz: any, processedPlayers: any[], questionStats: any[], perPerson: number) {
  const XLSX = await import("xlsx")
  const wb = XLSX.utils.book_new()
  const totalQ = quiz.questions?.length || 0

  // Sheet 1: Summary
  const summaryRows = [
    ["Quiz Report", quiz.subject],
    ["Author", quiz.createdBy || "—"],
    ["Date", quiz.lastPlayedAt || quiz.createdAt || "—"],
    ["Players", processedPlayers.length],
    ...(perPerson ? [["Questions each", perPerson], ["Questions in the quiz", totalQ]] : [["Questions", totalQ]]),
    [],
    ["Rank", "Player", "Real Name", "AD Account", "Score", "Accuracy %", "Correct", "Wrong", "Unanswered"],
    ...processedPlayers.map((p: any, i: number) => [
      i + 1, p.username || p.name, p.displayName || p.realName || "—", p.account || "—", p.points || 0,
      p.accuracy, p.correctCount, Math.max(0, (p.totalCount ?? totalQ) - (p.correctCount || 0) - (p.unanswered || 0)), p.unanswered,
    ]),
  ]
  const ws1 = XLSX.utils.aoa_to_sheet(summaryRows)
  ws1["!cols"] = [{ wch: 6 }, { wch: 22 }, { wch: 22 }, { wch: 18 }, { wch: 10 }, { wch: 12 }, { wch: 10 }, { wch: 10 }, { wch: 12 }]
  XLSX.utils.book_append_sheet(wb, ws1, "Leaderboard")

  // Sheet 2: Questions
  const qRows = [
    ["#", "Question", "Correct Answer", "Accuracy %", "Answered", "Correct", "Wrong"],
    ...questionStats.map((q: any, i: number) => [
      i + 1, q.question, q.answers?.[q.solution] || "-",
      q.askedCount ? q.accuracy : "Not asked", q.ansCount, q.corrCount, q.ansCount - q.corrCount,
    ]),
  ]
  const ws2 = XLSX.utils.aoa_to_sheet(qRows)
  ws2["!cols"] = [{ wch: 4 }, { wch: 45 }, { wch: 25 }, { wch: 12 }, { wch: 10 }, { wch: 10 }, { wch: 10 }]
  XLSX.utils.book_append_sheet(wb, ws2, "Questions")

  // Sheet 3: Player × Question matrix
  const matrixHeader = ["Player", "AD Account", "Score", ...questionStats.map((_: any, i: number) => `Q${i + 1}`)]
  const matrixRows = processedPlayers.map((p: any) => [
    p.displayName || p.username || p.name, p.account || "—", p.points || 0,
    ...(p.answers || []).map((a: any) => { if (a?.notAsked) return ""; const sa = a?.selectedAnswer; const noAns = sa === undefined || sa === null || sa === -1 || sa === "Not answered" || sa === "Não respondeu" || sa === "Nao respondeu"; return a?.isCorrect ? "✓" : noAns ? "—" : "✗" }),
  ])
  const ws3 = XLSX.utils.aoa_to_sheet([matrixHeader, ...matrixRows])
  ws3["!cols"] = [{ wch: 22 }, { wch: 18 }, { wch: 8 }, ...questionStats.map(() => ({ wch: 5 }))]
  XLSX.utils.book_append_sheet(wb, ws3, "Answer Matrix")

  XLSX.writeFile(wb, `report_${quiz.subject.replace(/[^a-z0-9]/gi, "_")}.xlsx`)
}

// ─── PDF Export ────────────────────────────────────────────────────────────────
async function exportToPDF(quiz: any, processedPlayers: any[], questionStats: any[], globalAcc: number, avgScore: number, perPerson: number) {
  const { jsPDF } = await import("jspdf")
  const { default: autoTable } = await import("jspdf-autotable")
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: false })
  // Helper: strip non-latin1 chars so Helvetica renders cleanly
  const pdf = (s: any) => String(s ?? "").replace(/[^\x00-ÿ]/g, (c) => {
    const map: Record<string, string> = { "—": "-", "–": "-", "‘": "'", "’": "'", "“": '"', "”": '"', "…": "...", "·": "·" }
    return map[c] ?? ""
  })
  const primaryColor: [number, number, number] = [0, 158, 223]
  const gray: [number, number, number] = [100, 100, 100]
  const pageW = doc.internal.pageSize.getWidth()

  // Cover header
  doc.setFillColor(...primaryColor)
  doc.rect(0, 0, pageW, 42, "F")
  doc.setTextColor(255, 255, 255)
  doc.setFontSize(9); doc.text("QUIZ REPORT", 14, 14)
  doc.setFontSize(18); doc.setFont("helvetica", "bold")
  doc.text(pdf(quiz.subject), 14, 25, { maxWidth: pageW - 28 })
  doc.setFontSize(9); doc.setFont("helvetica", "normal")
  doc.text(pdf(`${quiz.createdBy || ""}  ·  ${quiz.lastPlayedAt || quiz.createdAt || ""}`), 14, 36)

  // KPI row
  const kpis = [
    { label: "Players", value: String(processedPlayers.length) },
    { label: perPerson ? "Questions each" : "Questions", value: String(perPerson || quiz.questions?.length || 0) },
    { label: "Avg Score", value: String(avgScore) },
    { label: "Accuracy", value: `${globalAcc}%` },
  ]
  const kpiW = (pageW - 28) / kpis.length
  kpis.forEach((k, i) => {
    const x = 14 + i * kpiW
    doc.setFillColor(248, 249, 250); doc.roundedRect(x, 48, kpiW - 3, 18, 3, 3, "F")
    doc.setTextColor(...primaryColor); doc.setFontSize(14); doc.setFont("helvetica", "bold")
    doc.text(k.value, x + (kpiW - 3) / 2, 59, { align: "center" })
    doc.setTextColor(...gray); doc.setFontSize(7); doc.setFont("helvetica", "normal")
    doc.text(k.label, x + (kpiW - 3) / 2, 64, { align: "center" })
  })

  doc.setTextColor(30, 30, 30)
  doc.setFontSize(11); doc.setFont("helvetica", "bold")
  doc.text("Leaderboard", 14, 78)

  autoTable(doc, {
    startY: 81,
    head: [["Rank", "Player", "Score", "Accuracy", "Correct", "Unanswered"]],
    body: processedPlayers.map((p: any, i: number) => [
      i + 1, p.displayName || p.username || p.name, p.points || 0, `${p.accuracy}%`, p.correctCount, p.unanswered,
    ]),
    headStyles: { fillColor: primaryColor, fontSize: 8, fontStyle: "bold" },
    bodyStyles: { fontSize: 8 },
    alternateRowStyles: { fillColor: [248, 249, 250] },
    columnStyles: { 0: { cellWidth: 12, halign: "center" }, 2: { halign: "right" }, 3: { halign: "center" }, 4: { halign: "center" }, 5: { halign: "center" } },
    margin: { left: 14, right: 14 },
    didParseCell: (data: any) => {
      if (data.section === "body" && data.column.index === 0) {
        const rank = Number(data.cell.raw)
        if (rank === 1) data.cell.styles.textColor = [180, 140, 0]
        else if (rank === 2) data.cell.styles.textColor = [100, 100, 100]
        else if (rank === 3) data.cell.styles.textColor = [150, 80, 20]
      }
    }
  } as any)

  // Questions page
  doc.addPage()
  doc.setFillColor(...primaryColor); doc.rect(0, 0, pageW, 20, "F")
  doc.setTextColor(255, 255, 255); doc.setFontSize(12); doc.setFont("helvetica", "bold")
  doc.text("Question Breakdown", 14, 13)

  autoTable(doc, {
    startY: 26,
    head: [["#", "Question", "Correct Answer", "Accuracy", "Answered"]],
    body: questionStats.map((q: any, i: number) => [
      i + 1, q.question, q.answers?.[q.solution] || "—", q.askedCount ? `${q.accuracy}%` : "Not asked", `${q.ansCount}/${q.askedCount}`,
    ]),
    headStyles: { fillColor: primaryColor, fontSize: 8, fontStyle: "bold" },
    bodyStyles: { fontSize: 7 },
    alternateRowStyles: { fillColor: [248, 249, 250] },
    columnStyles: { 0: { cellWidth: 8, halign: "center" }, 1: { cellWidth: 80 }, 2: { cellWidth: 55 }, 3: { cellWidth: 18, halign: "center" }, 4: { cellWidth: 20, halign: "center" } },
    margin: { left: 14, right: 14 },
    didParseCell: (data: any) => {
      if (data.section === "body" && data.column.index === 3) {
        const acc = parseInt(data.cell.raw)
        if (Number.isNaN(acc)) return // "Not asked"
        if (acc >= 70) data.cell.styles.textColor = [22, 163, 74]
        else if (acc >= 40) data.cell.styles.textColor = [180, 140, 0]
        else data.cell.styles.textColor = [220, 38, 38]
      }
    }
  } as any)

  await doc.save(`report_${quiz.subject.replace(/[^a-z0-9]/gi, "_")}.pdf`, { returnPromise: true })
}

// ─── Main component ────────────────────────────────────────────────────────────
export default function ReportDashboard() {
  const params = useParams()
  const router = useRouter()
  const { socket } = useSocket()

  const [quiz, setQuiz] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [activeTab, setActiveTab] = useState<"summary" | "players" | "questions" | "feedback">("summary")
  const [feedbackStats, setFeedbackStats] = useState<any>(null)
  const [selectedPlayer, setSelectedPlayer] = useState<any>(null)
  const [selectedQuestion, setSelectedQuestion] = useState<any>(null)
  const [showPodium, setShowPodium] = useState(false)
  const [exporting, setExporting] = useState<"" | "excel" | "pdf">("")
  const [authError, setAuthError] = useState(false)
  // Qual turma esta sendo vista. Vazio = a mais recente, que e o que o
  // arquivo do quiz guarda e o que a tela sempre mostrou.
  //
  // Comeca pelo que vier na URL: o painel de solo linka para ca com
  // ?session=solo:all, e sem isto a pagina abria na sessao mais recente ao
  // vivo — o clique levava ao lugar certo e mostrava a coisa errada.
  const query = useSearchParams()
  const [sessao, setSessao] = useState<string>(query?.get("session") || "")

  const handleBack = () => router.back()

  useEffect(() => {
    const managerPassword = sessionStorage.getItem("manager_auth_token")
    if (!managerPassword) {
      setAuthError(true)
      setLoading(false)
      return
    }

    fetch(`/api/report/${params.quizId}?t=${Date.now()}${sessao ? `&session=${sessao}` : ""}`, {
      headers: { "x-manager-password": managerPassword },
    })
      .then(async (res) => {
        if (res.status === 401 || res.status === 403) throw new Error("MANAGER_AUTH")
        if (!res.ok) throw new Error("Failed")
        return res.json()
      })
      .then((data) => { setQuiz(data); setLoading(false) })
      .catch((error) => {
        if (error instanceof Error && error.message === "MANAGER_AUTH") {
          sessionStorage.removeItem("manager_auth_token")
          setAuthError(true)
        }
        setLoading(false)
      })
  }, [params.quizId, sessao])

  useEffect(() => {
    if (!quiz || !params.quizId || !socket) return
    const handler = (data: any) => setFeedbackStats(data)
    ;(socket as any).on("manager:feedbackStats", handler)
    ;(socket as any).emit("manager:getFeedbackStats", { quizId: String(params.quizId) })
    return () => { ;(socket as any).off("manager:feedbackStats", handler) }
  }, [quiz, params.quizId, socket])

  if (authError) {
    return (
      <div className="bg-gradient-angel grid min-h-screen place-items-center px-4">
        <StatusPanel
          kind="error"
          tone="dark"
          emoji="🔑"
          headingAs="h1"
          title="Manager access required"
          description="Sign in with the Rahoot manager password to view all Solo Mode results."
          className="max-w-lg"
        >
          <a
            href={`/manager?soloQuiz=${encodeURIComponent(String(params.quizId || ""))}`}
            className="btn-chunky inline-block bg-accent px-6 py-3 text-sm font-bold text-ink"
          >
            Open manager access
          </a>
        </StatusPanel>
      </div>
    )
  }

  if (loading || !quiz) {
    return (
      <div className="bg-gradient-angel grid min-h-screen place-items-center px-4">
        <StatusPanel
          kind={loading ? "loading" : "error"}
          tone="dark"
          headingAs="h1"
          title={loading ? "Loading report…" : "Report not found"}
          description={loading ? undefined : "Check the quiz link or choose a different report."}
        >
          <button onClick={handleBack} className="btn-chunky bg-white/15 px-6 py-3 text-sm font-bold text-white">Back</button>
        </StatusPanel>
      </div>
    )
  }

  const stats = quiz.lastSessionStats || []
  const totalPlayers = stats.length
  const totalQuestions = quiz.questions?.length || 0
  // A live game asks the whole quiz, also when solo gives each person a part.
  const perPerson = String(quiz.selectedSession || "").startsWith("solo") ? drawSize(quiz) : 0
  // Visao "media por pessoa": cada linha ja traz os agregados prontos da API
  // (accuracy/correctCount/unanswered) e NAO tem detalhe por pergunta. Alguns
  // paineis por pergunta trocam de conteudo por causa disso.
  const isAvg = quiz.selectedSession === "solo:avg"
  const wholeTimeSec = quiz.questions?.reduce((a: number, q: any) => a + (q.time || 0) + (q.cooldown || 0), 0) || 0
  const totalTimeSec = perPerson ? Math.round(wholeTimeSec * perPerson / totalQuestions) : wholeTimeSec
  const timeFormatted = totalTimeSec >= 60 ? `${Math.ceil(totalTimeSec / 60)} min` : `${totalTimeSec} sec`

  let totalAns = 0, correctAns = 0
  stats.forEach((p: any) => {
    // A personal test brings its own totals: they also count questions that were
    // removed from the quiz since.
    if (p.totalCount == null && Array.isArray(p.answers) && p.answers.length) {
      p.answers.forEach((a: any) => { totalAns++; if (a.isCorrect) correctAns++ })
    } else if (p.correctCount != null) {
      // Linha agregada (media por pessoa): sem detalhe por pergunta, mas a
      // media de acertos ainda entra na acuracia global.
      totalAns += p.totalCount ?? totalQuestions
      correctAns += p.correctCount
    }
  })
  const globalAcc = totalAns > 0 ? Math.round((correctAns / totalAns) * 100) : 0

  const resolveAnswerIndex = (a: any, q: any): number => {
    if (!a) return -1
    if (a.selectedAnswer === undefined || a.selectedAnswer === null) return -1
    if (a.selectedAnswer === "Not answered" || a.selectedAnswer === "Não respondeu" || a.selectedAnswer === "Nao respondeu") return -1
    const raw = a.selectedAnswer
    if (typeof raw === "number") return raw
    const n = Number(raw)
    if (!isNaN(n) && String(n) === String(raw)) return n
    if (Array.isArray(q?.answers)) {
      const idx = q.answers.findIndex((opt: string) => opt === raw)
      if (idx >= 0) return idx
    }
    return -2
  }
  const resolveAnswerText = (a: any, q: any): string => {
    if (a?.selectedAnswerText) return String(a.selectedAnswerText)
    const idx = resolveAnswerIndex(a, q)
    if (idx >= 0 && Array.isArray(q?.answers) && q.answers[idx] !== undefined) return String(q.answers[idx])
    if (idx === -2 && a?.selectedAnswer) return String(a.selectedAnswer)
    return ""
  }
  const isRealAnswer = (a: any, q?: any) => a && resolveAnswerIndex(a, q || { answers: [] }) !== -1
  const processedPlayers = stats.map((p: any) => {
    let c = 0, answered = 0
    ;(p.answers || []).forEach((a: any, i: number) => {
      const q = quiz.questions?.[i]
      if (isRealAnswer(a, q)) { answered++; if (a.isCorrect) c++ }
    })
    return {
      ...p,
      // Linhas de media ja vem com os agregados prontos da API; as demais sao
      // calculadas a partir das respostas por pergunta.
      accuracy: p.accuracy != null ? p.accuracy : (answered > 0 ? Math.round((c / answered) * 100) : 0),
      correctCount: p.correctCount != null ? p.correctCount : c,
      unanswered: p.unanswered != null ? p.unanswered : totalQuestions - answered,
    }
  }).sort((a: any, b: any) => (b.points || 0) - (a.points || 0))

  const needHelp = processedPlayers.filter((p: any) => p.accuracy < 40)
  const didntFinish = processedPlayers.filter((p: any) => p.unanswered > 0)

  const questionStats = (quiz.questions || []).map((q: any, idx: number) => {
    let ansCount = 0, corrCount = 0, askedCount = 0
    const chosen: Record<number, number> = {}
    const playerResponses: any[] = []
    stats.forEach((p: any) => {
      const pAns = p.answers?.[idx]
      // A personal test: this question was not in this person's draw.
      if (pAns?.notAsked) return
      askedCount++
      const sel = resolveAnswerIndex(pAns, q)
      if (sel >= 0) {
        ansCount++
        if (pAns.isCorrect) corrCount++
        chosen[sel] = (chosen[sel] || 0) + 1
        playerResponses.push({ username: p.username || p.name || "?", realName: p.realName || "", displayName: p.displayName || p.realName || "", selected: sel, isCorrect: pAns.isCorrect, points: p.points || 0 })
      } else {
        playerResponses.push({ username: p.username || p.name || "?", realName: p.realName || "", displayName: p.displayName || p.realName || "", selected: -1, isCorrect: false, points: p.points || 0 })
      }
    })
    return { ...q, index: idx, askedCount, ansCount, corrCount, chosenOptions: chosen, accuracy: ansCount > 0 ? Math.round((corrCount / ansCount) * 100) : 0, playerResponses }
  })

  // Na visao media nao ha estatistica por pergunta (as linhas nao tem
  // respostas), entao nada de "questoes dificeis" nem quiz de reforco a partir
  // de dados vazios — isso vive na visao "por tentativa".
  const difficultQuestions = isAvg ? [] : questionStats.filter((q: any) => q.askedCount > 0 && q.accuracy < 35)
  const avgScore = Math.round(processedPlayers.reduce((a: number, p: any) => a + (p.points || 0), 0) / (totalPlayers || 1))
  const accColor = globalAcc >= 70 ? "border-green-500" : globalAcc >= 40 ? "border-amber-400" : "border-red-500"
  const accTextColor = globalAcc >= 70 ? "text-green-600" : globalAcc >= 40 ? "text-amber-600" : "text-red-600"

  const handleCreateReinforce = () => {
    const newQuiz = { id: "reinforce-" + Date.now() + ".json", subject: `Reinforcement: ${quiz.subject}`, createdBy: quiz.createdBy, createdAt: new Date().toLocaleDateString(), questions: difficultQuestions.map((q: any) => ({ question: q.question, answers: q.answers, solution: q.solution, time: q.time, cooldown: q.cooldown })) }
    ;(socket as any)?.emit("manager:createQuiz", newQuiz)
    toast.success("Reinforcement quiz created!")
    setTimeout(() => router.back(), 1500)
  }

  const handleFeedbackExport = async () => {
    if (!feedbackStats) return
    const XLSX = await import("xlsx")
    const rows: any[][] = [
      ["Rating Distribution"],
      ["Stars", "Count", "Percent"],
      ...(feedbackStats.distribution || []).map((d: any) => [
        d.rating,
        d.count,
        feedbackStats.total > 0 ? ((d.count / feedbackStats.total) * 100).toFixed(1) + "%" : "0%",
      ]),
      [],
      ["Summary"],
      ["Average Rating", feedbackStats.avgRating],
      ["Total Responses", feedbackStats.total],
      ["Submitted", feedbackStats.total - feedbackStats.autoFilled],
      ["Auto-filled (5 stars)", feedbackStats.autoFilled],
    ]
    const wb = XLSX.utils.book_new()
    const ws = XLSX.utils.aoa_to_sheet(rows)
    ws["!cols"] = [{ wch: 20 }, { wch: 10 }, { wch: 12 }]
    XLSX.utils.book_append_sheet(wb, ws, "Feedback")
    XLSX.writeFile(wb, `feedback_${(quiz.subject || "quiz").replace(/[^a-z0-9]/gi, "_")}.xlsx`)
  }

  const handleExcelExport = async () => {
    setExporting("excel")
    try { await exportToExcel(quiz, processedPlayers, questionStats, perPerson); toast.success("Excel exported!") }
    catch (e) { toast.error("Export failed") }
    setExporting("")
  }

  const handlePDFExport = async () => {
    setExporting("pdf")
    try { await exportToPDF(quiz, processedPlayers, questionStats, globalAcc, avgScore, perPerson); toast.success("PDF exported!") }
    catch (e) { toast.error("Export failed"); console.error(e) }
    setExporting("")
  }

  const tabs = [
    { id: "summary" as const, label: "Summary" },
    { id: "players" as const, label: `Players (${totalPlayers})` },
    { id: "questions" as const, label: `Questions (${totalQuestions})` },
    { id: "feedback" as const, label: `Feedback${feedbackStats ? ` (${feedbackStats.total})` : ""}` },
  ]

  return (
    <div className="min-h-screen bg-[#f5f8fb] font-sans text-gray-800 pb-12">
      {/* HEADER */}
      <header className="bg-primary text-white pt-5 pb-0 px-4 md:px-10">
        <div className="max-w-6xl mx-auto">
          <div className="flex justify-between items-start mb-5 gap-4 flex-wrap">
            <div>
              <button onClick={handleBack} className="btn-chunky mb-3 rounded-lg bg-white/12 px-4 py-1.5 text-xs font-semibold text-white hover:bg-white/20">Back</button>
              <p className="text-[11px] font-semibold tracking-[2px] uppercase text-white/40 mb-0.5">Report</p>
              <h1 className="text-2xl md:text-3xl font-black">{quiz.subject}</h1>
              <p className="text-sm text-white/50 mt-1">{quiz.createdBy || "System"} · {quiz.lastPlayedAt || quiz.createdAt}</p>
            </div>
            <div className="flex flex-wrap gap-2 items-start">
              <button
                onClick={handleExcelExport}
                disabled={!!exporting}
                className="btn-chunky flex items-center gap-1.5 rounded-lg bg-white/15 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/25 disabled:opacity-60"
              >
                {exporting === "excel" ? "Exporting…" : "⬇ Excel"}
              </button>
              <button
                onClick={handlePDFExport}
                disabled={!!exporting}
                className="btn-chunky flex items-center gap-1.5 rounded-lg bg-white/15 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/25 disabled:opacity-60"
              >
                {exporting === "pdf" ? "Exporting…" : "⬇ PDF"}
              </button>
              {/* Turmas anteriores. So aparece quando ha mais de uma — para um
                  quiz jogado uma vez, um seletor com uma opcao so seria ruido. */}
              {/* Turmas anteriores e pratica solo.
                  So aparece com mais de uma opcao — num quiz jogado uma vez
                  seria um seletor de uma escolha so. */}
              {Array.isArray(quiz.sessions) && quiz.sessions.length > 1 && (() => {
                // A entrada de solo, quando existe, vem primeiro da API. As
                // sessoes ao vivo sao numeradas em ordem cronologica: #1 e a
                // primeira turma que jogou este quiz.
                const aoVivo = quiz.sessions.filter((x: any) => x.kind !== "solo" && x.kind !== "solo_avg")
                const numeroDe = (s: any) => aoVivo.length - aoVivo.indexOf(s)
                const rotulo = (s: any) =>
                  s.kind === "solo_avg"
                    ? `Average per person · ${s.players} ${s.players === 1 ? "person" : "people"}`
                    : s.kind === "solo"
                    ? `Solo · all attempts · ${s.players} attempt${s.players === 1 ? "" : "s"}`
                    : `#${numeroDe(s)} · ${new Date(s.startedAt).toLocaleString("pt-BR", {
                        day: "2-digit", month: "2-digit", year: "numeric",
                        hour: "2-digit", minute: "2-digit",
                      })} · ${s.players} player${s.players === 1 ? "" : "s"}`
                return (
                  <select
                    value={sessao || quiz.selectedSession || ""}
                    onChange={(e) => setSessao(e.target.value)}
                    title="Choose a session"
                    className="input-chunky min-h-10 border-white/30 bg-white/15 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/25"
                  >
                    <option value="" className="text-gray-800">Latest session</option>
                    {quiz.sessions.map((s: any) => (
                      <option key={s.id} value={s.id} className="text-gray-800">{rotulo(s)}</option>
                    ))}
                  </select>
                )
              })()}
              <button onClick={() => window.print()} className="btn-chunky rounded-lg bg-white/12 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20">Print</button>
              {/* Levava a `router.back()` — voltava no historico do navegador, que
                  quase sempre e a lista de quizzes, sem nada selecionado. O
                  rotulo prometia jogar de novo e entregava "voltar". Agora leva
                  ao painel com ESTE quiz ja escolhido; quem confirma o inicio da
                  sessao continua sendo a pessoa, porque abrir sala por link seria
                  fácil demais de disparar sem querer. */}
              <button
                onClick={() => router.push(`/manager?quiz=${encodeURIComponent(String(params.quizId))}`)}
                className="btn-chunky rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-gray-800"
              >Play again</button>
            </div>
          </div>
          <div className="flex gap-1">
            {tabs.map((tab) => (
              <button key={tab.id} onClick={() => setActiveTab(tab.id)}
                className={clsx("rounded-t-lg px-4 py-2 text-sm font-semibold transition-colors", activeTab === tab.id ? "bg-[#f5f8fb] text-gray-800" : "bg-white/10 text-white/70 hover:bg-white/15")}>
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </header>

      <div className="max-w-6xl mx-auto px-4 md:px-10 mt-6">

        {/* SUMMARY TAB */}
        {activeTab === "summary" && (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-1 lg:grid-cols-[minmax(310px,1fr)_2fr] gap-4">
              <div className="flex items-center gap-5 rounded-[14px] border border-[#dfe7ee] bg-white p-5">
                <div className={clsx("flex h-28 w-28 items-center justify-center rounded-full border-[10px] shrink-0", accColor)}>
                  <div className="text-center">
                    <div className={clsx("text-3xl font-semibold", accTextColor)}>{globalAcc}%</div>
                    <div className="text-[11px] text-gray-400">Correct</div>
                  </div>
                </div>
                <div>
                  <h2 className="text-xl font-semibold text-gray-800 mb-1">{globalAcc >= 70 ? "Well played!" : globalAcc >= 40 ? "Getting there" : "Needs improvement"}</h2>
                  <p className="text-sm text-gray-400 mb-3">Play again to improve scores or challenge new players.</p>
                  <div className="flex gap-2 flex-wrap">
                    <button onClick={() => setShowPodium(true)} className="btn-chunky rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-white">View Podium</button>
                    <button onClick={handleExcelExport} disabled={!!exporting} className="btn-chunky rounded-lg bg-gray-100 px-4 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-200 disabled:opacity-60">⬇ Excel</button>
                    <button onClick={handlePDFExport} disabled={!!exporting} className="btn-chunky rounded-lg bg-gray-100 px-4 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-200 disabled:opacity-60">⬇ PDF</button>
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
                <KpiCard label="Players" value={totalPlayers} />
                <KpiCard label={perPerson ? "Questions each, from " + totalQuestions : "Questions"} value={perPerson || totalQuestions} />
                <KpiCard label="Duration" value={timeFormatted} />
                <KpiCard label="Avg score" value={avgScore} />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <ChartCard title="Question accuracy breakdown">
                {isAvg && (
                  <p className="text-xs text-[#5d7182]">Per-question stats aren&apos;t shown in the average view — switch to <span className="font-medium">Solo · all attempts</span> in the session selector.</p>
                )}
                {!isAvg && questionStats.map((q: any, i: number) => (
                  <button key={i} type="button" className="btn-chunky grid w-full grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1.5 rounded-lg px-2 py-2 text-left hover:bg-[#e6f5fc] focus-visible:outline-primary" onClick={() => setSelectedQuestion(q)}>
                    <span className="truncate text-xs font-bold text-[#0c2233]" title={q.question}>Q{i + 1} · {q.question}</span>
                    <span className={clsx("text-xs font-extrabold tabular-nums", !q.askedCount ? "text-gray-500" : q.accuracy < 50 ? "text-[#e21b3c]" : "text-[#007ab8]")}>{q.askedCount ? `${q.accuracy}%` : "Not asked yet"}</span>
                    <AccuracyBar value={q.accuracy} detail={`${q.corrCount} correct · ${q.ansCount - q.corrCount} incorrect`} />
                    <span className="text-right text-[10px] text-[#5d7182] tabular-nums">{q.corrCount}/{q.ansCount}</span>
                  </button>
                ))}
              </ChartCard>
              <ChartCard title="Top 5 players">
                <DataTable>
                  <DataTableHeader className="flex gap-3 px-3">
                    <span className="w-7 text-center">#</span>
                    <span className="flex-1">Player</span>
                    <span>Score</span>
                    <span className="w-12 text-center">Acc.</span>
                  </DataTableHeader>
                  {processedPlayers.slice(0, 5).map((p: any, i: number) => (
                    <DataTableRow key={i} className="px-3">
                      <button type="button" className="flex min-h-12 w-full items-center gap-3 text-left focus-visible:outline-primary" onClick={() => setSelectedPlayer(p)}>
                        <span className={clsx("grid size-7 shrink-0 place-items-center rounded-full text-xs font-extrabold", i === 0 ? "bg-[#fff4b5] text-[#765300]" : "bg-[#f5f8fb] text-[#5d7182]")}>{i + 1}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-bold text-[#0c2233]">{p.displayName || p.username || p.name}</span>
                          {!p.displayName && p.realName && p.realName !== (p.username || p.name) && <span className="block truncate text-[10px] text-[#5d7182]">{p.realName}</span>}
                        </span>
                        <span className="text-sm font-semibold text-[#0c2233]">{p.points || 0}</span>
                        <span className="w-12 text-center"><AccBadge v={p.accuracy} /></span>
                      </button>
                    </DataTableRow>
                  ))}
                </DataTable>
              </ChartCard>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="rounded-xl bg-white p-4" style={{ borderLeft: "3px solid #e21b3c" }}>
                <h3 className="text-sm font-semibold text-red-600 mb-2">Difficult questions ({difficultQuestions.length})</h3>
                {isAvg ? <p className="text-xs text-gray-400">Only in the per-attempt view.</p> :
                  difficultQuestions.length === 0 ? <p className="text-xs text-gray-400">All questions had good accuracy!</p> :
                  difficultQuestions.slice(0, 3).map((q: any, i: number) => (
                    <div key={i} className="mb-2 cursor-pointer hover:bg-gray-50 rounded p-1" onClick={() => setSelectedQuestion(q)}>
                      <div className="text-xs text-gray-400">Q{q.index + 1}</div>
                      <div className="text-sm text-gray-700 truncate">{q.question}</div>
                      <AccBadge v={q.accuracy} />
                    </div>
                  ))}
                {difficultQuestions.length > 0 && (
                  <button onClick={handleCreateReinforce} className="mt-2 w-full btn-chunky rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-white">
                    Create reinforcement quiz ({difficultQuestions.length})
                  </button>
                )}
              </div>
              <div className="rounded-xl bg-white p-4" style={{ borderLeft: "3px solid #ffa602" }}>
                <h3 className="text-sm font-semibold text-amber-700 mb-2">Need help ({needHelp.length})</h3>
                {needHelp.length === 0 ? <p className="text-xs text-gray-400">No players below 40% accuracy.</p> :
                  needHelp.slice(0, 4).map((p: any, i: number) => (
                    <div key={i} className="mb-1 flex items-center justify-between cursor-pointer hover:bg-gray-50 rounded p-1" onClick={() => setSelectedPlayer(p)}>
                      <span className="text-sm text-gray-700 truncate">{p.displayName || p.username || p.name}</span>
                      <AccBadge v={p.accuracy} />
                    </div>
                  ))}
              </div>
              <div className="rounded-xl bg-white p-4" style={{ borderLeft: "3px solid #009edf" }}>
                <h3 className="text-sm font-semibold text-primary mb-2">Didn&apos;t finish ({didntFinish.length})</h3>
                {didntFinish.length === 0 ? <p className="text-xs text-gray-400">Everyone finished!</p> :
                  didntFinish.slice(0, 4).map((p: any, i: number) => (
                    <div key={i} className="mb-1 flex items-center justify-between cursor-pointer hover:bg-gray-50 rounded p-1" onClick={() => setSelectedPlayer(p)}>
                      <span className="text-sm text-gray-700 truncate">{p.displayName || p.username || p.name}</span>
                      <span className="text-xs text-gray-400">{p.unanswered} unanswered</span>
                    </div>
                  ))}
              </div>
            </div>
          </div>
        )}

        {/* PLAYERS TAB */}
        {activeTab === "players" && (
          <DataTable>
            <DataTableHeader className="flex gap-3 px-4">
              <div className="w-10 text-center">Rank</div>
              <div className="flex-1">Player</div>
              <div className="w-28 text-center">Correct / Total</div>
              <div className="w-16 text-center">Unanswered</div>
              <div className="w-20 text-right pr-2">Score</div>
            </DataTableHeader>
            {processedPlayers.map((p: any, i: number) => (
              <DataTableRow key={i} className="px-4">
                <button type="button" onClick={() => setSelectedPlayer(p)} className="flex min-h-12 w-full items-center gap-3 text-left focus-visible:outline-primary">
                  <div className={clsx("w-10 text-center text-sm font-semibold", i === 0 ? "text-amber-500" : i === 1 ? "text-gray-400" : i === 2 ? "text-amber-700" : "text-gray-400")}>{i + 1}</div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-gray-700">{p.displayName || p.username || p.name}</div>
                    {!p.displayName && p.realName && p.realName !== (p.username || p.name) && <div className="text-[10px] text-gray-400">{p.realName}</div>}
                  </div>
                  <div className="w-28 flex items-center justify-center gap-1.5">
                    <ScoreRing correct={p.correctCount} total={p.totalCount ?? totalQuestions} />
                    <AccBadge v={p.accuracy} />
                  </div>
                  <div className="w-16 text-center text-sm text-gray-400">{p.unanswered > 0 ? p.unanswered : "—"}</div>
                  <div className="w-20 text-right pr-2 text-sm font-semibold text-gray-700">{p.points || 0}</div>
                </button>
              </DataTableRow>
            ))}
          </DataTable>
        )}

        {/* QUESTIONS TAB */}
        {activeTab === "questions" && (
          <div className="flex flex-col gap-3">
            {isAvg && (
              <div className="rounded-xl bg-white p-6 text-center">
                <p className="text-sm text-gray-600">Per-question breakdown isn&apos;t shown for the <span className="font-semibold">average</span> view.</p>
                <p className="mt-1 text-xs text-gray-400">An average doesn&apos;t map to individual questions — switch to <span className="font-semibold">Solo · all attempts</span> in the session selector to see them.</p>
              </div>
            )}
            {!isAvg && questionStats.map((q: any, i: number) => (
              <div key={i} onClick={() => setSelectedQuestion(q)}
                className="rounded-xl bg-white p-4 cursor-pointer hover:bg-primary/5 transition-colors">
                <div className="flex items-center gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="text-[11px] text-gray-400 mb-0.5">Question {i + 1}</div>
                    <div className="text-sm font-medium text-gray-800">{q.question}</div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <div className="text-center"><div className="text-sm font-semibold text-gray-700">{q.ansCount}</div><div className="text-[10px] text-gray-400">Answered</div></div>
                    {q.askedCount ? <AccBadge v={q.accuracy} /> : <span className="text-xs text-gray-500">Not asked yet</span>}
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-1.5">
                  {(q.answers || []).map((ans: string, ai: number) => {
                    const count = q.chosenOptions[ai] || 0
                    const pct = q.ansCount > 0 ? Math.round((count / q.ansCount) * 100) : 0
                    const isCorrect = q.solution === ai
                    return (
                      <div key={ai} className={clsx("flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs", isCorrect ? "bg-green-50 border border-green-200" : "bg-gray-50 border border-gray-100")}>
                        <span className={clsx("font-medium flex-1 truncate", isCorrect ? "text-green-700" : "text-gray-600")}>{ans}</span>
                        <span className={clsx("font-semibold shrink-0", isCorrect ? "text-green-600" : "text-gray-400")}>{count} ({pct}%)</span>
                      </div>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* FEEDBACK TAB */}
        {activeTab === "feedback" && (
          <div className="rounded-xl bg-white p-6">
            {!feedbackStats || feedbackStats.total === 0 ? (
              <div className="flex flex-col items-center gap-3 py-10 text-gray-400">
                <svg viewBox="0 0 24 24" className="h-12 w-12 opacity-30" fill="none" stroke="currentColor" strokeWidth={1.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M11.48 3.499a.562.562 0 011.04 0l2.125 5.111a.563.563 0 00.475.345l5.518.442c.499.04.701.663.321.988l-4.204 3.602a.563.563 0 00-.182.557l1.285 5.385a.562.562 0 01-.84.61l-4.725-2.885a.563.563 0 00-.586 0L6.982 20.54a.562.562 0 01-.84-.61l1.285-5.386a.562.562 0 00-.182-.557l-4.204-3.602a.562.562 0 01.321-.988l5.518-.442a.563.563 0 00.475-.345L11.48 3.5z" />
                </svg>
                <p className="text-sm font-medium">No feedback collected yet for this quiz.</p>
                <p className="text-xs">Feedback will appear here after the next game session.</p>
              </div>
            ) : (
              <div className="flex flex-col gap-6">
                {/* Summary row */}
                <div className="flex flex-wrap gap-4">
                  <div className="flex flex-col items-center rounded-xl bg-amber-50 border border-amber-100 px-8 py-5 gap-1">
                    <span className="text-4xl font-bold text-amber-500">{feedbackStats.avgRating.toFixed(1)}</span>
                    <div className="flex gap-0.5">
                      {[1,2,3,4,5].map(s => {
                        const avg = feedbackStats.avgRating
                        const filled = avg >= s
                        const half = !filled && avg >= s - 0.5
                        return (
                          <svg key={s} viewBox="0 0 24 24" className="h-5 w-5">
                            {half && <defs><clipPath id={`hstar-${s}`}><rect x="0" y="0" width="12" height="24" /></clipPath></defs>}
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}
                              d="M11.48 3.499a.562.562 0 011.04 0l2.125 5.111a.563.563 0 00.475.345l5.518.442c.499.04.701.663.321.988l-4.204 3.602a.563.563 0 00-.182.557l1.285 5.385a.562.562 0 01-.84.61l-4.725-2.885a.563.563 0 00-.586 0L6.982 20.54a.562.562 0 01-.84-.61l1.285-5.386a.562.562 0 00-.182-.557l-4.204-3.602a.562.562 0 01.321-.988l5.518-.442a.563.563 0 00.475-.345L11.48 3.5z"
                              fill={filled ? "#f59e0b" : "none"} stroke="#f59e0b" />
                            {half && <path d="M11.48 3.499a.562.562 0 011.04 0l2.125 5.111a.563.563 0 00.475.345l5.518.442c.499.04.701.663.321.988l-4.204 3.602a.563.563 0 00-.182.557l1.285 5.385a.562.562 0 01-.84.61l-4.725-2.885a.563.563 0 00-.586 0L6.982 20.54a.562.562 0 01-.84-.61l1.285-5.386a.562.562 0 00-.182-.557l-4.204-3.602a.562.562 0 01.321-.988l5.518-.442a.563.563 0 00.475-.345L11.48 3.5z" fill="#f59e0b" stroke="none" clipPath={`url(#hstar-${s})`} />}
                          </svg>
                        )
                      })}
                    </div>
                    <span className="text-xs text-gray-400 mt-1">Average Rating</span>
                  </div>
                  <div className="flex flex-col justify-center gap-1 px-6">
                    <div className="flex items-baseline gap-1"><span className="text-2xl font-bold text-gray-700">{feedbackStats.total}</span><span className="text-sm text-gray-400">total responses</span></div>
                    <div className="text-xs text-gray-400">{feedbackStats.total - feedbackStats.autoFilled} submitted · {feedbackStats.autoFilled} auto-filled (5★)</div>
                  </div>
                </div>
                {/* Distribution bars */}
                <div className="flex flex-col gap-2">
                  <p className="text-xs font-semibold uppercase tracking-widest text-gray-400 mb-1">Rating Distribution</p>
                  {[5,4,3,2,1].map(star => {
                    const entry = feedbackStats.distribution?.find((d: any) => d.rating === star)
                    const count = entry?.count || 0
                    const pct = feedbackStats.total > 0 ? Math.round((count / feedbackStats.total) * 100) : 0
                    return (
                      <div key={star} className="flex items-center gap-3">
                        <span className="w-4 text-sm font-semibold text-gray-500 text-right">{star}</span>
                        <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="#f59e0b" stroke="#f59e0b" strokeWidth={1}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M11.48 3.499a.562.562 0 011.04 0l2.125 5.111a.563.563 0 00.475.345l5.518.442c.499.04.701.663.321.988l-4.204 3.602a.563.563 0 00-.182.557l1.285 5.385a.562.562 0 01-.84.61l-4.725-2.885a.563.563 0 00-.586 0L6.982 20.54a.562.562 0 01-.84-.61l1.285-5.386a.562.562 0 00-.182-.557l-4.204-3.602a.562.562 0 01.321-.988l5.518-.442a.563.563 0 00.475-.345L11.48 3.5z" />
                        </svg>
                        <div className="flex-1 h-2.5 rounded-full bg-gray-100 overflow-hidden">
                          <div className="h-full rounded-full bg-amber-400 transition-all duration-700" style={{ width: pct + "%" }} />
                        </div>
                        <span className="w-16 text-right text-xs text-gray-500">{count} ({pct}%)</span>
                      </div>
                    )
                  })}
                </div>
                {/* Export button */}
                <div className="pt-2 border-t border-gray-100">
                  <button
                    onClick={handleFeedbackExport}
                    className="btn-chunky rounded-lg bg-gray-100 px-4 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-200"
                  >
                    ⬇ Export Feedback (Excel)
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* MODAL: PODIUM */}
      {showPodium && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={() => setShowPodium(false)}>
          <div className="bg-white rounded-2xl w-full max-w-xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="bg-primary p-4 flex justify-between items-center">
              <h2 className="text-lg font-semibold text-white">Final Podium</h2>
              <button onClick={() => setShowPodium(false)} className="text-white/60 hover:text-white text-lg">&#10005;</button>
            </div>
            <div className="p-6 bg-gradient-angel flex items-end justify-center gap-3 h-64">
              {processedPlayers[1] && (<div className="flex flex-col items-center flex-1"><span className="text-sm font-semibold text-white truncate max-w-[100px] mb-2">{processedPlayers[1].displayName || processedPlayers[1].username || processedPlayers[1].name}</span><div className="w-full bg-white/20 h-20 rounded-t-lg flex justify-center items-start pt-2"><span className="text-2xl font-semibold text-white/80">2</span></div><div className="text-xs text-white/60 mt-1">{processedPlayers[1].points || 0} pts</div></div>)}
              {processedPlayers[0] && (<div className="flex flex-col items-center flex-1"><span className="text-base font-semibold text-white truncate max-w-[100px] mb-2">{processedPlayers[0].displayName || processedPlayers[0].username || processedPlayers[0].name}</span><div className="w-full bg-accent/80 h-28 rounded-t-lg flex justify-center items-start pt-2"><span className="text-3xl font-semibold text-white">1</span></div><div className="text-xs text-white/60 mt-1">{processedPlayers[0].points || 0} pts</div></div>)}
              {processedPlayers[2] && (<div className="flex flex-col items-center flex-1"><span className="text-sm font-semibold text-white truncate max-w-[100px] mb-2">{processedPlayers[2].displayName || processedPlayers[2].username || processedPlayers[2].name}</span><div className="w-full bg-white/15 h-16 rounded-t-lg flex justify-center items-start pt-2"><span className="text-xl font-semibold text-white/70">3</span></div><div className="text-xs text-white/60 mt-1">{processedPlayers[2].points || 0} pts</div></div>)}
            </div>
            <div className="p-4 text-center"><button onClick={() => setShowPodium(false)} className="btn-chunky rounded-lg bg-gray-100 px-6 py-2 text-sm font-semibold text-gray-600 hover:bg-gray-200">Close</button></div>
          </div>
        </div>
      )}

      {/* MODAL: PLAYER DETAIL */}
      {selectedPlayer && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={() => setSelectedPlayer(null)}>
          <div className="bg-white rounded-2xl w-full max-w-3xl max-h-[85vh] flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="bg-primary p-4 flex justify-between items-center shrink-0">
              <div><h2 className="text-lg font-semibold text-white">{selectedPlayer.displayName || selectedPlayer.username || selectedPlayer.name}</h2>{!selectedPlayer.displayName && selectedPlayer.realName && selectedPlayer.realName !== (selectedPlayer.username || selectedPlayer.name) && (<p className="text-xs text-white/50">{selectedPlayer.realName}</p>)}</div>
              <button onClick={() => setSelectedPlayer(null)} className="text-white/60 hover:text-white text-lg">&#10005;</button>
            </div>
            <div className="p-4 flex items-center gap-6 border-b shrink-0">
              <div className="flex flex-col items-center gap-1 shrink-0">
                <ScoreRing correct={selectedPlayer.correctCount} total={selectedPlayer.totalCount ?? totalQuestions} size={72} />
                <span className="text-[10px] text-gray-400">{selectedPlayer.accuracy}% acc</span>
              </div>
              <div className="grid grid-cols-4 gap-4 flex-1">
                <div><div className="text-[11px] text-gray-400">Rank</div><div className="text-lg font-semibold">{processedPlayers.findIndex((p: any) => p === selectedPlayer) + 1}</div></div>
                <div><div className="text-[11px] text-gray-400">Score</div><div className="text-lg font-semibold text-primary">{selectedPlayer.points || 0}</div></div>
                <div><div className="text-[11px] text-gray-400">Correct</div><div className="text-lg font-semibold text-green-600">{selectedPlayer.correctCount}</div></div>
                <div><div className="text-[11px] text-gray-400">Wrong</div><div className="text-lg font-semibold text-red-500">{(selectedPlayer.totalCount ?? totalQuestions) - selectedPlayer.unanswered - selectedPlayer.correctCount}</div></div>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-4">
              {(quiz.questions || []).map((q: any, i: number) => {
                const pAns = selectedPlayer.answers?.[i]
                if (pAns?.notAsked) return null
                const idx = resolveAnswerIndex(pAns, q)
                const noAnswer = idx === -1
                const isCorrect = pAns?.isCorrect
                const ansText = noAnswer ? "No answer" : (resolveAnswerText(pAns, q) || "?")
                return (
                  <div key={i} className="mb-3 rounded-lg border border-gray-100 p-3">
                    <div className="flex items-start justify-between gap-2 mb-1">
                      <div className="text-sm font-medium text-gray-700"><span className="text-gray-400">Q{i + 1}.</span> {q.question}</div>
                      {noAnswer ? <span className="shrink-0 text-xs text-gray-400">No answer</span> : isCorrect ? <span className="shrink-0 rounded bg-green-100 px-2 py-0.5 text-[11px] font-semibold text-green-700">Correct</span> : <span className="shrink-0 rounded bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-700">Incorrect</span>}
                    </div>
                    {!noAnswer && (
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 mt-0.5">
                        <div className="text-xs text-gray-500">Answered: <span className={clsx("font-medium", isCorrect ? "text-green-600" : "text-red-500")}>{ansText}</span></div>
                        {!isCorrect && q.answers?.[q.solution] !== undefined && (
                          <div className="text-xs text-gray-400">Correct: <span className="font-medium text-green-600">{q.answers[q.solution]}</span></div>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: QUESTION DETAIL */}
      {selectedQuestion && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={() => setSelectedQuestion(null)}>
          <div className="bg-white rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="bg-primary p-4 flex justify-between items-center shrink-0">
              <div><p className="text-[11px] text-white/40 uppercase tracking-wider">Question {selectedQuestion.index + 1} of {totalQuestions}</p><h2 className="text-lg font-semibold text-white">{selectedQuestion.question}</h2></div>
              <button onClick={() => setSelectedQuestion(null)} className="text-white/60 hover:text-white text-lg">&#10005;</button>
            </div>
            <div className="p-4 border-b shrink-0">
              <div className="grid grid-cols-2 gap-2">
                {(selectedQuestion.answers || []).map((ans: string, ai: number) => {
                  const count = selectedQuestion.chosenOptions[ai] || 0
                  const pct = selectedQuestion.ansCount > 0 ? Math.round((count / selectedQuestion.ansCount) * 100) : 0
                  const isCorrect = selectedQuestion.solution === ai
                  return (
                    <div key={ai} className={clsx("rounded-lg p-3 flex items-center justify-between", answerColors[ai] || "bg-gray-200")}>
                      <span className="text-sm font-medium text-white flex-1">{isCorrect ? "✓ " : ""}{ans}</span>
                      <span className="text-sm font-semibold text-white/80 shrink-0">{count} ({pct}%)</span>
                    </div>
                  )
                })}
              </div>
              <div className="mt-3 flex gap-6 text-center">
                <div><span className="text-[11px] text-gray-400 block">Accuracy</span><span className="text-base font-semibold">{selectedQuestion.askedCount ? `${selectedQuestion.accuracy}%` : "Not asked yet"}</span></div>
                <div><span className="text-[11px] text-gray-400 block">Answered</span><span className="text-base font-semibold">{selectedQuestion.ansCount}/{selectedQuestion.askedCount}</span></div>
                <div><span className="text-[11px] text-gray-400 block">Time limit</span><span className="text-base font-semibold">{selectedQuestion.time}s</span></div>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto">
              <div className="px-4 py-2 bg-gray-50 border-b flex items-center gap-3 text-[11px] font-semibold text-gray-400 sticky top-0">
                <div className="w-8 text-center">#</div><div className="flex-1">Player</div><div className="w-32">Answer</div><div className="w-16 text-center">Result</div>
              </div>
              {(selectedQuestion.playerResponses || []).sort((a: any, b: any) => (b.isCorrect ? 1 : 0) - (a.isCorrect ? 1 : 0)).map((pr: any, i: number) => {
                const noAnswer = pr.selected === -1 || isNaN(pr.selected) || pr.selected < 0
                const ansText = noAnswer ? "No answer" : (selectedQuestion.answers?.[pr.selected] ?? "?")
                return (
                  <div key={i} className="px-4 py-2 flex items-center gap-3 border-b border-gray-50 last:border-0 hover:bg-gray-50">
                    <div className="w-8 text-center text-xs text-gray-400">{i + 1}</div>
                    <div className="flex-1 min-w-0"><div className="text-sm font-medium text-gray-700 truncate">{pr.displayName || pr.username}</div>{!pr.displayName && pr.realName && pr.realName !== pr.username && <div className="text-[10px] text-gray-400">{pr.realName}</div>}</div>
                    <div className="w-32 truncate text-xs text-gray-600">{ansText}</div>
                    <div className="w-16 text-center">{noAnswer ? <span className="text-xs text-gray-300">—</span> : pr.isCorrect ? <span className="rounded bg-green-100 px-2 py-0.5 text-[10px] font-semibold text-green-700">Correct</span> : <span className="rounded bg-red-100 px-2 py-0.5 text-[10px] font-semibold text-red-700">Wrong</span>}</div>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
