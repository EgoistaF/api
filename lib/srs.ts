import type { CardProgress, CardStatus, SetProgress, StudySet, Term } from "./types"

export const MAX_BOX = 5

/* ---------- the two directions of a card ---------- */

/**
 * A word is two things to learn, not one.
 *
 * "recognise" is seeing the German and knowing what it means — enough to read.
 * "produce" is being given the meaning and coming up with the German — what
 * speaking actually needs, and the harder of the two. Anki keeps them as two
 * cards with their own schedules, and so does this.
 */
export type Direction = "recognise" | "produce"

export const DIRECTIONS: Direction[] = ["recognise", "produce"]

export const DIRECTION_LABELS: Record<Direction, string> = {
  recognise: "узнавание",
  produce: "воспроизведение",
}

/** Where one direction of one card is kept in SetProgress.cards. */
export function progressKey(termId: string, direction: Direction) {
  return `${termId}|${direction}`
}

/** The directions that are on the schedule, newest setting first. */
export function directionsFor(both: boolean): Direction[] {
  return both ? DIRECTIONS : ["recognise"]
}

/* ---------- SM-2 ---------- */

/** How hard the card was, once it has been answered. */
export type ReviewGrade = "again" | "hard" | "good" | "easy"

export const START_EASE = 2.5
const MIN_EASE = 1.3
const MAX_EASE = 2.8

/** What each answer does to the ease: a card you keep forgetting grows slower. */
const EASE_STEP: Record<ReviewGrade, number> = { again: -0.2, hard: -0.15, good: 0, easy: 0.15 }

const MINUTE_IN_DAYS = 1 / 1440

/** A forgotten card comes back inside the same sitting, not instantly. */
const RELEARN_DAYS = 10 * MINUTE_IN_DAYS

/** Nothing is ever put off for more than a year. */
const MAX_INTERVAL_DAYS = 365

/**
 * The first two intervals, in days, before the ease takes over. A card found
 * hard on first sight comes back the same evening; one that was obvious waits
 * out the first days on its own.
 */
const FIRST_INTERVALS: Record<Exclude<ReviewGrade, "again">, number> = { hard: 0.5, good: 1, easy: 3 }
const SECOND_INTERVALS: Record<Exclude<ReviewGrade, "again">, number> = { hard: 3, good: 6, easy: 10 }

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))
/** Days, rounded to something a person can read: whole minutes under a day. */
const round = (days: number) => (days >= 1 ? Math.round(days * 100) / 100 : Math.round(days * 1440) / 1440)

/** The interval a card gets from one answer, in days. */
function nextInterval(card: CardProgress, grade: ReviewGrade): number {
  if (grade === "again") return RELEARN_DAYS
  if (card.reps <= 0) return FIRST_INTERVALS[grade]
  if (card.reps === 1) return SECOND_INTERVALS[grade]
  const previous = Math.max(1, card.interval)
  const factor = grade === "hard" ? 1.2 : grade === "easy" ? card.ease * 1.3 : card.ease
  return clamp(round(previous * factor), previous + 1, MAX_INTERVAL_DAYS)
}

export function emptyCard(): CardProgress {
  return {
    box: 0,
    correct: 0,
    incorrect: 0,
    streak: 0,
    lastSeen: 0,
    status: "new",
    ease: START_EASE,
    interval: 0,
    reps: 0,
    lapses: 0,
  }
}

/**
 * Brings a card saved by an older version up to date.
 *
 * Progress used to be a Leitner box and nothing else. The box it had reached
 * becomes the interval it had earnt, so a learner keeps every day of spacing
 * they had already built up instead of starting the word over.
 */
const LEGACY_BOX_DAYS = [RELEARN_DAYS, 1, 2, 4, 8, 21]

export function migrateCard(card: CardProgress): CardProgress {
  /* An answered card always carries an interval; a Leitner card never did. */
  const scheduled =
    typeof card?.ease === "number" && typeof card?.interval === "number" && (card.interval > 0 || !card.lastSeen)
  if (scheduled) return card
  const base = { ...emptyCard(), ...card }
  const box = clamp(base.box ?? 0, 0, MAX_BOX)
  return {
    ...base,
    ease: START_EASE,
    interval: LEGACY_BOX_DAYS[box],
    reps: box,
    lapses: base.incorrect ?? 0,
  }
}

/**
 * Progress saved when a card meant one direction and the key was the term id
 * alone. Everything learnt then was recognition — the only thing review ever
 * asked — so that is where it goes.
 */
export function migrateProgressKeys(cards: Record<string, CardProgress>) {
  const out: Record<string, CardProgress> = {}
  for (const [key, card] of Object.entries(cards ?? {})) {
    if (!card) continue
    const known = key.endsWith("|recognise") || key.endsWith("|produce")
    out[known ? key : progressKey(key, "recognise")] = card
  }
  return out
}

export function emptyProgress(): SetProgress {
  return { cards: {}, rounds: 0, lastStudied: 0, bestMatchTime: null, testHistory: [] }
}

export function statusForBox(box: number): CardStatus {
  if (box <= 0) return "new"
  if (box === 1) return "learning"
  if (box < MAX_BOX) return "familiar"
  return "mastered"
}

/**
 * Records one answer.
 *
 * The box still says how well the word is known — it decides the status and
 * whether the card is asked by choice or by typing. When the card comes back
 * is no longer read off that box: each card carries its own interval and its
 * own ease, so a word that keeps slipping away is asked again within the hour
 * while one that is obvious waits weeks.
 */
export function applyReview(card: CardProgress, grade: ReviewGrade, now = Date.now()): CardProgress {
  const current = migrateCard(card)
  const next: CardProgress = { ...current }
  const remembered = grade !== "again"

  next.lastSeen = now
  if (remembered) {
    next.correct += 1
    next.streak += 1
    next.box = Math.min(MAX_BOX, next.box + 1)
    next.reps = current.reps + 1
  } else {
    next.incorrect += 1
    next.streak = 0
    next.box = Math.max(0, next.box - 1)
    next.reps = 0
    next.lapses = current.lapses + 1
  }
  next.status = statusForBox(next.box)
  next.ease = clamp(round(current.ease + EASE_STEP[grade]), MIN_EASE, MAX_EASE)
  next.interval = round(nextInterval(current, grade))
  return next
}

/**
 * Records an answer from a mode that only knows right from wrong — writing,
 * dictation, the test. Getting it right counts as "normal".
 */
export function applyAnswer(card: CardProgress, correct: boolean, now = Date.now()): CardProgress {
  return applyReview(card, correct ? "good" : "again", now)
}

/** What a card's next wait would be, in days, if it were graded this way. */
export function intervalFor(card: CardProgress, grade: ReviewGrade) {
  return applyReview(migrateCard(card), grade).interval
}

export function cardOf(progress: SetProgress | undefined, termId: string, direction: Direction = "recognise"): CardProgress {
  return progress?.cards?.[progressKey(termId, direction)] ?? emptyCard()
}

/**
 * The side of a word that is furthest behind. A word is only as known as its
 * weaker direction, which is what a single badge against it should say.
 */
export function weakestCard(progress: SetProgress | undefined, termId: string, directions: Direction[]): CardProgress {
  let weakest = cardOf(progress, termId, directions[0] ?? "recognise")
  for (const direction of directions.slice(1)) {
    const card = cardOf(progress, termId, direction)
    if (card.box < weakest.box) weakest = card
  }
  return weakest
}

export type Mastery = {
  mastered: number
  familiar: number
  learning: number
  notStudied: number
  total: number
  percent: number
}

/**
 * How much of a module is known.
 *
 * A word counts once per direction being learnt: with both on the schedule,
 * a word only reaches the top when it can be recognised *and* produced, which
 * is what knowing it means.
 */
export function masteryFor(set: StudySet, progress?: SetProgress, directions: Direction[] = ["recognise"]): Mastery {
  let mastered = 0
  let familiar = 0
  let learning = 0
  let notStudied = 0
  for (const term of set.terms) {
    for (const direction of directions) {
      const card = cardOf(progress, term.id, direction)
      if (card.status === "mastered") mastered += 1
      else if (card.status === "familiar") familiar += 1
      else if (card.status === "learning") learning += 1
      else notStudied += 1
    }
  }
  const total = set.terms.length * directions.length
  const score = total === 0 ? 0 : (mastered * 1 + familiar * 0.6 + learning * 0.25) / total
  return { mastered, familiar, learning, notStudied, total, percent: Math.round(score * 100) }
}

/**
 * Builds the queue for a Learn round: weakest cards first, mastered cards
 * appear rarely. Mirrors Quizlet's "Learn" rounds of up to 7 cards.
 */
export function buildLearnRound(
  terms: Term[],
  progress: SetProgress | undefined,
  roundSize = 7,
  direction: Direction = "recognise",
): Term[] {
  const weighted = terms.map((term) => {
    const card = cardOf(progress, term.id, direction)
    const base = card.status === "new" ? 0 : card.box * 10
    const penalty = card.incorrect * -3
    const recency = card.lastSeen ? Math.min(5, (Date.now() - card.lastSeen) / 3_600_000) * -1 : -5
    return { term, weight: base + penalty + recency + Math.random() * 2 }
  })
  weighted.sort((a, b) => a.weight - b.weight)
  return weighted.slice(0, Math.min(roundSize, terms.length)).map((entry) => entry.term)
}

export function isRoundMastered(terms: Term[], progress: SetProgress | undefined, direction: Direction = "recognise") {
  return terms.every((term) => cardOf(progress, term.id, direction).box >= MAX_BOX)
}

export function dayKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
}

export function streakFromDays(days: string[]) {
  if (!days.length) return 0
  const unique = Array.from(new Set(days)).sort().reverse()
  const today = dayKey()
  const yesterday = dayKey(new Date(Date.now() - 86_400_000))
  if (unique[0] !== today && unique[0] !== yesterday) return 0
  let streak = 0
  let cursor = new Date(unique[0] + "T00:00:00")
  for (const day of unique) {
    if (day === dayKey(cursor)) {
      streak += 1
      cursor = new Date(cursor.getTime() - 86_400_000)
    } else {
      break
    }
  }
  return streak
}
