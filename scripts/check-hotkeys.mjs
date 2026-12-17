/**
 * Checks the keyboard layer the study modes share: what a keystroke is called,
 * which keys stay out of the way while an answer is being typed, and the digit
 * map the option grids are built from.
 *
 * The rule that matters most here is the one about typing: a digit or a space
 * that reaches a shortcut instead of the answer box loses a learner's answer,
 * and nothing on screen says why. Run with: npm run check
 */
import { digitKeys, firesWhileTyping, isTypingTarget, keyOf } from "../lib/hotkeys.ts"

let passed = 0
const failures = []

const check = (name, got, want) => {
  const a = JSON.stringify(got)
  const b = JSON.stringify(want)
  if (a === b) passed += 1
  else failures.push(`${name}: ${a}, expected ${b}`)
}

/* ---------- what a keystroke is called ---------- */

const press = (key, mods = {}) => keyOf({ key, ...mods })

check("a digit is itself", press("1"), "1")
check("a letter is lower case", press("S"), "s")
check("space has a name", press(" "), "space")
check("enter has a name", press("Enter"), "enter")
check("escape has a name", press("Escape"), "escape")
check("the old Esc spelling still lands", press("Esc"), "escape")
check("arrows lose the prefix", press("ArrowLeft"), "left")
check("and keep the direction", [press("ArrowRight"), press("ArrowUp"), press("ArrowDown")], ["right", "up", "down"])
check("ctrl is spelled out", press(" ", { ctrlKey: true }), "ctrl+space")
check("cmd counts as ctrl, for a Mac", press("Enter", { metaKey: true }), "ctrl+enter")
check("alt has its own prefix", press("1", { altKey: true }), "alt+1")
/* Shift is what produces ? and : in the first place, so it is not a modifier here. */
check("shift is left out of the name", press("?", { shiftKey: true }), "?")

/* ---------- keys while an answer is being typed ---------- */

check("a field is a typing target", isTypingTarget({ tagName: "INPUT" }), true)
check("an input with no type is text", isTypingTarget({ tagName: "input" }), true)
check("a textarea too", isTypingTarget({ tagName: "TEXTAREA" }), true)
check("and anything editable", isTypingTarget({ tagName: "DIV", isContentEditable: true }), true)
check("a checkbox is not typed into", isTypingTarget({ tagName: "INPUT", type: "checkbox" }), false)
check("nor is a slider", isTypingTarget({ tagName: "INPUT", type: "range" }), false)
check("a button is not a field", isTypingTarget({ tagName: "BUTTON" }), false)
check("nothing is not a field", [isTypingTarget(null), isTypingTarget(undefined)], [false, false])

check("Enter still checks the answer", firesWhileTyping("enter"), true)
check("Esc still leaves the mode", firesWhileTyping("escape"), true)
check("a combination still works", [firesWhileTyping("ctrl+space"), firesWhileTyping("alt+1")], [true, true])
check(
  "but a digit, a space and a letter belong to the answer",
  [firesWhileTyping("1"), firesWhileTyping("space"), firesWhileTyping("s"), firesWhileTyping("left")],
  [false, false, false, false],
)

/* ---------- the digit map ---------- */

const picked = []
const map = digitKeys(4, (position) => picked.push(position))
check("one key per option", Object.keys(map), ["1", "2", "3", "4"])
map["3"]()
check("the key hands over the position, not the digit", picked, [2])
check("no options, no keys", Object.keys(digitKeys(0, () => {})), [])
check("never past the digits there are", Object.keys(digitKeys(12, () => {})).length, 9)

/* ---------- report ---------- */

console.log(`${passed} keyboard checks passed`)
if (failures.length) {
  console.error(`\n${failures.length} failed:`)
  failures.slice(0, 30).forEach((line) => console.error("  " + line))
  process.exit(1)
}
