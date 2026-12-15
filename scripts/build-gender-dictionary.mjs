/**
 * Writes lib/gender-dictionary.ts from the nouns of the built-in course.
 *
 * Every noun in the course is written with its article, so the course is
 * already a checked gender list — far safer than a list typed from memory.
 * Run with: npm run gender:dict (and `npm run check` verifies it is current).
 */
import { writeFileSync } from "node:fs"
import path from "node:path"
import { buildDictionary, serializeDictionary } from "./gender-dictionary-source.mjs"

const target = path.resolve(import.meta.dirname, "../lib/gender-dictionary.ts")
const dictionary = await buildDictionary()
writeFileSync(target, serializeDictionary(dictionary))
console.log(`wrote ${Object.keys(dictionary).length} nouns to lib/gender-dictionary.ts`)
