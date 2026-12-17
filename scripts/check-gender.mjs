/**
 * Checks the gender helpers: that the generated dictionary still matches the
 * course, that the suffix rules agree with every noun the course spells out,
 * and that nothing which is not a noun is given a gender. Run with: npm run check
 */
import { readFileSync } from "node:fs"
import path from "node:path"
import { buildDictionary, serializeDictionary } from "./gender-dictionary-source.mjs"
import {
  ARTICLES,
  GENDER_COLORS,
  GENDER_LEGEND,
  GENDER_UNDERLINE_CAPTIONS,
  GENDER_UNDERLINES,
  genderOf,
  splitArticle,
} from "../lib/gender.ts"
import { A1_PACKS } from "../lib/catalog/a1.ts"
import { A2_PACKS } from "../lib/catalog/a2.ts"
import { B1_PACKS } from "../lib/catalog/b1.ts"
import { B2_PACKS } from "../lib/catalog/b2.ts"
import { C1_PACKS } from "../lib/catalog/c1.ts"

const COURSE = [...A1_PACKS, ...A2_PACKS, ...B1_PACKS, ...B2_PACKS, ...C1_PACKS]

let passed = 0
const failures = []
const check = (ok, message) => (ok ? (passed += 1) : failures.push(message))

/* The generated file is current. */
const target = path.resolve(import.meta.dirname, "../lib/gender-dictionary.ts")
const expected = serializeDictionary(await buildDictionary())
check(
  readFileSync(target, "utf8") === expected,
  "lib/gender-dictionary.ts is out of date — run: npm run gender:dict",
)

/* A written article always wins, whatever the rules would say. */
for (const pack of COURSE) {
  for (const [term] of pack.pairs) {
    const written = splitArticle(term)
    if (!written) continue
    const got = genderOf(term)
    check(
      got?.article === written.article && got.source === "written",
      `"${term}" is written as ${written.article} but reads as ${got?.article ?? "none"}`,
    )
  }
}

/* Stripped of its article, every course noun is still recognised, and right. */
let recognised = 0
let bare = 0
for (const pack of COURSE) {
  for (const [term] of pack.pairs) {
    const written = splitArticle(term)
    if (!written) continue
    const noun = written.rest.replace(/,.*$/, "").trim()
    if (/\s/.test(noun)) continue
    bare += 1
    const got = genderOf(noun)
    if (got) recognised += 1
    check(!got || got.article === written.article, `"${noun}" is ${written.article} but reads as ${got?.article}`)
  }
}
check(recognised / bare > 0.98, `only ${recognised}/${bare} course nouns are recognised without their article`)

/* Words that are not nouns never get a colour. */
for (const word of ["bleiben", "zu Hause bleiben", "gehen", "schnell", "Wie geht es dir?", "Guten Morgen", "ich", "null", "Montag Dienstag"]) {
  check(genderOf(word) === null, `"${word}" is not a noun to colour, but reads as ${genderOf(word)?.article}`)
}

/* The rules carry words the course never lists. */
for (const [word, article] of [
  ["Bewerbung", "die"],
  ["Mädchen", "das"],
  ["Kapitalismus", "der"],
  ["Dokument", "das"],
  ["Flüssigkeit", "die"],
  ["Lehrling", "der"],
]) {
  const got = genderOf(word)
  check(got?.article === article, `"${word}" should read as ${article}, got ${got?.article ?? "none"}`)
}

/* A compound takes the gender of its last part, traps included. */
for (const [word, article] of [
  ["Haustür", "die"],
  ["Gartenhaus", "das"],
  ["Stadtplan", "der"],
  ["Krankenhaus", "das"],
  ["Bahnhofsplatz", "der"],
  ["Hauptstadt", "die"],
  ["Arbeitszimmer", "das"],
  ["Nachbarkind", "das"],
  ["Lieblingsfarbe", "die"],
  ["Sommerabend", "der"],
  ["Antwort", "die"],
  ["Urteil", "das"],
  ["Vorteil", "der"],
  ["Geschäft", "das"],
]) {
  const got = genderOf(word)
  check(got?.article === article, `"${word}" should read as ${article}, got ${got?.article ?? "none"}`)
}

/* Gender is never carried by colour alone: die is red and das is green. */
{
  const underlines = ARTICLES.map((article) => GENDER_UNDERLINES[article])
  check(underlines.every(Boolean), "an article has no underline of its own")
  check(new Set(underlines).size === ARTICLES.length, `the underlines repeat: ${underlines.join(", ")}`)
  const colors = ARTICLES.map((article) => GENDER_COLORS[article])
  check(new Set(colors).size === ARTICLES.length, "the colours repeat")
  for (const article of ARTICLES) {
    check(Boolean(GENDER_UNDERLINE_CAPTIONS[article]), `${article} has no wording for its underline`)
  }
  check(GENDER_LEGEND.length === ARTICLES.length, "the legend does not cover every article")
  check(
    GENDER_LEGEND.every((entry) => ARTICLES.includes(entry.article)),
    "the legend names an article that does not exist",
  )
}

console.log(failures.length ? failures.join("\n") : `all ${passed} gender checks passed`)
process.exit(failures.length ? 1 : 0)
