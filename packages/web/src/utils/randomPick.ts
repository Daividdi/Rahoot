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
