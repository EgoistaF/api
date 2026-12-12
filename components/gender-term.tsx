"use client"

import * as React from "react"
import { GENDER_COLORS, GENDER_LABELS, GENDER_LEGEND, isGermanLang, splitArticle } from "@/lib/gender"
import { cn } from "@/lib/utils"

/**
 * A German term with its article in the colour of its gender.
 * Everything that is not an article renders unchanged, so the component is
 * safe to wrap around any card text in any language.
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
  const parsed = lang === undefined || isGermanLang(lang) ? splitArticle(text) : null
  if (!parsed) return <span className={className}>{text}</span>
  return (
    <span className={className}>
      <span style={{ color: GENDER_COLORS[parsed.article] }} title={GENDER_LABELS[parsed.article]}>
        {parsed.article}
      </span>{" "}
      {parsed.rest}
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
