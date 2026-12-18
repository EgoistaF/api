/**
 * Checks the limits on signing in, registering and the server's API key.
 *
 * Nothing here talks to a route: the counting itself is what has to be right.
 * The cases that matter are the boundary (a limit of five allows five, not
 * four or six), the window reopening, a correct password wiping the run of
 * wrong ones, and the count surviving an instance that forgets everything —
 * which on a serverless deployment is every few minutes.
 *
 * Run with: npm run check
 */
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

/* A throwaway directory, chosen before the import: the driver is picked when
   the storage module is first loaded. */
process.env.STORAGE_DRIVER = "filesystem"
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "qm-rate-"))
delete process.env.AUTH_SECRET

const { clientIp, consume, forget, forgetAllInMemory, inspect, POLICIES, retryAfterSeconds, waitFor } = await import(
  "../lib/server/rate-limit.ts"
)

let passed = 0
const failures = []
const check = (name, got, want) => {
  const a = JSON.stringify(got)
  const b = JSON.stringify(want)
  if (a === b) passed += 1
  else failures.push(`${name}: ${a}, expected ${b}`)
}

const POLICY = { limit: 3, windowMs: 60_000 }
const NOW = 1_800_000_000_000
let bucketNumber = 0
const bucket = () => `check:${bucketNumber++}`

/* ---------- counting up to the limit ---------- */

const counted = bucket()
const first = await consume(counted, POLICY, NOW)
check("the first attempt is allowed", [first.ok, first.used, first.remaining], [true, 1, 2])
await consume(counted, POLICY, NOW)
const third = await consume(counted, POLICY, NOW)
check("a limit of three allows three", [third.ok, third.remaining], [true, 0])
const fourth = await consume(counted, POLICY, NOW)
check("the fourth is refused", [fourth.ok, fourth.used], [false, 4])
check("and says when it reopens", fourth.retryAfterMs, POLICY.windowMs)

/* ---------- looking without counting ---------- */

const seen = bucket()
await consume(seen, POLICY, NOW)
const before = await inspect(seen, POLICY, NOW)
const after = await inspect(seen, POLICY, NOW)
check("inspecting does not use anything up", [before.used, after.used], [1, 1])

/* ---------- the window reopens ---------- */

const window = bucket()
for (let attempt = 0; attempt < 4; attempt += 1) await consume(window, POLICY, NOW)
check("still blocked just before the window ends", (await inspect(window, POLICY, NOW + POLICY.windowMs - 1)).ok, false)
const reopened = await consume(window, POLICY, NOW + POLICY.windowMs)
check("and allowed again once it has", [reopened.ok, reopened.used], [true, 1])

/* ---------- a correct password ends the run ---------- */

const wrong = bucket()
await consume(wrong, POLICY, NOW)
await consume(wrong, POLICY, NOW)
await forget(wrong)
check("forgetting puts the count back to nothing", (await inspect(wrong, POLICY, NOW)).used, 0)

/* ---------- a fresh instance does not start from zero ---------- */

const shared = bucket()
await consume(shared, POLICY, NOW)
await consume(shared, POLICY, NOW)
forgetAllInMemory()
check("the shared store remembers what this process forgot", (await inspect(shared, POLICY, NOW)).used, 2)
const afterRestart = await consume(shared, POLICY, NOW)
check("so the count carries on rather than restarting", [afterRestart.used, afterRestart.remaining], [3, 0])

/* A bucket that was only ever counted in memory is still counted there. */
const kept = bucket()
await consume(kept, POLICY, NOW)
check("and memory alone is enough when the store holds nothing", (await inspect(kept, POLICY, NOW)).used, 1)

/* ---------- the policies themselves ---------- */

check("a password cannot be guessed five times an hour", POLICIES.loginByName.limit <= 5, true)
check("the name lock lasts at least ten minutes", POLICIES.loginByName.windowMs >= 10 * 60_000, true)
check("one address cannot mint profiles all day", POLICIES.registerByIp.limit <= 5, true)
check("the API key has a daily allowance", POLICIES.aiByUser.windowMs, 24 * 60 * 60_000)
check("and a smaller one where there are no profiles", POLICIES.aiByIp.limit < POLICIES.aiByUser.limit, true)

/* ---------- what the person is told ---------- */

check("under a minute is not counted out in seconds", waitFor(20_000), "меньше чем через минуту")
check("minutes are rounded up, never down", waitFor(61_000), "через 2 минуты")
check("one minute", waitFor(60_000), "меньше чем через минуту")
check("five minutes", waitFor(4.5 * 60_000), "через 5 минут")
check("an hour and a bit", waitFor(61 * 60_000), "через 2 часа")
check("a whole day", waitFor(24 * 60 * 60_000), "через 24 часа")
check("Retry-After is whole seconds, never zero", [retryAfterSeconds(1), retryAfterSeconds(1500)], [1, 2])

/* ---------- which address is believed ---------- */

const asRequest = (headers) => new Request("https://example.com", { headers })
check("a proxy-set address is used", clientIp(asRequest({ "x-real-ip": "203.0.113.7" })), "203.0.113.7")
check(
  "and it beats one the caller wrote",
  clientIp(asRequest({ "x-real-ip": "203.0.113.7", "x-forwarded-for": "10.0.0.1" })),
  "203.0.113.7",
)
check("Vercel's own header first of all", clientIp(asRequest({ "x-vercel-forwarded-for": "198.51.100.9", "x-real-ip": "10.0.0.2" })), "198.51.100.9")
check("the first of a forwarded chain", clientIp(asRequest({ "x-forwarded-for": "198.51.100.4, 10.0.0.1" })), "198.51.100.4")
check("no header, no address invented", clientIp(asRequest({})), null)

/* ---------- report ---------- */

console.log(`${passed} rate-limit checks passed`)
if (failures.length) {
  console.error(`\n${failures.length} failed:`)
  failures.slice(0, 30).forEach((line) => console.error("  " + line))
  process.exit(1)
}
