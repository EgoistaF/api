"use client"

import * as React from "react"
import { GENDER_COLORS, GENDER_LABELS, GENDER_LEGEND, genderOf, isGermanLang } from "@/lib/gender"
import { cn } from "@/lib/utils"

/**
 * A German term in the colour of its gender.
 *
 * A card that writes its article colours the article and leaves the noun
 * black, which is the convention of German course books. A card that does
 * not — the usual case for words typed or imported by hand — has its gender
 * looked up, and the noun itself is coloured, so no noun is left without its
 * gender. Anything that is not a German noun renders untouched.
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

  const color = GENDER_COLORS[reading.article]
  const label = GENDER_LABELS[reading.article]

  if (reading.source === "written") {
    return (
      <span className={className}>
        <span style={{ color }} title={label}>
          {reading.article}
        </span>{" "}
        {reading.noun}
      </span>
    )
  }

  return (
    <span className={className}>
      <span style={{ color }} title={`${reading.article} — ${label}`}>
        {reading.noun}
      </span>
    </span>
  )
}

/** Explains the three colours once, wherever German cards are shown. */
export function GenderLegend({ className }: { className?: string }) {
  return (
    <ul className={cn("flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground", className)}>
      {GENDER_LEGEND.map(({ article, caption }) => (
        <li key={article} className="flex items-center gap-1.5">
          <span aria-hidden className="size-2 rounded-full" style={{ background: GENDER_COLORS[article] }} />
          <span className="font-bold" style={{ color: GENDER_COLORS[article] }}>
            {article}
          </span>
          <span>— {caption} род</span>
        </li>
      ))}
    </ul>
  )
}
