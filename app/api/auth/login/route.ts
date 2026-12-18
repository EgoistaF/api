import { NextResponse } from "next/server"
import { blobPath, createSessionToken, normalizeUsername, sessionCookie, verifyPassword } from "@/lib/server/auth"
import { StorageError, readJson, type UserRecord } from "@/lib/server/storage"
import { clientIp, consume, forget, inspect, POLICIES, retryAfterSeconds, waitFor } from "@/lib/server/rate-limit"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const STORAGE_MESSAGE =
  "Сервис профилей сейчас недоступен. Данные остались на этом устройстве — попробуйте позже."

/** A refusal that says what to do: wait, and for how long. */
function tooMany(message: string, retryAfterMs: number) {
  return NextResponse.json(
    { error: message, code: "rate_limited" },
    { status: 429, headers: { "retry-after": String(retryAfterSeconds(retryAfterMs)) } },
  )
}

export async function POST(request: Request) {
  /* Counted before the body is even read: a flood costs nothing to send. */
  const ip = clientIp(request)
  if (ip) {
    const byIp = await consume(`login:ip:${ip}`, POLICIES.loginByIp)
    if (!byIp.ok) {
      return tooMany(`Слишком много попыток входа с этого адреса. Попробуйте ${waitFor(byIp.retryAfterMs)}.`, byIp.retryAfterMs)
    }
  }

  let body: { username?: unknown; password?: unknown }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "Некорректный запрос" }, { status: 400 })
  }

  const username = normalizeUsername(body.username)
  const password = typeof body.password === "string" ? body.password : ""
  if (!username || !password) {
    return NextResponse.json({ error: "Введите имя и пароль" }, { status: 400 })
  }

  /*
   * Checked before the password is hashed, not after: scrypt is deliberately
   * slow, and a locked-out name should not be able to spend that time.
   */
  const nameBucket = `login:name:${username}`
  const held = await inspect(nameBucket, POLICIES.loginByName)
  if (!held.remaining) {
    return tooMany(
      `Слишком много неудачных попыток входа для «${username}». Попробуйте ${waitFor(held.retryAfterMs)}.`,
      held.retryAfterMs,
    )
  }

  let user: UserRecord | null
  try {
    user = await readJson<UserRecord>(blobPath("user", username))
  } catch (cause) {
    if (cause instanceof StorageError) {
      return NextResponse.json({ error: STORAGE_MESSAGE, code: "storage_unavailable" }, { status: 503 })
    }
    console.error("[login] unexpected failure", cause)
    return NextResponse.json({ error: "Не удалось выполнить вход" }, { status: 500 })
  }
  // Same message either way, so the form never reveals which names exist.
  if (!user || !verifyPassword(password, user.salt, user.hash)) {
    const failed = await consume(nameBucket, POLICIES.loginByName)
    /* Counted down out loud near the end, so the block does not come as one. */
    const left =
      failed.remaining && failed.remaining <= 2
        ? ` Осталось попыток: ${failed.remaining}.`
        : failed.remaining
          ? ""
          : ` Вход для этого имени закрыт ${waitFor(failed.retryAfterMs)}.`
    return NextResponse.json({ error: `Неверное имя или пароль.${left}` }, { status: 401 })
  }

  /* The right password ends the run of wrong ones. */
  await forget(nameBucket)

  const response = NextResponse.json({ user: { username: user.username, displayName: user.displayName } })
  response.cookies.set(sessionCookie(createSessionToken({ id: user.id, username: user.username, displayName: user.displayName })))
  return response
}
