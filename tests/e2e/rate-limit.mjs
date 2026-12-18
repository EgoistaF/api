/**
 * Limits on signing in and on the server's API key.
 *
 * Пароль перебирался без помех, а серверный ключ Anthropic был доступен
 * любому зарегистрировавшемуся. Здесь проверяется, что лимит действительно
 * срабатывает на живом сервере и что отказ объясняет, когда можно повторить.
 *
 * Отказ по адресу проверяется подставным x-forwarded-for: локальный сервер
 * стоит без прокси, поэтому заголовок принимается. На Vercel адрес берётся
 * из заголовков платформы, и подставить его нельзя — см. clientIp.
 */
import { BASE, chromium, finish, note, step } from "../helpers.mjs"

/** One login attempt, as if from `address`. */
const attempt = (page, address, body) =>
  page.evaluate(
    async ([base, ip, payload]) => {
      const response = await fetch(base + "/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": ip },
        body: JSON.stringify(payload),
      })
      const data = await response.json().catch(() => ({}))
      return { status: response.status, error: data.error, code: data.code, retryAfter: response.headers.get("retry-after") }
    },
    [BASE, address, body],
  )

;(async () => {
  const b = await chromium.launch()
  const ctx = await b.newContext()
  const page = await ctx.newPage()
  const errs = []
  page.on('pageerror', (e) => errs.push('P:' + e.message.slice(0, 200)))
  await page.goto(BASE, { waitUntil: 'networkidle' })

  const attacker = '198.51.100.' + Math.floor(Math.random() * 200)
  const bystander = '203.0.113.' + Math.floor(Math.random() * 200)
  let blocked = null

  await step('guessing a password from one address is cut off', async () => {
    const credentials = { username: 'qa-rate-probe', password: 'not-the-password' }
    for (let tries = 1; tries <= 40; tries += 1) {
      const result = await attempt(page, attacker, credentials)
      if (result.status === 429) {
        blocked = { ...result, tries }
        break
      }
    }
    if (!blocked) throw new Error('forty attempts and never turned away')
    note(`turned away on attempt ${blocked.tries}: ${JSON.stringify(blocked.error)}`)
    if (blocked.code !== 'rate_limited') throw new Error('no code to act on: ' + blocked.code)
    if (!/Попробуйте/.test(blocked.error || '')) throw new Error('the refusal does not say what to do: ' + blocked.error)
    if (/\d+ (мс|ms|секунд)/.test(blocked.error || '')) throw new Error('the wait is not in human terms: ' + blocked.error)
    if (!Number(blocked.retryAfter)) throw new Error('no Retry-After header: ' + blocked.retryAfter)
  })

  await step('and someone else is not caught by it', async () => {
    const result = await attempt(page, bystander, { username: 'qa-rate-other', password: 'whatever' })
    note(`a different address gets ${result.status}`)
    if (result.status === 429) throw new Error('one attacker locked out everybody else')
  })

  await step('the address itself is limited, before the body is even read', async () => {
    /*
     * Requests with no credentials at all never reach the per-name counter,
     * so what turns them away can only be the one counting by address — and
     * it does so without the body being parsed, which is the point: a flood
     * costs nothing to send.
     */
    const flooder = '198.51.100.' + (120 + Math.floor(Math.random() * 100))
    let stopped = null
    for (let tries = 1; tries <= 60; tries += 1) {
      const result = await attempt(page, flooder, { nothing: true })
      if (result.status === 429) {
        stopped = { ...result, tries }
        break
      }
      if (result.status !== 400) throw new Error('an empty body gave ' + result.status)
    }
    if (!stopped) throw new Error('sixty empty requests and never turned away')
    note(`address blocked on request ${stopped.tries}: ${JSON.stringify(stopped.error)}`)
    if (!/адреса/.test(stopped.error || '')) throw new Error('turned away for some other reason: ' + stopped.error)
  })

  await step('a password cannot be guessed at one name, and a right one clears the count', async () => {
    const home = '192.0.2.' + Math.floor(Math.random() * 200)
    const name = 'qa-lock-' + Date.now().toString(36)
    const password = 'correct-horse-7'
    const registered = await page.evaluate(
      async ([base, ip, body]) => {
        const response = await fetch(base + '/api/auth/register', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
          body: JSON.stringify(body),
        })
        return response.status
      },
      [BASE, home, { username: name, password }],
    )
    if (registered !== 200) {
      note(`skipped: this server has no profile service (register answered ${registered})`)
      return
    }

    /* Two wrong tries, then the right one: the run of failures is wiped. */
    await attempt(page, home, { username: name, password: 'wrong-1' })
    const second = await attempt(page, home, { username: name, password: 'wrong-2' })
    if (second.status !== 401) throw new Error('a wrong password gave ' + second.status)
    const right = await attempt(page, home, { username: name, password })
    if (right.status !== 200) throw new Error('the right password gave ' + right.status)

    let locked = null
    for (let tries = 1; tries <= 8; tries += 1) {
      const result = await attempt(page, home, { username: name, password: 'wrong-' + tries })
      if (result.status === 429) {
        locked = { ...result, tries }
        break
      }
    }
    if (!locked) throw new Error('the name never locked')
    note(`locked after ${locked.tries} wrong passwords: ${JSON.stringify(locked.error)}`)
    if (locked.tries <= 2) throw new Error('the right password did not clear the earlier failures')
    if (!locked.error?.includes(name)) throw new Error('the refusal does not name the account: ' + locked.error)

    const other = await attempt(page, home, { username: name + '-x', password: 'whatever' })
    if (other.status === 429 && other.error?.includes(name + '-x')) throw new Error('the lock spread to another name')
    if (other.status === 429) throw new Error('the address ran out of attempts, so the lock was not proven per name')
  })

  await step("the server's own API key has a daily allowance", async () => {
    const status = await page.evaluate((base) => fetch(base + '/api/ai-import').then((r) => r.json()), BASE)
    if (!status.serverKey) {
      note('skipped: this server holds no Anthropic key, so there is no allowance to spend')
      return
    }
    note(`allowance: ${status.remaining} of ${status.limit} left`)
    if (!(status.limit > 0)) throw new Error('a key with no limit on it: ' + JSON.stringify(status))
    const spend = () =>
      page.evaluate(async (base) => {
        const response = await fetch(base + '/api/ai-import', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ text: 'Tisch\tстол' }),
        })
        const data = await response.json().catch(() => ({}))
        return { status: response.status, error: data.error, code: data.code }
      }, BASE)

    let spent = null
    for (let tries = 1; tries <= status.limit + 2; tries += 1) {
      const result = await spend()
      if (result.code === 'quota_spent') {
        spent = { ...result, tries }
        break
      }
    }
    if (!spent) throw new Error('the allowance never ran out')
    note(`allowance gone on call ${spent.tries}: ${JSON.stringify(spent.error)}`)
    if (!/лимит/i.test(spent.error || '')) throw new Error('the refusal does not say it is a limit: ' + spent.error)
    if (!/Настройках/.test(spent.error || '')) throw new Error('it does not offer the way out: ' + spent.error)
    const after = await page.evaluate((base) => fetch(base + '/api/ai-import').then((r) => r.json()), BASE)
    if (after.remaining !== 0) throw new Error('the allowance still reports room: ' + JSON.stringify(after))
  })

  await finish(errs)
  await b.close()
})()
