/** What the random pick needs to know about a question of the bank. */
export type DrawableQuestion = {
  key?: string
  questionTitle: string
  correct?: number[]
  /** A manager cancelled this question in the reports. */
  cancelled?: boolean
}

export const questionTextKey = (text: string) =>
  text.trim().replace(/\s+/g, " ").toLowerCase()

/**
 * The questions a draw can use, grouped by text: versions of one question
 * (same text, another image or answers) count once, so a draw never brings two
 * of them. Leaves out cancelled questions, questions with no right answer, and
 * texts that are already selected.
 */
export function drawPool<T extends DrawableQuestion>(candidates: T[], selected: T[] = []): T[][] {
  const taken = new Set(selected.map((q) => questionTextKey(q.questionTitle)))
  const groups = new Map<string, T[]>()
  for (const q of candidates) {
    const text = questionTextKey(q.questionTitle)
    if (!text || taken.has(text) || q.cancelled || !q.correct?.length) continue
    const group = groups.get(text)
    if (group) group.push(q)
    else groups.set(text, [q])
  }
  return [...groups.values()]
}

/** Up to `count` questions, every text with the same chance, in random order. */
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
