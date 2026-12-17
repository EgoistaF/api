/**
 * Checks the spaced-repetition core: what one answer does to a card, what the
 * statuses and the mastery figures come out as, which cards a Learn round
 * picks, and when a card comes back.
 *
 * This is the part of the app that decides what a learner sees and when, and
 * it is the easiest to break silently — a wrong interval looks like nothing at
 * all until a word is gone. Run with: npm run check
 */
import {
  applyAnswer,
  buildLearnRound,
  cardOf,
  dayKey,
  emptyCard,
  emptyProgress,
  isRoundMastered,
  masteryFor,
  MAX_BOX,
  statusForBox,
  streakFromDays,
} from "../lib/srs.ts"
import { collectDue, collectFresh, dueAtFor, formatDueIn, nextDueAt } from "../lib/review.ts"

let passed = 0
const failures = []

const check = (name, got, want) => {
  const a = JSON.stringify(got)
  const b = JSON.stringify(want)
  if (a === b) passed += 1
  else failures.push(`${name}: ${a}, expected ${b}`)
}

const ok = (name, condition) => {
  if (condition) passed += 1
  else failures.push(name)
}

const MINUTE = 60_000
const DAY = 86_400_000

/* ---------- a card before it has ever been answered ---------- */

check("a new card starts at box 0", emptyCard().box, 0)
check("a new card counts as new", emptyCard().status, "new")
ok("a new card has never been seen", emptyCard().lastSeen === 0)

/* ---------- what one answer does ---------- */

{
  const first = applyAnswer(emptyCard(), true)
  check("one right answer moves up a box", first.box, 1)
  check("one right answer starts a streak", first.streak, 1)
  check("one right answer is counted", first.correct, 1)
  check("a card answered once is learning", first.status, "learning")
  ok("answering stamps the time", first.lastSeen > 0)
}

{
  const wrong = applyAnswer({ ...emptyCard(), box: 3, streak: 4, correct: 4 }, false)
  check("a wrong answer drops one box", wrong.box, 2)
  check("a wrong answer ends the streak", wrong.streak, 0)
  check("a wrong answer is counted", wrong.incorrect, 1)
  check("a wrong answer keeps the right ones", wrong.correct, 4)
}

{
  let card = emptyCard()
  for (let i = 0; i < 9; i++) card = applyAnswer(card, true)
  check("the box stops at the top", card.box, MAX_BOX)
  check("a card at the top is mastered", card.status, "mastered")
  check("the streak keeps counting past the top", card.streak, 9)
}

{
  const wrong = applyAnswer(emptyCard(), false)
  check("a wrong answer on a new card stays at the floor", wrong.box, 0)
  check("a card answered wrong from new is still new", wrong.status, "new")
}

/* ---------- statuses ---------- */

check("box 0 is new", statusForBox(0), "new")
check("box 1 is learning", statusForBox(1), "learning")
check("box 2 is familiar", statusForBox(2), "familiar")
check("box 4 is familiar", statusForBox(4), "familiar")
check("box 5 is mastered", statusForBox(MAX_BOX), "mastered")

/* ---------- mastery over a whole module ---------- */

const termsOf = (count) => Array.from({ length: count }, (_, i) => ({ id: "t" + i, term: "t" + i, definition: "d" + i, starred: false }))
const setOf = (count) => ({ id: "s1", title: "s", description: "", terms: termsOf(count), folderId: null, createdAt: 0, updatedAt: 0, termLang: "de-DE", defLang: "ru-RU", author: "you" })

const progressWith = (boxes) => {
  const progress = emptyProgress()
  boxes.forEach((box, i) => {
    progress.cards["t" + i] = { ...emptyCard(), box, status: statusForBox(box), lastSeen: box ? Date.now() : 0 }
  })
  return progress
}

{
  const set = setOf(4)
  check("an untouched module is 0%", masteryFor(set, undefined).percent, 0)
  check("an untouched module counts every card as not studied", masteryFor(set, undefined).notStudied, 4)

  const mastery = masteryFor(set, progressWith([5, 3, 1, 0]))
  check("mastered cards are counted", mastery.mastered, 1)
  check("familiar cards are counted", mastery.familiar, 1)
  check("learning cards are counted", mastery.learning, 1)
  check("cards never answered are counted", mastery.notStudied, 1)
  /* 1 + 0.6 + 0.25 of four cards */
  check("mastery is weighted by status", mastery.percent, 46)

  check("a fully mastered module is 100%", masteryFor(set, progressWith([5, 5, 5, 5])).percent, 100)
}

/* ---------- a Learn round ---------- */

{
  const set = setOf(20)
  const round = buildLearnRound(set.terms, progressWith([5, 5, 5, 5, 5]), 7)
  check("a round holds seven cards", round.length, 7)
  ok("a round is made of cards from the module", round.every((term) => set.terms.includes(term)))
  ok(
    "mastered cards give way to cards never answered",
    round.every((term) => !["t0", "t1", "t2", "t3", "t4"].includes(term.id)),
  )

  const small = setOf(3)
  check("a short module gives a short round", buildLearnRound(small.terms, undefined, 7).length, 3)
}

{
  const set = setOf(3)
  ok("a module answered to the top is finished", isRoundMastered(set.terms, progressWith([5, 5, 5])))
  ok("one card short of the top is not finished", !isRoundMastered(set.terms, progressWith([5, 4, 5])))
  ok("an untouched module is not finished", !isRoundMastered(set.terms, undefined))
}

/* ---------- when a card comes back ---------- */

const now = Date.now()

check("a card never answered is not scheduled", dueAtFor(0, 0), 0)
check("a card just got wrong comes back in ten minutes", dueAtFor(now, 0) - now, 10 * MINUTE)
check("box 1 waits a day", dueAtFor(now, 1) - now, DAY)
check("box 2 waits two days", dueAtFor(now, 2) - now, 2 * DAY)
check("box 3 waits four days", dueAtFor(now, 3) - now, 4 * DAY)
check("box 4 waits eight days", dueAtFor(now, 4) - now, 8 * DAY)
check("box 5 waits three weeks", dueAtFor(now, 5) - now, 21 * DAY)

const stateWith = (cards) => ({
  version: 1,
  deleted: {},
  sets: [setOf(cards.length)],
  folders: [],
  progress: {
    s1: {
      ...emptyProgress(),
      cards: Object.fromEntries(cards.map((card, i) => ["t" + i, { ...emptyCard(), ...card }])),
    },
  },
  verbProgress: {},
  recent: [],
  settings: {},
  stats: { studyDays: [], cardsStudied: 0, sessions: 0 },
  profile: { name: "", username: "", plus: true },
})

{
  /* One card overdue, one not yet due, one never answered. */
  const state = stateWith([
    { box: 1, lastSeen: now - 3 * DAY, status: "learning" },
    { box: 1, lastSeen: now - MINUTE, status: "learning" },
    {},
  ])
  const due = collectDue(state, now)
  check("only the elapsed card is due", due.map((entry) => entry.term.id), ["t0"])
  check("cards never answered are offered separately", collectFresh(state).map((entry) => entry.term.id), ["t2"])
  check("the next card is scheduled a day out", nextDueAt(state, now), now - MINUTE + DAY)
}

{
  const state = stateWith([
    { box: 1, lastSeen: now - 10 * DAY, status: "learning" },
    { box: 1, lastSeen: now - 30 * DAY, status: "learning" },
  ])
  check(
    "the most overdue card comes first",
    collectDue(state, now).map((entry) => entry.term.id),
    ["t1", "t0"],
  )
}

check("a wait of minutes reads in minutes", formatDueIn(now + 20 * MINUTE, now), "20 мин")
check("a wait of hours reads in hours", formatDueIn(now + 5 * 3_600_000, now), "5 ч")
check("a wait of days reads in days", formatDueIn(now + 3 * DAY, now), "3 дн.")
check("a card already due reads as a minute", formatDueIn(now - DAY, now), "1 мин")

/* ---------- the day streak ---------- */

const dayAgo = (days) => dayKey(new Date(Date.now() - days * DAY))

check("no study days is no streak", streakFromDays([]), 0)
check("studying today is a streak of one", streakFromDays([dayAgo(0)]), 1)
check("three days in a row", streakFromDays([dayAgo(0), dayAgo(1), dayAgo(2)]), 3)
check("a gap ends the streak", streakFromDays([dayAgo(0), dayAgo(2), dayAgo(3)]), 1)
check("yesterday still counts", streakFromDays([dayAgo(1), dayAgo(2)]), 2)
check("a streak that stopped days ago is over", streakFromDays([dayAgo(3), dayAgo(4)]), 0)
check("the same day twice is one day", streakFromDays([dayAgo(0), dayAgo(0), dayAgo(1)]), 2)

/* ---------- report ---------- */

console.log(`${passed} scheduler checks passed`)
if (failures.length) {
  console.error(`\n${failures.length} failed:`)
  failures.slice(0, 30).forEach((line) => console.error("  " + line))
  process.exit(1)
}
