/**
 * Grammatical gender of German nouns.
 *
 * One colour stands for one article everywhere in the app, so a learner
 * picks the gender up from the look of a card long before they can recall
 * the rule: masculine is blue, feminine is red, neuter is green.
 */

export type Article = "der" | "die" | "das"

export const ARTICLES: Article[] = ["der", "die", "das"]

/** Follows the theme: each token has a light and a dark value. */
export const GENDER_COLORS: Record<Article, string> = {
  der: "var(--gender-m)",
  die: "var(--gender-f)",
  das: "var(--gender-n)",
}

/**
 * The second, colourless mark of gender.
 *
 * Red and green are the pair deuteranopia takes away, and that is die against
 * das — about one man in twelve would have had nothing else to go on. Each
 * article now also carries its own underline, which costs no width, survives
 * a screenshot in greyscale, and scales with the text.
 */
export const GENDER_UNDERLINES: Record<Article, "solid" | "double" | "dotted"> = {
  der: "solid",
  die: "double",
  das: "dotted",
}

/** Said in words, for the legend and for anything hovered. */
export const GENDER_UNDERLINE_CAPTIONS: Record<Article, string> = {
  der: "сплошное подчёркивание",
  die: "двойное подчёркивание",
  das: "пунктирное подчёркивание",
}

export const GENDER_LABELS: Record<Article, string> = {
  der: "мужской род",
  die: "женский род",
  das: "средний род",
}

/** Short caption for the legend, in the learner's language. */
export const GENDER_LEGEND: { article: Article; caption: string }[] = [
  { article: "der", caption: "мужской" },
  { article: "die", caption: "женский" },
  { article: "das", caption: "средний" },
]

import { GENDER_DICTIONARY } from "./gender-dictionary.ts"

const LEADING_ARTICLE = /^(der|die|das)(\s+)(\S.*)$/i

/**
 * Splits a term into its article and the rest of the text.
 * Returns null when the text does not start with one, which is the case for
 * verbs, adjectives, phrases and every non-German card.
 */
export function splitArticle(text: string): { article: Article; rest: string } | null {
  const match = LEADING_ARTICLE.exec(text.trim())
  if (!match) return null
  return { article: match[1].toLowerCase() as Article, rest: match[3] }
}

/** The article a term carries, or null when it carries none. */
export function articleOf(text: string): Article | null {
  return splitArticle(text)?.article ?? null
}

/** A card only shows gender colours when its language is German. */
export function isGermanLang(lang?: string | null) {
  return !!lang && lang.toLowerCase().startsWith("de")
}

/* ---------- Gender without a written article ---------- */

/**
 * Endings that settle a noun's gender on their own. Only endings that hold
 * almost without exception are listed: a wrong colour would teach a wrong
 * gender, which is worse than no colour at all. "-e" and plain "-er" are
 * left out for that reason (der Name, die Mutter, das Fenster).
 */
const SUFFIX_RULES: { ending: string; article: Article }[] = [
  { ending: "ung", article: "die" },
  { ending: "heit", article: "die" },
  { ending: "keit", article: "die" },
  { ending: "schaft", article: "die" },
  { ending: "tion", article: "die" },
  { ending: "sion", article: "die" },
  { ending: "tät", article: "die" },
  { ending: "ik", article: "die" },
  { ending: "enz", article: "die" },
  { ending: "anz", article: "die" },
  { ending: "ei", article: "die" },
  { ending: "ie", article: "die" },
  { ending: "chen", article: "das" },
  { ending: "lein", article: "das" },
  { ending: "ment", article: "das" },
  { ending: "tum", article: "das" },
  { ending: "um", article: "das" },
  { ending: "nis", article: "das" },
  { ending: "ismus", article: "der" },
  { ending: "ling", article: "der" },
  { ending: "ant", article: "der" },
  { ending: "ent", article: "der" },
  { ending: "ist", article: "der" },
  { ending: "eur", article: "der" },
  { ending: "or", article: "der" },
]

/** Words the endings above would get wrong. */
const SUFFIX_EXCEPTIONS: Record<string, Article> = {
  reichtum: "der",
  irrtum: "der",
  kenntnis: "die",
  erlaubnis: "die",
  zeugnis: "das",
  moment: "der",
  konsument: "der",
  patient: "der",
  musik: "die",
  elektriker: "der",
  // Words the compound rule below would get wrong: their last part is a noun
  // of another gender (die Antwort is not das Wort, das Urteil not der Teil).
  antwort: "die",
  urteil: "das",
  abteil: "das",
  geschäft: "das",
}

/** Where a gender came from, so a guess can be told from a certainty. */
export type GenderSource = "written" | "known" | "rule"

export type GenderReading = { article: Article; source: GenderSource; noun: string }

/** Lower-cased head word of a card: "Haus, Häuser" -> "haus". */
function singleNoun(text: string): string | null {
  const head = text.trim().replace(/\s*[,;(].*$/, "").trim()
  if (!head || /\s/.test(head)) return null
  if (!/^[A-ZÄÖÜ][\wÄÖÜäöüß-]*$/.test(head)) return null
  return head.toLowerCase()
}

/**
 * The last part of a compound decides its gender: Haustür is die Tür.
 * Both parts must be long enough to be words, and the longest prefix is tried
 * first so the tail found is the shortest real word, not a piece of one.
 */
function compoundGender(key: string): Article | null {
  for (let start = 3; start <= key.length - 3; start++) {
    const tail = key.slice(start)
    const hit = SUFFIX_EXCEPTIONS[tail] ?? GENDER_DICTIONARY[tail]
    if (hit) return hit
  }
  return null
}

function ruleGender(key: string): Article | null {
  const exception = SUFFIX_EXCEPTIONS[key]
  if (exception) return exception
  let best: { ending: string; article: Article } | null = null
  for (const rule of SUFFIX_RULES) {
    if (!key.endsWith(rule.ending)) continue
    if (key.length <= rule.ending.length) continue
    if (!best || rule.ending.length > best.ending.length) best = rule
  }
  return best?.article ?? null
}

/**
 * The gender of a card, whether or not it is written down.
 *
 * A written article always wins. Otherwise the card has to be a single
 * capitalised word — a German noun and nothing else — and its gender is
 * looked up in the course, then in the course by the last part of the
 * compound, then in the endings that settle it. Anything else reads as null,
 * so phrases, verbs and other languages are never coloured.
 */
export function genderOf(text: string): GenderReading | null {
  const written = splitArticle(text)
  if (written) return { article: written.article, source: "written", noun: written.rest }

  const key = singleNoun(text)
  if (!key) return null
  const noun = text.trim()

  const known = SUFFIX_EXCEPTIONS[key] ?? GENDER_DICTIONARY[key]
  if (known) return { article: known, source: "known", noun }

  const compound = compoundGender(key)
  if (compound) return { article: compound, source: "rule", noun }

  const byRule = ruleGender(key)
  if (byRule) return { article: byRule, source: "rule", noun }

  return null
}

/**
 * Cards that are German nouns with a known gender but no article written
 * down — the ones a learner typed or imported by hand. Returned with the
 * text they would carry once the article is filled in.
 */
export function cardsMissingArticle<T extends { id: string; term: string }>(terms: T[]) {
  const out: { id: string; from: string; to: string }[] = []
  for (const card of terms) {
    const reading = genderOf(card.term)
    if (!reading || reading.source === "written") continue
    out.push({ id: card.id, from: card.term, to: `${reading.article} ${card.term.trim()}` })
  }
  return out
}
