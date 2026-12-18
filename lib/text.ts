import { splitArticle, type Article } from "./gender.ts"

/** Punctuation and placeholder marks that never change the meaning of an answer. */
const PUNCT = /[.,/#!$%^&*;:{}=\-_`~()[\]"'?¿¡«»„“”’‘‚…–—·|]/g

export function stripAccents(value: string) {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "")
}

export function normalizeAnswer(value: string, accentInsensitive = true) {
  let out = value.toLowerCase().trim()
  out = out.replace(/\s+/g, " ")
  out = out.replace(PUNCT, "")
  out = out.replace(/\s+/g, " ").trim()
  out = out.replace(/^(a|an|the|el|la|los|las|le|la|les|der|die|das|to)\s+/i, "")
  if (accentInsensitive) out = stripAccents(out)
  return out
}

/**
 * Damerau-Levenshtein distance (optimal string alignment).
 * Swapping two neighbouring letters — the most common typing slip —
 * costs one edit, not two.
 */
export function editDistance(a: string, b: string) {
  if (a === b) return 0
  if (!a.length) return b.length
  if (!b.length) return a.length
  let beforePrev = new Array<number>(b.length + 1).fill(0)
  let prev = new Array<number>(b.length + 1)
  let curr = new Array<number>(b.length + 1)
  for (let j = 0; j <= b.length; j++) prev[j] = j
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      let best = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        best = Math.min(best, beforePrev[j - 2] + 1)
      }
      curr[j] = best
    }
    const recycled = beforePrev
    beforePrev = prev
    prev = curr
    curr = recycled
  }
  return prev[b.length]
}

/**
 * "missing-article" and "wrong-article" are only reached for German nouns
 * graded with the article required. A missing article still counts as
 * knowing the word; a wrong one does not, because the gender is part of it.
 */
export type GradeResult = "correct" | "typo" | "missing-article" | "wrong-article" | "wrong"

/** Whether a verdict still counts as knowing the card. */
export function isPassingGrade(result: GradeResult) {
  return result === "correct" || result === "typo" || result === "missing-article"
}

/** Splits an answer into the alternatives it offers: "a / b", "a, b", "a или b". */
const ALT_SPLIT = /[,;/]|\sили\s|\sor\s/gi

/** Text in brackets is an optional hint, never part of the answer. */
function stripHints(value: string) {
  return value.replace(/\([^)]*\)/g, " ")
}

/**
 * Every spelling that counts as the right answer:
 * the full text, the full text without bracketed hints,
 * and each alternative on its own.
 */
function expectedVariants(expected: string, accentInsensitive: boolean) {
  const variants = new Set<string>()
  const push = (raw: string) => {
    const normalized = normalizeAnswer(raw, accentInsensitive)
    if (normalized) variants.add(normalized)
  }
  push(expected)
  push(stripHints(expected))
  for (const part of expected.split(ALT_SPLIT)) {
    push(part)
    push(stripHints(part))
  }
  return Array.from(variants)
}

/** Canonical key of a multi-part answer, so the order of alternatives does not matter. */
function partsKey(value: string, accentInsensitive: boolean) {
  const parts = value
    .split(ALT_SPLIT)
    .map((part) => normalizeAnswer(stripHints(part), accentInsensitive))
    .filter(Boolean)
  return parts.length > 1 ? parts.slice().sort().join("|") : ""
}

/** One accepted spelling, with its German article kept apart from the noun. */
type ArticleVariant = { article: Article | null; core: string }

/**
 * Every accepted spelling, with a leading der/die/das held separately
 * instead of being normalised away.
 */
function expectedArticleVariants(expected: string, accentInsensitive: boolean) {
  const variants: ArticleVariant[] = []
  const seen = new Set<string>()
  const push = (raw: string) => {
    const split = splitArticle(raw)
    const article = split?.article ?? null
    const core = normalizeAnswer(split ? split.rest : raw, accentInsensitive)
    if (!core) return
    const key = `${article ?? ""}|${core}`
    if (seen.has(key)) return
    seen.add(key)
    variants.push({ article, core })
  }
  push(expected)
  push(stripHints(expected))
  for (const part of expected.split(ALT_SPLIT)) {
    push(part)
    push(stripHints(part))
  }
  return variants
}

/**
 * Grades a German noun whose expected answer writes its article.
 *
 * The article is graded with the noun: "der Haus" for "das Haus" is a wrong
 * answer, not a right one with a detail missing. Leaving the article out
 * altogether is its own, softer verdict — the noun was recalled, the gender
 * simply was not written down.
 */
function gradeWithArticle(input: string, variants: ArticleVariant[], accentInsensitive: boolean): GradeResult {
  const split = splitArticle(input)
  const givenArticle = split?.article ?? null
  const given = normalizeAnswer(split ? split.rest : input, accentInsensitive)
  if (!given) return "wrong"

  let missing = false
  let mismatched = false
  for (const variant of variants) {
    const tolerance = variant.core.length <= 4 ? 0 : variant.core.length <= 8 ? 1 : 2
    const exact = given === variant.core
    const near = !exact && tolerance > 0 && editDistance(given, variant.core) <= tolerance
    if (!exact && !near) continue
    /* A variant that writes no article — a plural form, say — asks for none. */
    if (variant.article === null || variant.article === givenArticle) return exact ? "correct" : "typo"
    if (givenArticle === null) missing = true
    else mismatched = true
  }
  if (missing) return "missing-article"
  if (mismatched) return "wrong-article"
  return "wrong"
}

/**
 * Grades a typed answer.
 *
 * Counts as correct: the whole answer as written, any single alternative,
 * the alternatives in any order, and the answer without bracketed hints.
 * Counts as a typo: one or two characters away from any of those.
 *
 * With `requireArticle`, a German noun whose answer writes der/die/das is
 * graded together with its article; every other language keeps the lenient
 * rule, where a leading article is optional.
 */
export function gradeAnswer(input: string, expected: string, accentInsensitive = true, requireArticle = true): GradeResult {
  const given = normalizeAnswer(input, accentInsensitive)
  if (!given) return "wrong"

  if (requireArticle) {
    const strict = expectedArticleVariants(expected, accentInsensitive)
    if (strict.some((variant) => variant.article)) return gradeWithArticle(input, strict, accentInsensitive)
  }

  const variants = expectedVariants(expected, accentInsensitive)
  if (!variants.length) return "wrong"
  if (variants.includes(given)) return "correct"

  const expectedKey = partsKey(expected, accentInsensitive)
  if (expectedKey && partsKey(input, accentInsensitive) === expectedKey) return "correct"

  for (const variant of variants) {
    const tolerance = variant.length <= 4 ? 0 : variant.length <= 8 ? 1 : 2
    if (tolerance > 0 && editDistance(given, variant) <= tolerance) return "typo"
  }
  return "wrong"
}

/** Short note shown under the input so the expected format is never a guessing game. */
export function answerHint(expected: string): string | null {
  const alternatives = expected.split(ALT_SPLIT).filter((part) => part.trim()).length
  if (alternatives > 1) return "Достаточно одного варианта — писать все через « / » не обязательно"
  if (/\([^)]*\)/.test(expected)) return "Текст в скобках можно не писать"
  if (/[…]|\.\.\./.test(expected)) return "Многоточие в конце писать не нужно"
  return null
}

export type ParsedPair = { term: string; definition: string }

/** The column names the app's own export writes, so a pasted file loses them. */
const HEADER_WORDS = ["термин", "перевод", "модуль", "term", "definition", "set"]

export function parseBulkImport(
  raw: string,
  rowSep: "newline" | "semicolon",
  colSep: "tab" | "comma" | "dash" | "custom",
  custom = "",
  /** Columns to keep. 2 drops a third one holding a tag or a module name. */
  columns = Infinity,
): ParsedPair[] {
  /* A spreadsheet writes UTF-8 with a byte-order mark; it is not part of the word. */
  const text = raw.replace(/^\ufeff/, "")
  const rows = splitRows(text, rowSep, colSep, custom)
  const pairs = rows
    .map((row) => {
      const cells = Number.isFinite(columns) ? row.slice(0, Math.max(2, columns)) : row
      const term = (cells.shift() ?? "").trim()
      /* Anything past the second column joins the definition, as it always has. */
      const definition = cells.join(" ").trim()
      return { term, definition }
    })
    .filter((pair) => pair.term || pair.definition)
  return pairs.length && isHeaderRow(pairs[0]) ? pairs.slice(1) : pairs
}

function isHeaderRow(pair: ParsedPair): boolean {
  const term = pair.term.toLowerCase()
  const definition = pair.definition.toLowerCase().split(/\s+/)[0] ?? ""
  return HEADER_WORDS.includes(term) && HEADER_WORDS.includes(definition)
}

/**
 * The rows, each already split into cells.
 *
 * A single-character delimiter is scanned rather than split on, so that a
 * quoted field keeps the commas, quotes and line breaks inside it — which is
 * how a spreadsheet writes it, and how this app's own export does. The dash
 * form has no quoting to speak of and is split as it always was.
 */
function splitRows(text: string, rowSep: "newline" | "semicolon", colSep: "tab" | "comma" | "dash" | "custom", custom: string): string[][] {
  const column = colSep === "tab" ? "\t" : colSep === "comma" ? "," : colSep === "custom" ? custom || "\t" : ""
  if (!column || column.length !== 1) {
    const rowDelim = rowSep === "newline" ? /\r?\n/ : /;/
    const colDelim = colSep === "dash" ? /\s[-–—]\s|\t/ : new RegExp(escapeRegExp(column || "\t"))
    return text
      .split(rowDelim)
      .map((row) => row.trim())
      .filter(Boolean)
      .map((row) => row.split(colDelim))
  }

  const rows: string[][] = []
  let cells: string[] = []
  let cell = ""
  let quoted = false
  let fresh = true /* at the start of a cell, where a quote opens a quoted field */

  const endCell = () => {
    cells.push(cell)
    cell = ""
    fresh = true
  }
  const endRow = () => {
    endCell()
    if (cells.some((value) => value.trim())) rows.push(cells.map((value) => value.trim()))
    cells = []
  }

  for (let at = 0; at < text.length; at += 1) {
    const char = text[at]
    if (quoted) {
      if (char === '"') {
        if (text[at + 1] === '"') {
          cell += '"'
          at += 1
        } else quoted = false
      } else cell += char
      continue
    }
    if (char === '"' && fresh) {
      quoted = true
      fresh = false
      continue
    }
    if (char === column) {
      endCell()
      continue
    }
    if (rowSep === "newline" ? char === "\n" : char === ";") {
      /* \r\n: the carriage return belongs to the line break, not to the word. */
      if (cell.endsWith("\r")) cell = cell.slice(0, -1)
      endRow()
      continue
    }
    cell += char
    fresh = false
  }
  if (cell || cells.length) endRow()
  return rows
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

export function shuffle<T>(items: T[]): T[] {
  const out = items.slice()
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

export function pickRandom<T>(items: T[], count: number, exclude?: (item: T) => boolean): T[] {
  const pool = exclude ? items.filter((item) => !exclude(item)) : items.slice()
  return shuffle(pool).slice(0, count)
}

export function plural(count: number, one: string, few: string, many: string) {
  const mod10 = count % 10
  const mod100 = count % 100
  if (mod10 === 1 && mod100 !== 11) return one
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return few
  return many
}

export function formatTime(ms: number) {
  const total = Math.max(0, Math.round(ms / 100) / 10)
  const minutes = Math.floor(total / 60)
  const seconds = (total % 60).toFixed(1)
  if (minutes > 0) return `${minutes}:${seconds.padStart(4, "0")}`
  return `${seconds} с`
}

export function relativeDate(timestamp: number) {
  const diff = Date.now() - timestamp
  const minute = 60_000
  const hour = 60 * minute
  const day = 24 * hour
  if (diff < minute) return "только что"
  if (diff < hour) {
    const value = Math.floor(diff / minute)
    return `${value} ${plural(value, "минуту", "минуты", "минут")} назад`
  }
  if (diff < day) {
    const value = Math.floor(diff / hour)
    return `${value} ${plural(value, "час", "часа", "часов")} назад`
  }
  if (diff < 30 * day) {
    const value = Math.floor(diff / day)
    return `${value} ${plural(value, "день", "дня", "дней")} назад`
  }
  return new Date(timestamp).toLocaleDateString("ru-RU", { day: "numeric", month: "short", year: "numeric" })
}

/**
 * What a file picked for import looks like: which separator it uses, and the
 * text with the lines Anki puts at the top taken off.
 *
 * Guessing beats asking here — a learner who has just exported a file knows it
 * holds their words, not whether it is comma- or tab-separated.
 */
export function sniffImport(raw: string): {
  text: string
  colSep: "tab" | "comma" | "dash"
  rowSep: "newline"
  /** 2 when the file says its third column is a tag or a module, else Infinity. */
  columns: number
} {
  const text = raw
    .replace(/^\ufeff/, "")
    .split(/\r?\n/)
    /* Anki's own header lines: "#separator:tab", "#tags column:3". */
    .filter((line) => !/^#[a-z]+[a-z ]*:/i.test(line))
    .join("\n")
    .trim()
  const line = text.split(/\r?\n/).find((row) => row.trim()) ?? ""
  const colSep = line.includes("\t") ? "tab" : line.includes(",") ? "comma" : "dash"
  /* Anki says so outright; this app's own table says so in its header. */
  const declaresTags = /^#tags column:\s*\d+/im.test(raw)
  const separator = colSep === "tab" ? "\t" : ","
  const named = line.split(separator).length > 2 && /(модуль|set)"?$/i.test(line.trim())
  return { text, colSep, rowSep: "newline", columns: declaresTags || named ? 2 : Infinity }
}
