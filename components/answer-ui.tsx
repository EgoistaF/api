"use client"

import * as React from "react"
import { Check, CornerDownLeft, Lightbulb, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { GenderTerm } from "@/components/gender-term"
import type { GradeResult } from "@/lib/text"
import type { ReviewGrade } from "@/lib/srs"
import { cn } from "@/lib/utils"

export type Verdict = "idle" | GradeResult

/**
 * A polite live region, for everything that happens without the focus moving:
 * the verdict on an answer, and the next question taking the place of the one
 * just answered. Polite, never assertive — assertive cuts the question off
 * mid-sentence, which is worse than saying nothing.
 *
 * It is mounted whether or not it has anything to say: a region that appears
 * together with its text is not reliably read out.
 */
export function LiveStatus({ message }: { message: string }) {
  return (
    <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
      {message}
    </div>
  )
}

export type Choice = { id: string; label: string }

export function ChoiceGrid({
  options,
  answerId,
  selectedId,
  disabled,
  onSelect,
  lang,
}: {
  options: Choice[]
  answerId: string
  selectedId: string | null
  disabled: boolean
  onSelect: (id: string) => void
  /** Language of the options, so German articles carry their gender colour. */
  lang?: string | null
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {options.map((option, position) => {
        const isAnswer = option.id === answerId
        const isPicked = option.id === selectedId
        const reveal = disabled && (isAnswer || isPicked)
        return (
          <button
            key={option.id}
            type="button"
            disabled={disabled}
            onClick={() => onSelect(option.id)}
            className={cn(
              "flex min-h-[4.5rem] items-center gap-3 rounded-xl border-2 bg-card p-4 text-left font-semibold transition-all",
              !disabled && "hover:-translate-y-0.5 hover:border-primary hover:shadow-md",
              reveal && isAnswer && "border-chart-2 bg-chart-2/10",
              reveal && isPicked && !isAnswer && "border-destructive bg-destructive/10",
              disabled && !reveal && "opacity-50",
            )}
          >
            {/* The number is the keyboard shortcut, not part of the answer. */}
            <span
              aria-hidden
              className="grid size-7 shrink-0 place-items-center rounded-md bg-secondary text-xs font-bold text-secondary-foreground"
            >
              {position + 1}
            </span>
            <span className="min-w-0 flex-1 break-words">
              <GenderTerm text={option.label} lang={lang} />
            </span>
            {reveal && isAnswer && <Check className="size-5 shrink-0 text-chart-2" />}
            {reveal && isPicked && !isAnswer && <X className="size-5 shrink-0 text-destructive" />}
          </button>
        )
      })}
    </div>
  )
}

export function WrittenInput({
  value,
  verdict,
  placeholder = "Введите ответ",
  hint,
  onChange,
  onSubmit,
  onSkip,
  autoFocus = true,
}: {
  value: string
  verdict: Verdict
  placeholder?: string
  hint?: string | null
  onChange: (value: string) => void
  onSubmit: () => void
  onSkip?: () => void
  autoFocus?: boolean
}) {
  const ref = React.useRef<HTMLInputElement>(null)
  React.useEffect(() => {
    if (autoFocus && verdict === "idle") ref.current?.focus()
  }, [autoFocus, verdict])

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        onSubmit()
      }}
      className="space-y-3"
    >
      <div className="relative">
        <Input
          ref={ref}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          aria-label={placeholder}
          disabled={verdict !== "idle"}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          className={cn(
            "h-14 rounded-xl border-2 pr-28 text-base font-semibold",
            verdict === "correct" && "border-chart-2 bg-chart-2/10",
            (verdict === "typo" || verdict === "missing-article") && "border-accent bg-accent/10",
            (verdict === "wrong" || verdict === "wrong-article") && "border-destructive bg-destructive/10 animate-shake",
          )}
        />
        {verdict === "idle" && (
          <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1">
            {onSkip && (
              <Button type="button" variant="ghost" size="sm" className="font-bold text-muted-foreground" onClick={onSkip}>
                Не знаю
              </Button>
            )}
            <Button type="submit" size="icon" className="size-10 rounded-lg" aria-label="Проверить">
              <CornerDownLeft className="size-4" />
            </Button>
          </div>
        )}
      </div>
      {hint && verdict === "idle" && (
        <p className="flex items-start gap-1.5 px-1 text-xs text-muted-foreground">
          <Lightbulb className="mt-0.5 size-3.5 shrink-0" />
          {hint}
        </p>
      )}
    </form>
  )
}

/** What each verdict is called, so a learner reads what exactly went wrong. */
const VERDICT_TITLES: Record<Exclude<Verdict, "idle">, string> = {
  correct: "Верно!",
  typo: "Почти — опечатка",
  "missing-article": "Почти — пропущен артикль",
  "wrong-article": "Неверный артикль",
  wrong: "Правильный ответ:",
}

/**
 * The same verdict as a sentence. On screen "Правильный ответ:" is a heading
 * above the answer; read out it has to say first of all that the answer was
 * wrong.
 */
const VERDICT_SPOKEN: Record<Exclude<Verdict, "idle">, string> = {
  correct: "Верно!",
  typo: "Почти — опечатка.",
  "missing-article": "Почти — пропущен артикль.",
  "wrong-article": "Неверный артикль.",
  wrong: "Неверно.",
}

export function verdictMessage(verdict: Verdict, correctAnswer: string) {
  if (verdict === "idle") return ""
  if (verdict === "correct") return VERDICT_SPOKEN.correct
  return `${VERDICT_SPOKEN[verdict]} Правильный ответ: ${correctAnswer}`
}

/** One button of the "how hard was it" row, with the wait it would buy. */
export type GradeOption = { grade: ReviewGrade; label: string; caption: string }

export function VerdictBanner({
  verdict,
  correctAnswer,
  onNext,
  lang,
  grades,
  onGrade,
  visible = true,
}: {
  verdict: Verdict
  correctAnswer: string
  onNext: () => void
  /** Language of the answer, so German articles carry their gender colour. */
  lang?: string | null
  /**
   * Offered instead of "Дальше" when the word was remembered: how hard it was
   * is what sets the next interval, and only the learner knows that.
   */
  grades?: GradeOption[]
  onGrade?: (grade: ReviewGrade) => void
  /**
   * Whether the banner is drawn. Off, the verdict is still read out: a mode
   * that moves straight on after a right answer still has to say so.
   */
  visible?: boolean
}) {
  return (
    <>
      {/* Mounted with nothing to say, so the verdict is read out when it comes. */}
      <LiveStatus message={verdictMessage(verdict, correctAnswer)} />
      {verdict !== "idle" && visible && (
        <Banner
          verdict={verdict}
          correctAnswer={correctAnswer}
          onNext={onNext}
          lang={lang}
          grades={grades}
          onGrade={onGrade}
        />
      )}
    </>
  )
}

function Banner({
  verdict,
  correctAnswer,
  onNext,
  lang,
  grades,
  onGrade,
}: {
  verdict: Exclude<Verdict, "idle">
  correctAnswer: string
  onNext: () => void
  lang?: string | null
  grades?: GradeOption[]
  onGrade?: (grade: ReviewGrade) => void
}) {
  const remembered = verdict !== "wrong" && verdict !== "wrong-article"
  const asking = remembered && grades?.length && onGrade
  return (
    <div
      className={cn(
        "animate-pop-in mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 p-4",
        verdict === "correct" && "border-chart-2 bg-chart-2/10",
        (verdict === "typo" || verdict === "missing-article") && "border-accent bg-accent/10",
        (verdict === "wrong" || verdict === "wrong-article") && "border-destructive bg-destructive/10",
      )}
    >
      <div className="min-w-0">
        <p className="font-extrabold">{VERDICT_TITLES[verdict]}</p>
        {asking && <p className="mt-0.5 text-sm font-semibold text-muted-foreground">Насколько было трудно?</p>}
        {verdict !== "correct" && (
          <p className="mt-0.5 break-words font-semibold">
            <GenderTerm text={correctAnswer} lang={lang} />
          </p>
        )}
      </div>
      {asking ? (
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          {grades!.map((option) => (
            <Button
              key={option.grade}
              variant={option.grade === "good" ? "default" : "outline"}
              className="h-auto flex-1 flex-col gap-0 rounded-xl px-4 py-2 font-bold sm:flex-none"
              onClick={() => onGrade!(option.grade)}
            >
              <span>{option.label}</span>
              <span className="text-[0.7rem] font-semibold opacity-70">{option.caption}</span>
            </Button>
          ))}
        </div>
      ) : (
        <Button onClick={onNext} className="rounded-full font-bold">
          Дальше
          <CornerDownLeft className="size-4" />
        </Button>
      )}
    </div>
  )
}
