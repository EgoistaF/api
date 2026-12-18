import type { StudySet } from "./types.ts"

/**
 * Taking the cards out of the app as a file.
 *
 * The export button used to copy "термин - перевод" to the clipboard and
 * nothing else, so there was no way to leave with your own data — a clipboard
 * is not a backup, and a phone's clipboard holds one set at most.
 *
 * The delimited formats are written so that the app's own paste-import reads
 * them back: same columns, same quoting. See parseBulkImport in text.ts.
 */

export type ExportFormat = "csv" | "tsv" | "anki"

/** Which column comes first — the same choice the import dialog offers. */
export type ColumnOrder = "term-first" | "definition-first"

export type ExportOptions = {
  format: ExportFormat
  columns: ColumnOrder
  /** A first row naming the columns. Spreadsheets want it; a re-import does not. */
  header: boolean
  /** The module each card came from, as a third column. */
  setColumn: boolean
}

export const FORMAT_LABELS: Record<ExportFormat, string> = {
  csv: "CSV — Excel, Google Таблицы",
  tsv: "TSV — табуляция, любой редактор",
  anki: "Anki — TSV с тегами",
}

const DELIMITER: Record<ExportFormat, string> = { csv: ",", tsv: "\t", anki: "\t" }
const NEWLINE: Record<ExportFormat, string> = { csv: "\r\n", tsv: "\n", anki: "\n" }

export const MIME: Record<ExportFormat, string> = {
  csv: "text/csv;charset=utf-8",
  tsv: "text/tab-separated-values;charset=utf-8",
  anki: "text/tab-separated-values;charset=utf-8",
}

/**
 * Anki reads these lines instead of asking at the import screen. Without them
 * it guesses the separator and files the tag column away as a third field.
 */
const ANKI_PREAMBLE = ["#separator:tab", "#html:false", "#tags column:3"]

/**
 * One value, quoted if it has to be. A field holding the delimiter, a quote or
 * a line break is wrapped in quotes with its own quotes doubled — RFC 4180,
 * which is what spreadsheets expect.
 */
export function quoteCell(value: string, delimiter: string): string {
  const text = value ?? ""
  const needsQuotes =
    text.includes(delimiter) || text.includes('"') || /[\r\n]/.test(text) || text !== text.trim()
  return needsQuotes ? `"${text.replace(/"/g, '""')}"` : text
}

/** One row, already quoted. */
export function toRow(cells: string[], delimiter: string): string {
  return cells.map((cell) => quoteCell(cell, delimiter)).join(delimiter)
}

function headerFor(options: ExportOptions): string[] {
  const pair = options.columns === "term-first" ? ["Термин", "Перевод"] : ["Перевод", "Термин"]
  return options.setColumn || options.format === "anki" ? [...pair, "Модуль"] : pair
}

/** The cards of `sets` as the text of one file. */
export function buildExport(sets: StudySet[], options: ExportOptions): string {
  const delimiter = DELIMITER[options.format]
  const newline = NEWLINE[options.format]
  /* Anki's third column is the tag, which is what keeps the modules apart. */
  const withSet = options.setColumn || options.format === "anki"

  const lines: string[] = []
  if (options.format === "anki") lines.push(...ANKI_PREAMBLE)
  /* A third column with no name is a riddle in a spreadsheet, and on the way
     back in there is nothing to tell the import that it is not a translation —
     so a module column always brings its header. */
  if ((options.header || withSet) && options.format !== "anki") lines.push(toRow(headerFor(options), delimiter))

  for (const set of sets) {
    for (const term of set.terms) {
      const pair = options.columns === "term-first" ? [term.term, term.definition] : [term.definition, term.term]
      lines.push(toRow(withSet ? [...pair, tagFor(set, options.format)] : pair, delimiter))
    }
  }
  return lines.join(newline) + (lines.length ? newline : "")
}

/**
 * The module's name for the third column. Anki tags cannot hold spaces — a
 * tag with one in it silently becomes two tags — so there they are underscores.
 */
export function tagFor(set: StudySet, format: ExportFormat): string {
  if (format !== "anki") return set.title
  const tag = set.title.trim().replace(/\s+/g, "_").replace(/[,"]/g, "")
  return tag || "QuizMaster"
}

const EXTENSION: Record<ExportFormat, string> = { csv: "csv", tsv: "tsv", anki: "txt" }

/** A file name that says what is inside it without being opened. */
export function exportFilename(sets: StudySet[], format: ExportFormat, today = new Date()): string {
  const date = today.toISOString().slice(0, 10)
  const base =
    sets.length === 1
      ? slug(sets[0].title) || "module"
      : `quizmaster-library-${sets.length}`
  return `${base}-${date}.${EXTENSION[format]}`
}

/** A file name a download folder, a zip tool and a Windows share all accept. */
function slug(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50)
}

/** How many cards the file will hold, for the button that downloads it. */
export function cardCount(sets: StudySet[]): number {
  return sets.reduce((total, set) => total + set.terms.length, 0)
}

/** Excel reads a UTF-8 file as the local code page unless it starts with a mark. */
export function fileBody(text: string, format: ExportFormat): string {
  return format === "csv" ? "\ufeff" + text : text
}
