export type Term = {
  id: string
  term: string
  definition: string
  starred: boolean
  image?: string
}

export type StudySet = {
  id: string
  title: string
  description: string
  terms: Term[]
  folderId: string | null
  createdAt: number
  updatedAt: number
  termLang: string
  defLang: string
  author: string
}

export type Folder = {
  id: string
  name: string
  color: string
  createdAt: number
}

export type CardStatus = "new" | "learning" | "familiar" | "mastered"

export type CardProgress = {
  /** How well the card is known, 0…5. Drives the status and what is asked. */
  box: number
  correct: number
  incorrect: number
  streak: number
  lastSeen: number
  status: CardStatus
  /* --- SM-2: when the card comes back, card by card --- */
  /** How fast this card's interval grows. 1.3 … 2.8, 2.5 to start with. */
  ease: number
  /**
   * Days until the card comes back, counted from lastSeen; under a day while
   * it is being relearnt. The due date is this and nothing else, so there is
   * no second copy of it to fall out of step — see dueAtFor.
   */
  interval: number
  /** Reviews passed in a row; back to 0 after it is forgotten. */
  reps: number
  /** How often it has been forgotten. */
  lapses: number
}

export type TestResult = {
  date: number
  score: number
  total: number
  mode: string
}

export type SetProgress = {
  cards: Record<string, CardProgress>
  rounds: number
  lastStudied: number
  bestMatchTime: number | null
  testHistory: TestResult[]
}

export type Settings = {
  ttsEnabled: boolean
  frontIsTerm: boolean
  shuffleDefault: boolean
  soundEffects: boolean
  learnMode: "mixed" | "written" | "choice"
  accentInsensitive: boolean
  /** Grade der/die/das together with the noun, so a wrong article is a wrong answer. */
  requireArticle: boolean
  /**
   * Keep both directions of a word on the review schedule: recognising it and
   * producing it. Off, only recognition is scheduled, as it used to be.
   */
  reviewBothWays: boolean
  autoplayDelay: number
  /** The first-visit walk-through has been shown (or skipped). */
  tourSeen: boolean
}

export type Stats = {
  studyDays: string[]
  cardsStudied: number
  sessions: number
}

export type Profile = {
  name: string
  username: string
  plus: boolean
}

export type AppState = {
  version: number
  /** id -> deletion time, so a delete on one device is not undone by a sync from another */
  deleted: Record<string, number>
  sets: StudySet[]
  folders: Folder[]
  progress: Record<string, SetProgress>
  /** Conjugation practice, keyed by "infinitive|tense". */
  verbProgress: Record<string, CardProgress>
  recent: string[]
  settings: Settings
  stats: Stats
  profile: Profile
}

export const DEFAULT_SETTINGS: Settings = {
  ttsEnabled: true,
  frontIsTerm: true,
  shuffleDefault: false,
  soundEffects: true,
  learnMode: "mixed",
  accentInsensitive: true,
  requireArticle: true,
  reviewBothWays: true,
  autoplayDelay: 4,
  tourSeen: false,
}

export const FOLDER_COLORS = [
  "#18181b",
  "#1b4ee8",
  "#118a4e",
  "#ffd400",
  "#c81e1e",
  "#6d28d9",
  "#be1558",
  "#0f766e",
]
