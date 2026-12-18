"use client"

import * as React from "react"
import type { AppState, CardProgress, Folder, Settings, SetProgress, StudySet, TestResult, Term } from "./types"
import { DEFAULT_SETTINGS } from "./types"
import { createSeedState, emptyState, makeId } from "./seed"
import { mergeStates } from "./merge"
import {
  applyAnswer,
  applyReview,
  cardOf,
  dayKey,
  emptyCard,
  emptyProgress,
  migrateCard,
  migrateProgressKeys,
  progressKey,
  type Direction,
  type ReviewGrade,
} from "./srs"

const STORAGE_KEY = "quizmaster.state.v1"

/** How long changes settle before a save, and how rarely another device is polled. */
const PUSH_DELAY_MS = 10_000
const PULL_INTERVAL_MS = 5 * 60_000


export type Account = { username: string; displayName: string }
export type SyncStatus = "off" | "checking" | "synced" | "saving" | "error"
export type AuthResult = { ok: boolean; error?: string; code?: string }

type Ctx = {
  state: AppState
  ready: boolean
  /** The last save to this device failed — the work is only in memory. */
  saveFailed: boolean
  /* account */
  account: Account | null
  syncStatus: SyncStatus
  lastSyncedAt: number | null
  register: (username: string, password: string, displayName?: string) => Promise<AuthResult>
  login: (username: string, password: string) => Promise<AuthResult>
  logout: () => Promise<void>
  syncNow: () => Promise<void>
  /* sets */
  createSet: (input: { title: string; description?: string; terms?: Term[]; folderId?: string | null; termLang?: string; defLang?: string }) => string
  updateSet: (id: string, patch: Partial<Omit<StudySet, "id">>) => void
  deleteSet: (id: string) => void
  duplicateSet: (id: string) => string | null
  addPacks: (
    packs: { title: string; description: string; pairs: [string, string][]; termLang?: string; defLang?: string }[],
    folderId: string | null,
  ) => { added: number; skipped: number; terms: number }
  getSet: (id: string) => StudySet | undefined
  toggleStar: (setId: string, termId: string) => void
  starAll: (setId: string, starred: boolean) => void
  /* folders */
  createFolder: (name: string, color?: string) => string
  renameFolder: (id: string, name: string) => void
  deleteFolder: (id: string) => void
  moveSetToFolder: (setId: string, folderId: string | null) => void
  /* progress */
  getProgress: (setId: string) => SetProgress
  /** An answer from a study mode. The direction is the one the mode asked in. */
  recordAnswer: (setId: string, termId: string, correct: boolean, direction?: Direction) => void
  /** An answer in review, with how hard it was: that is what sets the interval. */
  recordReview: (setId: string, termId: string, direction: Direction, grade: ReviewGrade) => void
  /**
   * Re-grades the answer that was just recorded, from the card as it stood
   * before it: the answer counts the moment it is given, and saying it was
   * hard or easy afterwards only moves the schedule, never counts twice.
   */
  regradeReview: (setId: string, termId: string, direction: Direction, before: CardProgress, grade: ReviewGrade) => void
  resetProgress: (setId: string) => void
  /** Conjugation practice, keyed by "infinitive|tense". */
  recordVerbAnswer: (key: string, correct: boolean) => void
  completeRound: (setId: string) => void
  recordTest: (setId: string, result: TestResult) => void
  recordMatch: (setId: string, ms: number) => boolean
  touchRecent: (setId: string) => void
  /* misc */
  updateSettings: (patch: Partial<Settings>) => void
  importState: (raw: string) => { ok: boolean; message: string }
  exportState: () => string
  resetAll: (withDemo: boolean) => void
  /** Sample modules an earlier version created, still untouched. */
  demoSetCount: () => number
  removeDemoSets: () => number
}

const StoreContext = React.createContext<Ctx | null>(null)

/** Cards saved before each one carried its own interval; see migrateCard. */
function migrateCards(cards: Record<string, CardProgress> | undefined) {
  const out: Record<string, CardProgress> = {}
  for (const [id, card] of Object.entries(cards ?? {})) {
    if (card) out[id] = migrateCard(card)
  }
  return out
}

function migrateProgress(progress: Record<string, SetProgress> | undefined) {
  const out: Record<string, SetProgress> = {}
  for (const [id, entry] of Object.entries(progress ?? {})) {
    if (entry) out[id] = { ...entry, cards: migrateCards(migrateProgressKeys(entry.cards)) }
  }
  return out
}

/**
 * Keeps the settings the app actually has.
 *
 * Three settings were declared, saved and never read: a picture on a card,
 * sound effects, and shuffling by default. They are dropped here rather than
 * only from the type, so that a library saved years ago stops carrying them —
 * and so that anything stored by a newer version and opened by an older one
 * cannot turn up as a setting this build knows nothing about.
 */
function migrateSettings(stored: Partial<Settings> | undefined): Settings {
  const settings = { ...DEFAULT_SETTINGS }
  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
    const value = stored?.[key]
    if (value !== undefined && typeof value === typeof DEFAULT_SETTINGS[key]) {
      settings[key] = value as never
    }
  }
  return settings
}

function migrate(parsed: unknown): AppState | null {
  if (!parsed || typeof parsed !== "object") return null
  const candidate = parsed as Partial<AppState>
  if (!Array.isArray(candidate.sets)) return null
  return {
    version: 1,
    deleted: candidate.deleted ?? {},
    sets: candidate.sets.map((set) => ({
      ...set,
      folderId: set.folderId ?? null,
      description: set.description ?? "",
      termLang: set.termLang ?? "en-US",
      defLang: set.defLang ?? "ru-RU",
      author: set.author ?? "you",
      terms: (set.terms ?? []).map((term) => {
        /* `image` was declared on a card and never shown anywhere. */
        const { image: _image, ...rest } = term as Term & { image?: string }
        return { ...rest, starred: Boolean(term.starred) }
      }),
    })),
    folders: candidate.folders ?? [],
    progress: migrateProgress(candidate.progress),
    verbProgress: migrateCards(candidate.verbProgress),
    recent: candidate.recent ?? [],
    settings: migrateSettings(candidate.settings),
    stats: candidate.stats ?? { studyDays: [], cardsStudied: 0, sessions: 0 },
    profile: candidate.profile ?? { name: "Моя библиотека", username: "me", plus: true },
  }
}

/** A sample module is only removable while it is untouched: never edited, never studied. */
function isUntouchedDemo(set: StudySet, state: AppState) {
  if (set.author !== "demo" || set.updatedAt !== set.createdAt) return false
  const cards = state.progress[set.id]?.cards
  return !cards || Object.keys(cards).length === 0
}

function countDemoSets(state: AppState) {
  return state.sets.filter((set) => isUntouchedDemo(set, state)).length
}

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = React.useState<AppState>(() => emptyState())
  const [ready, setReady] = React.useState(false)
  const [account, setAccount] = React.useState<Account | null>(null)
  const [syncStatus, setSyncStatus] = React.useState<SyncStatus>("checking")
  const [lastSyncedAt, setLastSyncedAt] = React.useState<number | null>(null)
  /** Pushing is held back until the account's state has been pulled and merged. */
  const [syncArmed, setSyncArmed] = React.useState(false)
  const stateRef = React.useRef(state)
  stateRef.current = state
  const pushTimer = React.useRef<number | null>(null)
  /** Serialized state of the last successful save, so identical pushes are skipped. */
  const lastPushed = React.useRef<string | null>(null)
  const lastPulled = React.useRef(0)

  React.useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY)
      if (raw) {
        const migrated = migrate(JSON.parse(raw))
        setState(migrated ?? emptyState())
      } else {
        setState(emptyState())
      }
    } catch {
      setState(emptyState())
    }
    setReady(true)
  }, [])

  /**
   * Whether the last save to this device failed.
   *
   * It used to fail in silence: the app went on working from memory and the
   * evening's work disappeared with the tab. Storage runs out for reasons
   * that have nothing to do with this app — a browser in private mode, a full
   * disk, a quota shared with every other site — so the only honest thing is
   * to say so while the work is still on screen and can be saved elsewhere.
   */
  const [saveFailed, setSaveFailed] = React.useState(false)

  React.useEffect(() => {
    if (!ready) return
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
      setSaveFailed((failed) => (failed ? false : failed))
    } catch (cause) {
      console.error("[store] saving to this device failed", cause)
      setSaveFailed(true)
    }
  }, [state, ready])

  // keep multiple tabs in sync
  React.useEffect(() => {
    function onStorage(event: StorageEvent) {
      if (event.key !== STORAGE_KEY || !event.newValue) return
      const migrated = migrate(JSON.parse(event.newValue))
      if (migrated) setState(migrated)
    }
    window.addEventListener("storage", onStorage)
    return () => window.removeEventListener("storage", onStorage)
  }, [])

  /**
   * True when this browser only holds the untouched demo content it was
   * seeded with. Such a device adopts the account's library outright, so
   * signing in does not leave duplicate demo modules behind.
   */
  const isPristineSeed = React.useCallback((candidate: AppState) => {
    return (
      candidate.sets.length > 0 &&
      candidate.sets.every((set) => set.author === "demo" && set.updatedAt === set.createdAt) &&
      Object.keys(candidate.progress).length === 0 &&
      candidate.stats.cardsStudied === 0
    )
  }, [])

  /** Pulls the account's state and merges it into whatever this device holds. */
  const pullAndMerge = React.useCallback(async () => {
    const response = await fetch("/api/state", { cache: "no-store" })
    if (!response.ok) throw new Error("pull failed")
    const payload = (await response.json()) as { state: AppState | null }
    if (payload.state && Array.isArray(payload.state.sets)) {
      const remote = migrate(payload.state) ?? payload.state
      const merged = isPristineSeed(stateRef.current) ? remote : mergeStates(stateRef.current, remote)
      stateRef.current = merged
      setState(merged)
    }
    setSyncArmed(true)
    lastPulled.current = Date.now()
    setLastSyncedAt(Date.now())
  }, [isPristineSeed])

  const push = React.useCallback(async (force = false) => {
    const body = JSON.stringify(stateRef.current)
    // Saving is billed per write, so nothing is sent when nothing changed.
    if (!force && body === lastPushed.current) return
    setSyncStatus("saving")
    try {
      const response = await fetch("/api/state", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body,
      })
      if (!response.ok) throw new Error("push failed")
      lastPushed.current = body
      setLastSyncedAt(Date.now())
      setSyncStatus("synced")
    } catch {
      setSyncStatus("error")
    }
  }, [])

  // Who is signed in on this device?
  React.useEffect(() => {
    if (!ready) return
    let cancelled = false
    ;(async () => {
      try {
        const response = await fetch("/api/auth/me", { cache: "no-store" })
        const payload = (await response.json()) as { user: { username?: string; displayName?: string } | null }
        if (cancelled) return
        if (!payload.user) {
          setSyncStatus("off")
          return
        }
        setAccount({
          username: payload.user.username ?? "",
          displayName: payload.user.displayName ?? payload.user.username ?? "",
        })
        await pullAndMerge()
        if (!cancelled) setSyncStatus("synced")
      } catch {
        if (!cancelled) setSyncStatus(account ? "error" : "off")
      }
    })()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready])

  // Save once changes have settled. The device keeps everything in
  // localStorage meanwhile, so a long gap between saves risks nothing.
  React.useEffect(() => {
    if (!ready || !account || !syncArmed) return
    if (pushTimer.current) window.clearTimeout(pushTimer.current)
    pushTimer.current = window.setTimeout(() => void push(), PUSH_DELAY_MS)
    return () => {
      if (pushTimer.current) window.clearTimeout(pushTimer.current)
    }
  }, [state, ready, account, syncArmed, push])

  // Save immediately when the tab is hidden or closed, and pick up another
  // device's work when it is reopened — but not more often than necessary.
  React.useEffect(() => {
    if (!account || !syncArmed) return
    function onVisibility() {
      if (document.visibilityState === "hidden") {
        if (pushTimer.current) window.clearTimeout(pushTimer.current)
        void push()
        return
      }
      if (Date.now() - lastPulled.current < PULL_INTERVAL_MS) return
      void pullAndMerge().catch(() => setSyncStatus("error"))
    }
    document.addEventListener("visibilitychange", onVisibility)
    window.addEventListener("pagehide", onVisibility)
    return () => {
      document.removeEventListener("visibilitychange", onVisibility)
      window.removeEventListener("pagehide", onVisibility)
    }
  }, [account, syncArmed, pullAndMerge, push])

  const value = React.useMemo<Ctx>(() => {
    /** One answered card, however it was graded: the progress and the day both move. */
    const record = (
      setId: string,
      termId: string,
      direction: Direction,
      advance: (card: CardProgress) => CardProgress,
    ) => {
      setState((prev) => {
        const draft: AppState = { ...prev, progress: { ...prev.progress }, stats: { ...prev.stats } }
        const progress = { ...(draft.progress[setId] ?? emptyProgress()) }
        progress.cards = { ...progress.cards }
        progress.cards[progressKey(termId, direction)] = advance(cardOf(progress, termId, direction))
        progress.lastStudied = Date.now()
        draft.progress[setId] = progress
        draft.stats.cardsStudied += 1
        const today = dayKey()
        if (!draft.stats.studyDays.includes(today)) draft.stats.studyDays = [...draft.stats.studyDays, today]
        draft.recent = [setId, ...prev.recent.filter((id) => id !== setId)].slice(0, 12)
        return draft
      })
    }

    async function authenticate(path: string, payload: Record<string, unknown>) {
      try {
        const response = await fetch(path, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        })
        const data = (await response.json().catch(() => ({}))) as { user?: Account; error?: string; code?: string }
        if (!response.ok || !data.user) {
          return { ok: false, error: data.error ?? "Не удалось связаться с сервером", code: data.code }
        }
        setAccount(data.user)
        setSyncStatus("saving")
        await pullAndMerge()
        await push()
        return { ok: true }
      } catch {
        return { ok: false, error: "Нет связи с сервером" }
      }
    }

    return {
      state,
      ready,
      saveFailed,
      account,
      syncStatus,
      lastSyncedAt,
      register: (username, password, displayName) => authenticate("/api/auth/register", { username, password, displayName }),
      login: (username, password) => authenticate("/api/auth/login", { username, password }),
      logout: async () => {
        try {
          await fetch("/api/auth/logout", { method: "POST" })
        } catch {
          /* clearing the local session is what matters */
        }
        setAccount(null)
        setSyncArmed(false)
        setSyncStatus("off")
        setLastSyncedAt(null)
      },
      syncNow: async () => {
        if (!account) return
        try {
          await pullAndMerge()
          await push(true)
        } catch {
          setSyncStatus("error")
        }
      },
      createSet: ({ title, description = "", terms = [], folderId = null, termLang = "en-US", defLang = "ru-RU" }) => {
        const id = makeId("set")
        const now = Date.now()
        const set: StudySet = {
          id,
          title: title.trim() || "Модуль без названия",
          description,
          terms: terms.length ? terms : [],
          folderId,
          createdAt: now,
          updatedAt: now,
          termLang,
          defLang,
          author: "you",
        }
        setState((prev) => ({ ...prev, sets: [set, ...prev.sets], recent: [id, ...prev.recent].slice(0, 12) }))
        return id
      },
      updateSet: (id, patch) => {
        setState((prev) => ({
          ...prev,
          sets: prev.sets.map((set) => (set.id === id ? { ...set, ...patch, updatedAt: Date.now() } : set)),
        }))
      },
      deleteSet: (id) => {
        setState((prev) => {
          const progress = { ...prev.progress }
          delete progress[id]
          return {
            ...prev,
            sets: prev.sets.filter((set) => set.id !== id),
            recent: prev.recent.filter((setId) => setId !== id),
            progress,
            deleted: { ...prev.deleted, [id]: Date.now() },
          }
        })
      },
      duplicateSet: (id) => {
        const source = state.sets.find((set) => set.id === id)
        if (!source) return null
        const newId = makeId("set")
        const copy: StudySet = {
          ...source,
          id: newId,
          title: `${source.title} (копия)`,
          createdAt: Date.now(),
          updatedAt: Date.now(),
          terms: source.terms.map((term) => ({ ...term, id: makeId("t") })),
        }
        setState((prev) => ({ ...prev, sets: [copy, ...prev.sets] }))
        return newId
      },
      addPacks: (packs, folderId) => {
        const existingTitles = new Set(state.sets.map((set) => set.title.trim().toLowerCase()))
        const fresh: StudySet[] = []
        let skipped = 0
        let terms = 0
        const now = Date.now()
        packs.forEach((pack, index) => {
          if (existingTitles.has(pack.title.trim().toLowerCase())) {
            skipped += 1
            return
          }
          existingTitles.add(pack.title.trim().toLowerCase())
          terms += pack.pairs.length
          fresh.push({
            id: makeId("set"),
            title: pack.title,
            description: pack.description,
            folderId,
            createdAt: now + index,
            updatedAt: now + index,
            termLang: pack.termLang ?? "de-DE",
            defLang: pack.defLang ?? "ru-RU",
            author: "you",
            terms: pack.pairs.map(([term, definition]) => ({
              id: makeId("t"),
              term,
              definition,
              starred: false,
            })),
          })
        })
        if (fresh.length) setState((prev) => ({ ...prev, sets: [...fresh, ...prev.sets] }))
        return { added: fresh.length, skipped, terms }
      },
      getSet: (id) => state.sets.find((set) => set.id === id),
      toggleStar: (setId, termId) => {
        setState((prev) => ({
          ...prev,
          sets: prev.sets.map((set) =>
            set.id === setId
              ? { ...set, terms: set.terms.map((term) => (term.id === termId ? { ...term, starred: !term.starred } : term)) }
              : set,
          ),
        }))
      },
      starAll: (setId, starred) => {
        setState((prev) => ({
          ...prev,
          sets: prev.sets.map((set) => (set.id === setId ? { ...set, terms: set.terms.map((term) => ({ ...term, starred })) } : set)),
        }))
      },
      createFolder: (name, color = "#18181b") => {
        const folder: Folder = { id: makeId("f"), name: name.trim() || "Новая папка", color, createdAt: Date.now() }
        setState((prev) => ({ ...prev, folders: [...prev.folders, folder] }))
        return folder.id
      },
      renameFolder: (id, name) => {
        setState((prev) => ({ ...prev, folders: prev.folders.map((folder) => (folder.id === id ? { ...folder, name } : folder)) }))
      },
      deleteFolder: (id) => {
        setState((prev) => ({
          ...prev,
          folders: prev.folders.filter((folder) => folder.id !== id),
          sets: prev.sets.map((set) => (set.folderId === id ? { ...set, folderId: null } : set)),
          deleted: { ...prev.deleted, [id]: Date.now() },
        }))
      },
      moveSetToFolder: (setId, folderId) => {
        setState((prev) => ({ ...prev, sets: prev.sets.map((set) => (set.id === setId ? { ...set, folderId } : set)) }))
      },
      getProgress: (setId) => state.progress[setId] ?? emptyProgress(),
      recordAnswer: (setId, termId, correct, direction = "recognise") => {
        record(setId, termId, direction, (card) => applyAnswer(card, correct))
      },
      recordReview: (setId, termId, direction, grade) => {
        record(setId, termId, direction, (card) => applyReview(card, grade))
      },
      regradeReview: (setId, termId, direction, before, grade) => {
        setState((prev) => {
          const progress = { ...(prev.progress[setId] ?? emptyProgress()) }
          progress.cards = { ...progress.cards, [progressKey(termId, direction)]: applyReview(before, grade) }
          return { ...prev, progress: { ...prev.progress, [setId]: progress } }
        })
      },
      recordVerbAnswer: (key, correct) => {
        setState((prev) => {
          const cards = { ...prev.verbProgress }
          cards[key] = applyAnswer(cards[key] ?? emptyCard(), correct)
          const today = dayKey()
          const studyDays = prev.stats.studyDays.includes(today) ? prev.stats.studyDays : [...prev.stats.studyDays, today]
          return {
            ...prev,
            verbProgress: cards,
            stats: { ...prev.stats, cardsStudied: prev.stats.cardsStudied + 1, studyDays },
          }
        })
      },
      resetProgress: (setId) => {
        setState((prev) => ({ ...prev, progress: { ...prev.progress, [setId]: emptyProgress() } }))
      },
      completeRound: (setId) => {
        setState((prev) => {
          const progress = { ...(prev.progress[setId] ?? emptyProgress()) }
          progress.rounds += 1
          progress.lastStudied = Date.now()
          return { ...prev, progress: { ...prev.progress, [setId]: progress }, stats: { ...prev.stats, sessions: prev.stats.sessions + 1 } }
        })
      },
      recordTest: (setId, result) => {
        setState((prev) => {
          const progress = { ...(prev.progress[setId] ?? emptyProgress()) }
          progress.testHistory = [result, ...progress.testHistory].slice(0, 25)
          progress.lastStudied = Date.now()
          return { ...prev, progress: { ...prev.progress, [setId]: progress } }
        })
      },
      recordMatch: (setId, ms) => {
        const previous = state.progress[setId]?.bestMatchTime ?? null
        const isRecord = previous === null || ms < previous
        setState((prev) => {
          const progress = { ...(prev.progress[setId] ?? emptyProgress()) }
          if (progress.bestMatchTime === null || ms < progress.bestMatchTime) progress.bestMatchTime = ms
          progress.lastStudied = Date.now()
          const today = dayKey()
          const studyDays = prev.stats.studyDays.includes(today) ? prev.stats.studyDays : [...prev.stats.studyDays, today]
          return { ...prev, progress: { ...prev.progress, [setId]: progress }, stats: { ...prev.stats, studyDays } }
        })
        return isRecord
      },
      touchRecent: (setId) => {
        setState((prev) => {
          if (prev.recent[0] === setId) return prev
          return { ...prev, recent: [setId, ...prev.recent.filter((id) => id !== setId)].slice(0, 12) }
        })
      },
      updateSettings: (patch) => {
        setState((prev) => ({ ...prev, settings: { ...prev.settings, ...patch } }))
      },
      exportState: () => JSON.stringify(state, null, 2),
      importState: (raw) => {
        try {
          const parsed = JSON.parse(raw)
          // Allow both a full backup and a bare array of sets
          if (Array.isArray(parsed)) {
            const sets = parsed as StudySet[]
            if (!sets.every((set) => set && typeof set.title === "string" && Array.isArray(set.terms))) {
              return { ok: false, message: "В файле нет корректных модулей." }
            }
            setState((prev) => ({
              ...prev,
              sets: [
                ...sets.map((set) => ({
                  ...set,
                  id: makeId("set"),
                  folderId: null,
                  author: "you",
                  createdAt: set.createdAt ?? Date.now(),
                  updatedAt: Date.now(),
                  description: set.description ?? "",
                  termLang: set.termLang ?? "en-US",
                  defLang: set.defLang ?? "ru-RU",
                  terms: (set.terms ?? []).map((term) => ({ ...term, id: makeId("t"), starred: Boolean(term.starred) })),
                })),
                ...prev.sets,
              ],
            }))
            return { ok: true, message: `Добавлено модулей: ${sets.length}` }
          }
          const migrated = migrate(parsed)
          if (!migrated) return { ok: false, message: "Формат файла не распознан." }
          setState(migrated)
          return { ok: true, message: `Загружено модулей: ${migrated.sets.length}` }
        } catch {
          return { ok: false, message: "Не удалось прочитать JSON." }
        }
      },
      demoSetCount: () => countDemoSets(state),
      removeDemoSets: () => {
        const doomed = state.sets.filter((set) => isUntouchedDemo(set, state))
        if (!doomed.length) return 0
        const ids = new Set(doomed.map((set) => set.id))
        setState((prev) => {
          const progress = { ...prev.progress }
          const deleted = { ...prev.deleted }
          for (const id of ids) {
            delete progress[id]
            deleted[id] = Date.now()
          }
          return {
            ...prev,
            sets: prev.sets.filter((set) => !ids.has(set.id)),
            recent: prev.recent.filter((id) => !ids.has(id)),
            progress,
            deleted,
          }
        })
        return doomed.length
      },
      resetAll: (withDemo) => {
        setState(withDemo ? createSeedState() : emptyState())
      },
    }
  }, [state, ready, saveFailed, account, syncStatus, lastSyncedAt, pullAndMerge, push])

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export function useStore() {
  const ctx = React.useContext(StoreContext)
  if (!ctx) throw new Error("useStore must be used inside StoreProvider")
  return ctx
}

export function useSet(id: string) {
  const { state } = useStore()
  return React.useMemo(() => state.sets.find((set) => set.id === id), [state.sets, id])
}

export { STORAGE_KEY }
