"use client"

import * as React from "react"
import {
  GENDER_COLORS,
  GENDER_LABELS,
  GENDER_LEGEND,
  GENDER_UNDERLINES,
  GENDER_UNDERLINE_CAPTIONS,
  genderOf,
  isGermanLang,
  type Article,
} from "@/lib/gender"
import { cn } from "@/lib/utils"

/**
 * Gender is shown twice over: in the colour and in the underline.
 *
 * Colour alone fails the readers who need it most — die is red and das is
 * green, the one pair deuteranopia erases. The underline carries the same
 * three values without colour, without taking any width, and it scales with
 * whatever size the text is set in.
 */
function genderStyle(article: Article): React.CSSProperties {
  return {
    color: GENDER_COLORS[article],
    textDecorationLine: "underline",
    textDecorationStyle: GENDER_UNDERLINES[article],
    textDecorationColor: GENDER_COLORS[article],
    /* Relative, so the mark stays legible from a term list to a flashcard. */
    textDecorationThickness: "0.06em",
    textUnderlineOffset: "0.16em",
  }
}

const describe = (article: Article) => `${article} — ${GENDER_LABELS[article]}, ${GENDER_UNDERLINE_CAPTIONS[article]}`

/**
 * A German term marked with its gender.
 *
 * A card that writes its article marks the article and leaves the noun black,
 * which is the convention of German course books. A card that does not — the
 * usual case for words typed or imported by hand — has its gender looked up,
 * and the noun itself is marked, so no noun is left without its gender.
 * Anything that is not a German noun renders untouched.
 */
export function GenderTerm({
  text,
  lang,
  className,
}: {
  text: string
  lang?: string | null
  className?: string
}) {
  const reading = lang === undefined || isGermanLang(lang) ? genderOf(text) : null
  if (!reading) return <span className={className}>{text}</span>

  const marked = reading.source === "written" ? reading.article : reading.noun
  const rest = reading.source === "written" ? <> {reading.noun}</> : null

  return (
    <span className={className}>
      <span style={genderStyle(reading.article)} title={describe(reading.article)}>
        {marked}
      </span>
      {rest}
    </span>
  )
}

/** Explains the three marks once, wherever German cards are shown. */
export function GenderLegend({ className }: { className?: string }) {
  return (
    <ul className={cn("flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground", className)}>
      {GENDER_LEGEND.map(({ article, caption }) => (
        <li key={article} className="flex items-center gap-1.5">
          <span aria-hidden className="size-2 rounded-full" style={{ background: GENDER_COLORS[article] }} />
          <span className="font-bold" style={genderStyle(article)} title={describe(article)}>
            {article}
          </span>
          <span>— {caption} род</span>
        </li>
      ))}
    </ul>
  )
}
