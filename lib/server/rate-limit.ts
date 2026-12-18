import { createHash, createHmac } from "node:crypto"
import { plural } from "../text.ts"
import { readJson, storageName, writeJson } from "./storage/index.ts"

/**
 * How often one visitor may do something.
 *
 * Signing in had no limit at all: a password could be guessed as fast as the
 * network allowed, and the server's Anthropic key — a bill somebody pays —
 * was open to anyone who had registered, which anyone could.
 *
 * Counting happens in two places at once. In memory, which is exact for the
 * instance serving the request and survives nothing; and in the profile
 * store, which every instance shares. Neither is reliable alone: a cold
 * serverless instance starts with an empty memory, and the shared store can
 * be unreachable or slow. Taken together they hold whichever count is higher.
 */

export type Policy = {
  /** How many times inside the window. */
  limit: number
  windowMs: number
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE

/** The daily allowance of the server's own API key, per profile. */
export const AI_DAILY_LIMIT = clampLimit(process.env.AI_DAILY_LIMIT, 25)

export const POLICIES = {
  /** Enough for a forgetful person, far too few to guess a password. */
  loginByName: { limit: 5, windowMs: 15 * MINUTE },
  /** One address, many names: the shape of an attack rather than a person. */
  loginByIp: { limit: 30, windowMs: 10 * MINUTE },
  /** A profile is cheap to make and costs the server storage for ever. */
  registerByIp: { limit: 5, windowMs: HOUR },
  aiByUser: { limit: AI_DAILY_LIMIT, windowMs: 24 * HOUR },
  /** Where nobody can sign in, the address is all there is to count by. */
  aiByIp: { limit: Math.max(3, Math.floor(AI_DAILY_LIMIT / 3)), windowMs: 24 * HOUR },
} satisfies Record<string, Policy>

function clampLimit(raw: string | undefined, fallback: number) {
  const value = Number(raw)
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback
}

export type Verdict = {
  ok: boolean
  used: number
  remaining: number
  /** How long until the window resets, and the count starts again. */
  retryAfterMs: number
}

type Counter = { start: number; count: number }

/**
 * The in-process half of the count. Bounded, because a serverless instance
 * stays alive for hours and every address that ever knocked would otherwise
 * stay in it.
 */
const memory = new Map<string, Counter>()
const MEMORY_MAX = 5000

/**
 * Whether the shared half is used at all.
 *
 * Vercel Blob counts every save against a monthly allowance of two thousand,
 * which a counter written on each sign-in attempt would eat on its own. There
 * the count stays in memory; Redis and a local disk take the writes happily.
 */
function sharedCounters() {
  return storageName() !== "blob"
}

function pathFor(bucket: string) {
  const secret = process.env.AUTH_SECRET
  /* Hashed so that the store never holds a plain address or user name. */
  const digest = secret
    ? createHmac("sha256", secret).update(`rate:${bucket}`).digest("hex")
    : createHash("sha256").update(`rate:${bucket}`).digest("hex")
  return `r/${digest}.json`
}

/** A counter that has outlived its window counts as nothing. */
function live(counter: Counter | null | undefined, policy: Policy, now: number): Counter | null {
  if (!counter || typeof counter.start !== "number" || typeof counter.count !== "number") return null
  return now - counter.start < policy.windowMs ? counter : null
}

function merge(a: Counter | null, b: Counter | null): Counter | null {
  if (!a) return b
  if (!b) return a
  /* The higher count, from the earlier start: neither half may be undercut. */
  return { start: Math.min(a.start, b.start), count: Math.max(a.count, b.count) }
}

function verdict(counter: Counter | null, policy: Policy, now: number): Verdict {
  const used = counter?.count ?? 0
  return {
    ok: used <= policy.limit,
    used,
    remaining: Math.max(0, policy.limit - used),
    retryAfterMs: counter ? Math.max(0, counter.start + policy.windowMs - now) : policy.windowMs,
  }
}

async function readShared(bucket: string): Promise<Counter | null> {
  if (!sharedCounters()) return null
  try {
    return await readJson<Counter>(pathFor(bucket))
  } catch {
    /* A store that cannot be read does not stop anybody signing in. */
    return null
  }
}

async function writeShared(bucket: string, counter: Counter) {
  if (!sharedCounters()) return
  try {
    await writeJson(pathFor(bucket), counter)
  } catch {
    /* Memory still holds the count for this instance. */
  }
}

function remember(bucket: string, counter: Counter) {
  if (memory.size >= MEMORY_MAX) {
    /* Nothing clever: the oldest insertions go first. */
    for (const key of memory.keys()) {
      memory.delete(key)
      if (memory.size < MEMORY_MAX * 0.9) break
    }
  }
  memory.set(bucket, counter)
}

/** What the count is, without adding to it. */
export async function inspect(bucket: string, policy: Policy, now = Date.now()): Promise<Verdict> {
  const counter = merge(live(memory.get(bucket), policy, now), live(await readShared(bucket), policy, now))
  return verdict(counter, policy, now)
}

/**
 * Counts one more and says whether it was within the limit. The attempt that
 * goes over is itself refused, so a limit of five allows five.
 */
export async function consume(bucket: string, policy: Policy, now = Date.now()): Promise<Verdict> {
  const current = merge(live(memory.get(bucket), policy, now), live(await readShared(bucket), policy, now))
  const next: Counter = current ? { start: current.start, count: current.count + 1 } : { start: now, count: 1 }
  remember(bucket, next)
  await writeShared(bucket, next)
  return verdict(next, policy, now)
}

/**
 * Drops every count this process is holding; the shared store keeps its own.
 * A new serverless instance starts exactly here, which is what the checks use
 * it for.
 */
export function forgetAllInMemory() {
  memory.clear()
}

/** Forgets a bucket — what a correct password does to a run of wrong ones. */
export async function forget(bucket: string) {
  memory.delete(bucket)
  if (!sharedCounters()) return
  try {
    await writeJson(pathFor(bucket), { start: 0, count: 0 })
  } catch {
    /* It expires on its own soon enough. */
  }
}

/**
 * The caller's address, as the proxy in front reports it.
 *
 * The headers a proxy sets itself come first, because `x-forwarded-for` can
 * be written by whoever is calling: were it trusted ahead of them, a limit
 * per address would be bypassed by sending a different one each time. Behind
 * Vercel both of the first two are set by the platform.
 *
 * Nothing is invented when there is no header at all: a self-hosted server
 * reached directly cannot tell its visitors apart, and counting them all as
 * one visitor would lock out the second person to mistype a password.
 */
export function clientIp(request: Request): string | null {
  const trusted = request.headers.get("x-vercel-forwarded-for") || request.headers.get("x-real-ip")
  const claimed = request.headers.get("x-forwarded-for")?.split(",")[0]
  return trusted?.trim() || claimed?.trim() || null
}

/** "через 7 минут" — a wait a person can act on, not a number of seconds. */
export function waitFor(ms: number): string {
  const seconds = Math.ceil(ms / 1000)
  if (seconds <= 60) return "меньше чем через минуту"
  const minutes = Math.ceil(seconds / 60)
  if (minutes < 60) return `через ${minutes} ${plural(minutes, "минуту", "минуты", "минут")}`
  const hours = Math.ceil(minutes / 60)
  return `через ${hours} ${plural(hours, "час", "часа", "часов")}`
}

/** Seconds for the Retry-After header, which is counted in whole seconds. */
export const retryAfterSeconds = (ms: number) => Math.max(1, Math.ceil(ms / 1000))
