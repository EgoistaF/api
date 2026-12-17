import type { AppState, CardProgress, StudySet, Term } from "./types"
import { splitArticle, type Article } from "./gender.ts"
import { cardOf, directionsFor, emptyProgress, migrateCard, type Direction } from "./srs.ts"
import { VERBS } from "./verbs/data.ts"
import { personsFor } from "./verbs/conjugate.ts"
import { TENSES, type Person, type Tense, type VerbEntry } from "./verbs/types.ts"

const DAY = 86_400_000
const MINUTE = 60_000

export type DueCard = { set: StudySet; term: Term; direction: Direction; box: number; dueAt: number }

/** The directions this library is being learnt in, from the settings. */
function directionsOf(state: AppState): Direction[] {
  return directionsFor(state.settings?.reviewBothWays !== false)
}

/**
 * When a card comes back.
 *
 * Every card carries its own due date, worked out from its own interval and
 * ease when it was last answered — see applyReview. A card written by a
 * version that only knew Leitner boxes is read through migrateCard, which
 * turns the box it had reached into the interval it had earnt.
 */
export function dueAtFor(card: CardProgress) {
  if (!card?.lastSeen) return 0
  return card.lastSeen + migrateCard(card).interval * DAY
}

/** Days, as a learner reads them. */
export function formatInterval(days: number) {
  const minutes = days * 1440
  if (minutes < 60) return `${Math.max(1, Math.round(minutes))} мин`
  if (days < 1) return `${Math.round(minutes / 60)} ч`
  if (days < 2) return "1 день"
  if (days < 30) return `${Math.round(days)} дн.`
  const months = Math.round(days / 30)
  return `${months} ${months === 1 ? "месяц" : months < 5 ? "месяца" : "месяцев"}`
}

/** Cards that have been studied before and whose interval has elapsed. */
export function collectDue(state: AppState, now = Date.now()): DueCard[] {
  const out: DueCard[] = []
  const directions = directionsOf(state)
  for (const set of state.sets) {
    const progress = state.progress[set.id] ?? emptyProgress()
    for (const term of set.terms) {
      for (const direction of directions) {
        const card = cardOf(progress, term.id, direction)
        if (!card.lastSeen) continue
        const dueAt = dueAtFor(card)
        if (dueAt <= now) out.push({ set, term, direction, box: card.box, dueAt })
      }
    }
  }
  // The most overdue first: those are closest to being forgotten.
  return out.sort((a, b) => a.dueAt - b.dueAt)
}

/** Cards never answered yet, oldest set first. */
export function collectFresh(state: AppState): DueCard[] {
  const out: DueCard[] = []
  const directions = directionsOf(state)
  for (const set of state.sets) {
    const progress = state.progress[set.id] ?? emptyProgress()
    for (const term of set.terms) {
      for (const direction of directions) {
        if (cardOf(progress, term.id, direction).lastSeen) continue
        out.push({ set, term, direction, box: 0, dueAt: 0 })
      }
    }
  }
  return out
}

/* ---------- conjugation practice on the same schedule ---------- */

export type DueVerb = { key: string; verb: VerbEntry; tense: Tense; box: number; dueAt: number }

const VERB_BY_INFINITIVE = new Map(VERBS.map((verb) => [verb.infinitive, verb]))

function parseVerbKey(key: string) {
  const [infinitive, tense] = key.split("|")
  const verb = VERB_BY_INFINITIVE.get(infinitive)
  if (!verb || !TENSES.includes(tense as Tense)) return null
  return { verb, tense: tense as Tense }
}

/**
 * Conjugation slots whose interval has elapsed.
 *
 * Only slots already practised in the trainer take part: a verb is met there
 * first, and review keeps it from fading. Otherwise 800-odd untouched slots
 * would bury the vocabulary queue on day one.
 */
export function collectDueVerbs(state: AppState, now = Date.now()): DueVerb[] {
  const out: DueVerb[] = []
  for (const [key, card] of Object.entries(state.verbProgress ?? {})) {
    if (!card?.lastSeen) continue
    const parsed = parseVerbKey(key)
    if (!parsed) continue
    const dueAt = dueAtFor(card)
    if (dueAt <= now) out.push({ key, verb: parsed.verb, tense: parsed.tense, box: card.box, dueAt })
  }
  return out.sort((a, b) => a.dueAt - b.dueAt)
}

/** Progress is kept per verb and tense, so the person is drawn fresh each time. */
export function personForSlot(tense: Tense): Person {
  const options = personsFor(tense)
  return options[Math.floor(Math.random() * options.length)]
}

/** When the next thing becomes due, or null when nothing is scheduled. */
export function nextDueAt(state: AppState, now = Date.now()): number | null {
  let soonest: number | null = null
  const consider = (card: CardProgress) => {
    const dueAt = dueAtFor(card)
    if (dueAt > now && (soonest === null || dueAt < soonest)) soonest = dueAt
  }
  const directions = directionsOf(state)
  for (const set of state.sets) {
    const progress = state.progress[set.id] ?? emptyProgress()
    for (const term of set.terms) {
      for (const direction of directions) consider(cardOf(progress, term.id, direction))
    }
  }
  for (const [key, card] of Object.entries(state.verbProgress ?? {})) {
    if (parseVerbKey(key) && card) consider(card)
  }
  return soonest
}

/** How conjugation practice is spread across the Leitner boxes. */
export function verbMastery(state: AppState) {
  let mastered = 0
  let familiar = 0
  let learning = 0
  for (const [key, card] of Object.entries(state.verbProgress ?? {})) {
    if (!parseVerbKey(key) || !card?.lastSeen) continue
    if (card.status === "mastered") mastered += 1
    else if (card.status === "familiar") familiar += 1
    else learning += 1
  }
  const total = mastered + familiar + learning
  return { mastered, familiar, learning, total, percent: total ? Math.round(((mastered + familiar * 0.6) / total) * 100) : 0 }
}

export function formatDueIn(timestamp: number, now = Date.now()) {
  const diff = Math.max(0, timestamp - now)
  const minutes = Math.round(diff / MINUTE)
  if (minutes < 60) return `${Math.max(1, minutes)} мин`
  const hours = Math.round(diff / 3_600_000)
  if (hours < 24) return `${hours} ч`
  const days = Math.round(diff / DAY)
  return `${days} дн.`
}

/* ---------- German article drill ---------- */

export type ArticleCard = { setId: string; term: Term; article: Article; noun: string }

/** Every noun in the library that carries a definite article. */
export function collectArticleCards(state: AppState): ArticleCard[] {
  const out: ArticleCard[] = []
  const seen = new Set<string>()
  for (const set of state.sets) {
    for (const term of set.terms) {
      const parsed = splitArticle(term.term)
      if (!parsed) continue
      const { article } = parsed
      const noun = parsed.rest.trim()
      const key = `${article}|${noun.toLowerCase()}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push({ setId: set.id, term, article, noun })
    }
  }
  return out
}
