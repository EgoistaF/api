/**
 * Checks that cards can leave the app and come back.
 *
 * The round trip is the whole point: a file this app writes has to be a file
 * this app reads, or the export is a dead end dressed up as a feature. Every
 * format here is written, then parsed back with the app's own import, and the
 * cards are compared one by one. Run with: npm run check
 */
import { buildExport, cardCount, exportFilename, fileBody, quoteCell, tagFor, toRow } from "../lib/export.ts"
import { parseBulkImport, sniffImport } from "../lib/text.ts"

let passed = 0
const failures = []

const check = (name, got, want) => {
  const a = JSON.stringify(got)
  const b = JSON.stringify(want)
  if (a === b) passed += 1
  else failures.push(`${name}: ${a}, expected ${b}`)
}

const makeSet = (title, pairs) => ({
  id: "s_" + title,
  title,
  description: "",
  folderId: null,
  createdAt: 0,
  updatedAt: 0,
  termLang: "de-DE",
  defLang: "ru-RU",
  author: "you",
  terms: pairs.map(([term, definition], index) => ({ id: `t${index}`, term, definition, starred: false })),
})

/* Awkward on purpose: a comma, a quote, a tab, a line break, spaces at the edges. */
const TRICKY = [
  ["der Tisch, -e", "стол"],
  ['das "Haus"', "дом, здание"],
  ["die Lampe", "лампа\tсветильник"],
  ["der Stuhl", "стул\nтабурет"],
  ["  das Fenster  ", "окно"],
]
const german = makeSet("Немецкий · быт", TRICKY)
const verbs = makeSet("Глаголы", [["gehen", "идти"], ["sehen", "видеть"]])

const options = (patch = {}) => ({ format: "csv", columns: "term-first", header: false, setColumn: false, ...patch })

/* ---------- one value at a time ---------- */

check("a plain value is left alone", quoteCell("стол", ","), "стол")
check("a comma is quoted", quoteCell("стол, столик", ","), '"стол, столик"')
check("a quote is doubled", quoteCell('das "Haus"', ","), '"das ""Haus"""')
check("a line break is quoted", quoteCell("стул\nтабурет", ","), '"стул\nтабурет"')
check("edge spaces are kept by quoting", quoteCell(" окно ", ","), '" окно "')
check("a tab is nothing special in a CSV", quoteCell("a\tb", ","), "a\tb")
check("…but it is in a TSV", quoteCell("a\tb", "\t"), '"a\tb"')
check("a row joins its cells", toRow(["a", "b, c"], ","), 'a,"b, c"')

/* ---------- the round trip ---------- */

const roundTrip = (sets, patch) => {
  const text = buildExport(sets, options(patch))
  const sniffed = sniffImport(text)
  return parseBulkImport(sniffed.text, sniffed.rowSep, sniffed.colSep, "", sniffed.columns)
}
const asPairs = (sets) => sets.flatMap((set) => set.terms.map((term) => ({ term: term.term.trim(), definition: term.definition.trim() })))
const flipped = (sets) =>
  sets.flatMap((set) => set.terms.map((term) => ({ term: term.definition.trim(), definition: term.term.trim() })))

check("CSV comes back card for card", roundTrip([german]), asPairs([german]))
check("TSV comes back card for card", roundTrip([german], { format: "tsv" }), asPairs([german]))
check("a header row is not a card", roundTrip([german], { header: true }), asPairs([german]))
check("the columns can be the other way round", roundTrip([german], { columns: "definition-first" }), flipped([german]))
check("the whole library comes back", roundTrip([german, verbs], { setColumn: true }), asPairs([german, verbs]))
check("so does an Anki file", roundTrip([german, verbs], { format: "anki" }), asPairs([german, verbs]))

/* ---------- what each format looks like ---------- */

const csv = buildExport([german], options())
check("CSV rows end the way a spreadsheet expects", csv.includes("\r\n"), true)
check("a comma in a value did not split the row", csv.split("\r\n").filter(Boolean).length, TRICKY.length)
check("Excel is told the file is UTF-8", fileBody("a,b", "csv").charCodeAt(0), 0xfeff)
check("and no other format carries the mark", fileBody("a\tb", "tsv"), "a\tb")

const anki = buildExport([german, verbs], options({ format: "anki" }))
const ankiLines = anki.split("\n").filter(Boolean)
check("Anki is told the separator and where the tags are", ankiLines.slice(0, 3), [
  "#separator:tab",
  "#html:false",
  "#tags column:3",
])
check("every Anki row carries its module as a tag", ankiLines[3].split("\t")[2], "Немецкий_·_быт")
check("a tag never holds a space", tagFor(german, "anki").includes(" "), false)
check("outside Anki the module keeps its name", tagFor(german, "csv"), "Немецкий · быт")
check("an untitled module still gets a tag", tagFor({ ...german, title: "  " }, "anki"), "QuizMaster")

const header = buildExport([german], options({ header: true, columns: "definition-first" })).split("\r\n")[0]
check("the header follows the column order", header, "Перевод,Термин")

/* ---------- names and counts ---------- */

const day = new Date("2026-03-04T10:00:00Z")
check("one module is named after itself", exportFilename([german], "csv", day), "немецкий-быт-2026-03-04.csv")
check("a TSV says so", exportFilename([german], "tsv", day), "немецкий-быт-2026-03-04.tsv")
check("an Anki file is a .txt, as Anki wants", exportFilename([german], "anki", day), "немецкий-быт-2026-03-04.txt")
check("the library is named by its size", exportFilename([german, verbs], "csv", day), "quizmaster-library-2-2026-03-04.csv")
check("a module of punctuation still has a name", exportFilename([makeSet("!!!", [])], "csv", day), "module-2026-03-04.csv")
check("the count is over every module", cardCount([german, verbs]), TRICKY.length + 2)
check("nothing to export is an empty file", buildExport([], options()), "")

/* ---------- what a picked file is taken to be ---------- */

check("a tab file is read as a tab file", sniffImport("a\tb\n").colSep, "tab")
check("a comma file as a comma file", sniffImport("a,b\n").colSep, "comma")
check("anything else as the dash form", sniffImport("a - b\n").colSep, "dash")
check("Anki's own header lines are not cards", sniffImport("#separator:tab\nder Tisch\tстол\n").text, "der Tisch\tстол")
check("a declared tag column is dropped", sniffImport("#tags column:3\na\tb\tc\n").columns, 2)
check("and so is a named module column", sniffImport("Термин,Перевод,Модуль\na,b,c\n").columns, 2)
check("a two-column file keeps both", sniffImport("a,b\n").columns, Infinity)

/* ---------- report ---------- */

console.log(`${passed} export checks passed`)
if (failures.length) {
  console.error(`\n${failures.length} failed:`)
  failures.slice(0, 30).forEach((line) => console.error("  " + line))
  process.exit(1)
}
