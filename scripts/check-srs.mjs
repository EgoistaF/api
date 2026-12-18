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
  applyReview,
  intervalFor,
  migrateCard,
  migrateProgressKeys,
  progressKey,
  weakestCard,
  START_EASE,
  buildLearnRound,
  cardOf,
  dayKey,
  emptyCard,
  emptyProgress,
  isRoundMastered,
  masteryFor,
  DIRECTIONS,
  MAX_BOX,
  statusForBox,
  streakFromDays,
} from "../lib/srs.ts"
import { collectDue, collectFresh, dueAtFor, formatDueIn, formatInterval, nextDueAt } from "../lib/review.ts"

let passed = 0
const failures = []

const check = (name, got, want) => {
  const a = JSON.stringify(got)
  const b = JSON.stringify(want)
  if (a === b) passed += 1
  else failures.push(`${name}: ${a}, expected ${b}`)
}

const note = (text) => console.log("     " + text)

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

const progressWith = (boxes, direction = "recognise") => {
  const progress = emptyProgress()
  boxes.forEach((box, i) => {
    progress.cards[progressKey("t" + i, direction)] = {
      ...emptyCard(),
      box,
      status: statusForBox(box),
      lastSeen: box ? Date.now() : 0,
    }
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

/* ---------- how hard it was decides when it comes back ---------- */

const now = Date.now()
const graded = (card, grade) => applyReview({ ...emptyCard(), ...card }, grade, now)

check("a card never answered is not scheduled", dueAtFor(emptyCard()), 0)

{
  const again = graded({}, "again")
  check("a forgotten card comes back inside the sitting", Math.round((dueAtFor(again) - now) / MINUTE), 10)
  check("a forgotten card is counted as a lapse", again.lapses, 1)
  check("a forgotten card starts its run again", again.reps, 0)
}

{
  const hard = graded({}, "hard")
  const good = graded({}, "good")
  const easy = graded({}, "easy")
  check("a card found hard comes back the same day", hard.interval, 0.5)
  check("a card answered normally comes back tomorrow", good.interval, 1)
  check("a card that was obvious waits three days", easy.interval, 3)
  ok("the harder it was, the sooner it is back", hard.interval < good.interval && good.interval < easy.interval)
  check("the due date follows the interval", dueAtFor(good), now + DAY)
}

{
  /* The same word, answered the same number of times, graded differently. */
  let struggling = emptyCard()
  let fluent = emptyCard()
  for (let i = 0; i < 4; i++) {
    struggling = applyReview(struggling, "hard", now)
    fluent = applyReview(fluent, "easy", now)
  }
  note(`after four answers: hard ${struggling.interval} d, easy ${fluent.interval} d`)
  ok("a word that keeps being hard waits far less", struggling.interval * 4 < fluent.interval)
  ok("being hard lowers the ease", struggling.ease < START_EASE)
  ok("being easy raises the ease", fluent.ease > START_EASE)
  check("the ease never falls through the floor", applyReview({ ...emptyCard(), ease: 1.3 }, "again", now).ease, 1.3)
  check("the ease never climbs through the ceiling", applyReview({ ...emptyCard(), ease: 2.8, reps: 3, interval: 10 }, "easy", now).ease, 2.8)
}

{
  /* Answered "normally" every time: 1, 6, then the ease takes over. */
  const first = graded({}, "good")
  const second = applyReview(first, "good", now)
  const third = applyReview(second, "good", now)
  check("the second interval is six days", second.interval, 6)
  check("the third is the second stretched by the ease", third.interval, 15)
  ok("each interval is longer than the last", first.interval < second.interval && second.interval < third.interval)
  check("passing a review counts a rep", third.reps, 3)
}

{
  const long = applyReview({ ...emptyCard(), reps: 9, interval: 300, ease: 2.5 }, "easy", now)
  ok("nothing is ever put off more than a year", long.interval <= 365)
}

{
  const lapsed = applyReview({ ...emptyCard(), box: 4, reps: 5, interval: 90, status: "familiar" }, "again", now)
  check("forgetting a long-spaced card brings it straight back", Math.round((dueAtFor(lapsed) - now) / MINUTE), 10)
  check("forgetting it drops one box, as it always did", lapsed.box, 3)
  check("forgetting it leaves the card familiar", lapsed.status, "familiar")
}

{
  /* What the buttons in review promise is what the answer actually buys. */
  const card = { ...emptyCard(), reps: 2, interval: 6, ease: 2.5, lastSeen: now }
  check("the preview matches the answer", intervalFor(card, "good"), applyReview(card, "good", now).interval)
  ok("the three previews differ", new Set(["hard", "good", "easy"].map((grade) => intervalFor(card, grade))).size === 3)
}

/* ---------- progress saved by an older version ---------- */

{
  const legacy = (box) => ({ box, correct: box, incorrect: 1, streak: box, lastSeen: now, status: statusForBox(box) })
  const days = [10 / 1440, 1, 2, 4, 8, 21]
  for (let box = 0; box <= MAX_BOX; box++) {
    const migrated = migrateCard(legacy(box))
    check(`box ${box} becomes the interval it had earnt`, Math.round(migrated.interval * 1440), Math.round(days[box] * 1440))
    check(`box ${box} keeps its due date`, Math.round((dueAtFor(migrated) - now) / MINUTE), Math.round(days[box] * 1440))
  }
  const migrated = migrateCard(legacy(3))
  check("a migrated card keeps its box", migrated.box, 3)
  check("a migrated card keeps its status", migrated.status, "familiar")
  check("a migrated card keeps the answers it was given", [migrated.correct, migrated.incorrect], [3, 1])
  check("a migrated card starts from the standard ease", migrated.ease, START_EASE)
  check("the reviews it passed are carried over", migrated.reps, 3)
  check("the times it was forgotten are carried over", migrated.lapses, 1)

  check("a card never answered is left unscheduled", dueAtFor(migrateCard({ ...legacy(0), lastSeen: 0 })), 0)
  const already = graded({}, "good")
  check("a card already on the new scheme is left alone", migrateCard(already), already)
  ok("an older card is scheduled by its box", dueAtFor(legacy(2)) === now + 2 * DAY)
}

check("a wait under a day reads in minutes", formatInterval(10 / 1440), "10 мин")
check("half a day reads in hours", formatInterval(0.5), "12 ч")
check("one day reads as one day", formatInterval(1), "1 день")
check("a wait of days reads in days", formatInterval(6), "6 дн.")
check("a wait of weeks reads in days", formatInterval(21), "21 дн.")
check("a long wait reads in months", formatInterval(90), "3 месяца")
check("a year reads in months", formatInterval(365), "12 месяцев")

const stateWith = (cards, { bothWays = false, direction = "recognise" } = {}) => ({
  version: 1,
  deleted: {},
  sets: [setOf(cards.length)],
  folders: [],
  progress: {
    s1: {
      ...emptyProgress(),
      cards: Object.fromEntries(cards.map((card, i) => [progressKey("t" + i, direction), { ...emptyCard(), ...card }])),
    },
  },
  verbProgress: {},
  recent: [],
  settings: { reviewBothWays: bothWays },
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

/* ---------- the two directions of a word ---------- */

{
  check("a direction is part of the key", progressKey("t1", "produce"), "t1|produce")

  const progress = emptyProgress()
  progress.cards[progressKey("t0", "recognise")] = { ...emptyCard(), box: 5, status: "mastered", lastSeen: now }
  ok("one direction does not answer for the other", cardOf(progress, "t0", "produce").status === "new")
  check("each direction keeps its own progress", cardOf(progress, "t0", "recognise").box, 5)
  check("recognition is what a card means by default", cardOf(progress, "t0"), cardOf(progress, "t0", "recognise"))
  check("a word is only as known as its weaker side", weakestCard(progress, "t0", DIRECTIONS).box, 0)
  check("with one direction on, that is the one that counts", weakestCard(progress, "t0", ["recognise"]).box, 5)

  const set = setOf(2)
  const known = progressWith([5, 5])
  check("recognising both words is half of knowing them", masteryFor(set, known, DIRECTIONS).percent, 50)
  check("counted one way round, the same module is finished", masteryFor(set, known, ["recognise"]).percent, 100)
  check("both directions are counted as separate cards", masteryFor(set, known, DIRECTIONS).total, 4)
}

{
  /* Recognition answered long ago, production never. */
  const cards = [{ box: 1, lastSeen: now - 3 * DAY, status: "learning" }]

  const oneWay = stateWith(cards)
  check("with one direction on, only it is scheduled", collectDue(oneWay, now).length, 1)
  check("the other direction is not even offered", collectFresh(oneWay).length, 0)

  const bothWays = stateWith(cards, { bothWays: true })
  const due = collectDue(bothWays, now)
  check("the direction already learnt comes back", due.map((entry) => entry.direction), ["recognise"])
  check(
    "the direction never asked waits with the new cards",
    collectFresh(bothWays).map((entry) => entry.direction),
    ["produce"],
  )
}

{
  /* Answering one way round leaves the other where it was. */
  const state = stateWith([{ box: 3, lastSeen: now - 40 * DAY, interval: 8, ease: 2.5, reps: 3, status: "familiar" }], {
    bothWays: true,
    direction: "produce",
  })
  const due = collectDue(state, now)
  check("production has a schedule of its own", due.map((entry) => entry.direction), ["produce"])
  check("recognition is untouched by it", cardOf(state.progress.s1, "t0", "recognise").lastSeen, 0)
}

/* ---------- progress saved when a card meant one direction ---------- */

{
  const legacy = { t0: { ...emptyCard(), box: 2, lastSeen: now, status: "familiar" } }
  const moved = migrateProgressKeys(legacy)
  check("an old key becomes the recognition card", Object.keys(moved), ["t0|recognise"])
  check("the card itself is carried over whole", moved["t0|recognise"], legacy.t0)

  const current = { "t0|recognise": emptyCard(), "t0|produce": emptyCard() }
  check("keys that already name a direction are left alone", Object.keys(migrateProgressKeys(current)).sort(), [
    "t0|produce",
    "t0|recognise",
  ])

  const mixed = migrateProgressKeys({ t1: emptyCard(), "t2|produce": emptyCard() })
  check("a half-migrated library is finished off", Object.keys(mixed).sort(), ["t1|recognise", "t2|produce"])
}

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
