import { NextResponse } from "next/server"
import { randomUUID } from "node:crypto"
import { blobPath, createSessionToken, hashPassword, normalizeUsername, sessionCookie, validateCredentials } from "@/lib/server/auth"
import { StorageError, readJson, writeJson, type UserRecord } from "@/lib/server/storage"
import { clientIp, consume, inspect, POLICIES, retryAfterSeconds, waitFor } from "@/lib/server/rate-limit"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const STORAGE_MESSAGE =
  "Сервис профилей сейчас недоступен. Данные остались на этом устройстве — попробуйте позже."

export async function POST(request: Request) {
  /*
   * A profile is free to make and is kept for ever, so one address may make a
   * handful an hour — enough for a family on one connection, not enough to
   * fill the store or to mint accounts for the sake of the server's API key.
   */
  const ip = clientIp(request)
  const ipBucket = ip ? `register:ip:${ip}` : null
  const tooMany = (verdict: { retryAfterMs: number }) =>
    NextResponse.json(
      {
        error: `С этого адреса уже создано несколько профилей. Следующий можно будет создать ${waitFor(verdict.retryAfterMs)}.`,
        code: "rate_limited",
      },
      { status: 429, headers: { "retry-after": String(retryAfterSeconds(verdict.retryAfterMs)) } },
    )

  if (ipBucket) {
    const held = await inspect(ipBucket, POLICIES.registerByIp)
    if (!held.remaining) return tooMany(held)
  }

  let body: { username?: unknown; password?: unknown; displayName?: unknown }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "Некорректный запрос" }, { status: 400 })
  }

  const username = normalizeUsername(body.username)
  const problem = validateCredentials(username, body.password)
  if (problem) return NextResponse.json({ error: problem }, { status: 400 })

  const path = blobPath("user", username)
  let user: UserRecord
  try {
    const existing = await readJson<UserRecord>(path)
    if (existing) {
      return NextResponse.json({ error: "Это имя уже занято" }, { status: 409 })
    }

    const { salt, hash } = hashPassword(body.password as string)
    user = {
      id: randomUUID(),
      username,
      displayName:
        typeof body.displayName === "string" && body.displayName.trim() ? body.displayName.trim().slice(0, 60) : username,
      salt,
      hash,
      createdAt: Date.now(),
    }
    await writeJson(path, user)
    /* Counted once the profile exists: a mistyped password is not an attempt
       to mint accounts, and only a real one costs the store anything. The
       count is not acted on here — the profile is already made, and it is the
       next attempt that gets turned away. */
    if (ipBucket) await consume(ipBucket, POLICIES.registerByIp)
  } catch (cause) {
    if (cause instanceof StorageError) {
      return NextResponse.json({ error: STORAGE_MESSAGE, code: "storage_unavailable" }, { status: 503 })
    }
    console.error("[register] unexpected failure", cause)
    return NextResponse.json({ error: "Не удалось создать профиль" }, { status: 500 })
  }

  const response = NextResponse.json({ user: { username: user.username, displayName: user.displayName } })
  response.cookies.set(sessionCookie(createSessionToken({ id: user.id, username: user.username, displayName: user.displayName })))
  return response
}
