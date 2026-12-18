"use client"

import * as React from "react"

/**
 * One keyboard layer for every study mode.
 *
 * The modes grew their own `keydown` listeners one at a time, so three of them
 * had shortcuts and four had none, and the three did not quite agree with each
 * other. The keys themselves are the convention that had already formed:
 * digits pick an option, Enter checks the answer and then moves on, Esc leaves
 * the mode.
 */

/** A key as this module names it: "1", "enter", "space", "left", "ctrl+space". */
export type Hotkey = string

export type HotkeyMap = Record<Hotkey, ((event: KeyboardEvent) => void) | undefined | null | false>

const NAMED: Record<string, string> = {
  " ": "space",
  spacebar: "space",
  arrowleft: "left",
  arrowright: "right",
  arrowup: "up",
  arrowdown: "down",
  esc: "escape",
}

/** The name this module gives the key that was pressed, modifiers included. */
export function keyOf(event: KeyboardEvent): Hotkey {
  const raw = event.key.toLowerCase()
  const base = NAMED[raw] ?? raw
  const prefix = `${event.ctrlKey || event.metaKey ? "ctrl+" : ""}${event.altKey ? "alt+" : ""}`
  return prefix + base
}

/**
 * Whether the keystroke is going into something being typed in. Shortcuts stay
 * out of the way there: a learner writing an answer must get their letters,
 * digits and spaces, not a jumped question.
 */
export function isTypingTarget(target: unknown): boolean {
  /* Read off the element rather than matched against HTMLElement: this also
     has to hold for a field inside an iframe, and it makes the rule testable
     without a browser. */
  const element = target as { tagName?: string; isContentEditable?: boolean; type?: string } | null
  if (!element || typeof element !== "object") return false
  if (element.isContentEditable) return true
  const tag = String(element.tagName ?? "").toUpperCase()
  if (tag === "TEXTAREA" || tag === "SELECT") return true
  if (tag !== "INPUT") return false
  /* Checkboxes, radios and sliders are not being typed into. */
  const type = String(element.type ?? "text").toLowerCase()
  return !["checkbox", "radio", "range", "button", "submit", "reset", "color", "file"].includes(type)
}

/**
 * Whether a popover, dialog or dropdown is open. While one is, it owns the
 * keyboard — Esc belongs to closing it, not to leaving the mode behind it.
 */
export function isOverlayOpen(): boolean {
  if (typeof document === "undefined") return false
  return Boolean(document.querySelector("[data-radix-popper-content-wrapper], [role=dialog], [role=alertdialog]"))
}

/** Which keys still work while an answer is being typed. */
export function firesWhileTyping(key: Hotkey): boolean {
  return key === "enter" || key === "escape" || key.startsWith("ctrl+") || key.startsWith("alt+")
}

/**
 * Binds `map` to the window for as long as the component is mounted.
 *
 * A matched key is always consumed, so a mode only registers a key where it
 * means something: `enter` while the answer box is live would both submit the
 * form and run the handler, which is why the modes bind it per phase.
 */
export function useHotkeys(map: HotkeyMap, enabled = true) {
  /* Kept in a ref so new handlers each render do not re-bind the listener. */
  const latest = React.useRef(map)
  latest.current = map

  React.useEffect(() => {
    if (!enabled) return
    function onKey(event: KeyboardEvent) {
      if (event.isComposing) return
      if (isOverlayOpen()) return
      const key = keyOf(event)
      if (isTypingTarget(event.target) && !firesWhileTyping(key)) return
      const handler = latest.current[key]
      if (!handler) return
      event.preventDefault()
      handler(event)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [enabled])
}

/**
 * `{ "1": …, "2": … }` for the first `count` options, so a mode spells the
 * digits out once instead of per option.
 */
export function digitKeys(count: number, pick: (position: number) => void): HotkeyMap {
  const map: HotkeyMap = {}
  for (let position = 0; position < Math.min(count, 9); position += 1) {
    map[String(position + 1)] = () => pick(position)
  }
  return map
}
