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
