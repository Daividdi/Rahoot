/** What the random pick needs to know about a question of the bank. */
export type DrawableQuestion = {
  key?: string
  questionTitle: string
  answers?: string[]
  correct?: number[]
  /** Fingerprint of the image, video, audio and answer images. */
  mediaKey?: string
  /** A manager cancelled this question in the reports. */
  cancelled?: boolean
}

export const questionTextKey = (text: string) =>
  text.trim().replace(/\s+/g, " ").toLowerCase()

const answerKey = (q: DrawableQuestion) =>
  (q.correct || [])
    .map((i) => (q.answers?.[i] ?? String(i)).trim().replace(/\s+/g, " ").replace(/[.\s]+$/, "").toLowerCase())
    .sort()
    .join("|")

/**
 * Sorts the bank into real questions. The same text is one question when the
 * picture or the right answer is also the same (a re-sent image, a corrected
 * answer). With another picture AND another right answer it is a different
 * question: "What is wrong here?" is asked about many pictures.
 */
export function groupVersions<T extends DrawableQuestion>(bank: T[]): Map<T, T[]> {
  const byText = new Map<string, T[][]>()
  for (const q of bank) {
    const text = questionTextKey(q.questionTitle)
    const groups = byText.get(text) || []
    // Answers that are only pictures have no text to compare.
    const right = answerKey(q)
    const same = (o: T) => (o.mediaKey || "") === (q.mediaKey || "") || (/[^|]/.test(right) && answerKey(o) === right)
    // One question can link groups that were apart until now.
    const linked = groups.filter((g) => g.some(same))
    byText.set(text, [...groups.filter((g) => !linked.includes(g)), [...linked.flat(), q]])
  }
  const out = new Map<T, T[]>()
  for (const groups of byText.values()) for (const g of groups) for (const q of g) out.set(q, g)
  return out
}

/**
 * The questions a draw can use, one entry per real question with its versions,
 * so a draw never brings two of them. Leaves out cancelled questions, questions
 * with no right answer, and questions that are already selected.
 */
export function drawPool<T extends DrawableQuestion>(candidates: T[], selected: T[], versionsOf: Map<T, T[]>): T[][] {
  const taken = new Set(selected.map((q) => versionsOf.get(q)))
  const pool = new Map<T[] | undefined, T[]>()
  for (const q of candidates) {
    const group = versionsOf.get(q)
    if (!q.questionTitle.trim() || taken.has(group) || q.cancelled || !q.correct?.length) continue
    pool.set(group, [...(pool.get(group) || []), q])
  }
  return [...pool.values()]
}

/** Up to `count` questions, every question with the same chance, in random order. */
export function drawQuestions<T>(pool: T[][], count: number, random: () => number = Math.random): T[] {
  const groups = [...pool]
  const total = Math.min(Math.max(0, Math.floor(count) || 0), groups.length)
  const below = (n: number) => Math.floor(random() * n)
  const picked: T[] = []
  for (let i = 0; i < total; i++) {
    const j = i + below(groups.length - i)
    ;[groups[i], groups[j]] = [groups[j], groups[i]]
    picked.push(groups[i][below(groups[i].length)])
  }
  return picked
}

// ── A different test for each person ─────────────────────────────────────────
// `quiz.solo.draw = N`: in solo mode each person gets N of the quiz's questions.
// Every question of such a quiz carries a `qid`, so a stored draw survives edits.

/** Most questions a quiz with a personal test can hold: the file carries the images. */
export const MAX_POOL = 200

type QuizLike = {
  questions?: any[]
  cancelledQuestions?: number[]
  solo?: { draw?: unknown }
}

/** A question of a quiz file, in the shape the draw rules read. */
function asDrawable(q: any): DrawableQuestion & { key: string; correct: number[]; mediaKey: string } {
  const answers: string[] = Array.isArray(q?.answers) ? q.answers.map(String) : []
  const solution: unknown[] = Array.isArray(q?.solution) ? q.solution : [q?.solution]
  return {
    key: String(q?.qid || ""),
    questionTitle: String(q?.question || ""),
    answers,
    correct: solution.filter((n): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) < answers.length),
    mediaKey: [q?.image, q?.video, q?.audio, ...(Array.isArray(q?.answerImages) ? q.answerImages : [])]
      .map((m, k) => (m ? `${k}:${m}` : "")).filter(Boolean).join("|"),
  }
}

/** The questions of the quiz that can be asked in a personal test. */
function usableQuestions(quiz: QuizLike) {
  return (quiz.questions || [])
    .filter((_, i) => !(quiz.cancelledQuestions || []).includes(i))
    .filter((q) => {
      const solution: unknown[] = Array.isArray(q?.solution) ? q.solution : [q?.solution]
      return String(q?.question || "").trim() && solution.some((n) => Number.isInteger(n) && (n as number) >= 0 && (n as number) < (q?.answers?.length || 0))
    })
}

/**
 * Questions per person, or 0 when everyone gets the whole quiz. Never more than
 * the quiz can ask: a cancelled question does not count.
 */
export function drawSize(quiz: QuizLike | null | undefined): number {
  const n = Math.floor(Number(quiz?.solo?.draw))
  return quiz && n > 0 && n < (quiz.questions?.length || 0) ? Math.min(n, usableQuestions(quiz).length) : 0
}

/** The same questions, each with a `qid` of its own. Existing ones are kept. */
export function withQuestionIds<T extends { qid?: string }>(questions: T[], makeId: () => string): (T & { qid: string })[] {
  const seen = new Set<string>()
  return questions.map((q) => {
    const qid = q.qid && !seen.has(q.qid) ? q.qid : makeId()
    seen.add(qid)
    return { ...q, qid }
  })
}

/**
 * Gives edited questions back the ids they have in the saved file. An editor
 * opened before the file got its ids sends none, or made-up ones, and a new id
 * would cost every person that question of their test.
 */
export function restoreQuestionIds<T extends { qid?: string }>(edited: T[], saved: { qid?: string }[]): T[] {
  const free = new Map(saved.flatMap((q, i) => (q?.qid ? [[q.qid, { i, q: asDrawable(q) }] as const] : [])))
  const ids: (string | undefined)[] = edited.map((q) => (q.qid && free.delete(q.qid) ? q.qid : undefined))
  // An editor that knows some ids knows them all: what has none is a new question.
  const knowsIds = ids.some(Boolean)
  const sameText = (a: DrawableQuestion, b: DrawableQuestion) => questionTextKey(a.questionTitle) === questionTextKey(b.questionTitle)
  const sameContent = (a: DrawableQuestion, b: DrawableQuestion) => a.mediaKey === b.mediaKey && answerKey(a) === answerKey(b)
  const claim = (matches: (a: DrawableQuestion, b: DrawableQuestion) => boolean, samePlace = false) =>
    edited.forEach((question, i) => {
      if (ids[i]) return
      const q = asDrawable(question)
      const found = [...free].filter(([, o]) => matches(o.q, q))
      const id = (found.find(([, o]) => o.i === i) || (samePlace ? undefined : found[0]))?.[0]
      if (id && free.delete(id)) ids[i] = id
    })
  // The identical question first, so a changed version never takes its id.
  claim((a, b) => sameText(a, b) && sameContent(a, b))
  claim((a, b) => sameText(a, b) && groupVersions([a, b]).get(a)?.length === 2)
  // Then a corrected wording: same picture and answers, in the same place. The
  // place says nothing once a question was removed.
  if (!knowsIds && edited.length >= saved.length) claim((a, b) => sameContent(a, b) && String(a.answers) === String(b.answers), true)
  return edited.map((q, i) => (ids[i] ? { ...q, qid: ids[i] } : q))
}

/**
 * The person's questions, in the order they are asked. Keeps the stored draw, so
 * trying again brings the same ones; only what was removed or cancelled since is
 * replaced, and a new size adds to it or cuts its end.
 */
export function settleDraw(quiz: QuizLike, stored: string[], random: () => number = Math.random): string[] {
  const size = drawSize(quiz)
  const usable = usableQuestions(quiz).map(asDrawable).filter((q) => q.key)
  const byId = new Map(usable.map((q) => [q.key, q]))
  const picked = stored.flatMap((id) => byId.get(id) || []).slice(0, size)
  picked.push(...drawQuestions(drawPool(usable, picked, groupVersions(usable)), size - picked.length, random))
  // Too few different questions: a second version is better than a short test.
  picked.push(...drawQuestions(usable.filter((q) => !picked.includes(q)).map((q) => [q]), size - picked.length, random))
  return picked.map((q) => q.key)
}
