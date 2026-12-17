/**
 * The metro test: the app has to open, teach a module and keep the progress
 * with the network switched off. The library already lives in localStorage;
 * what is being checked here is the service worker around it.
 */
import { ARTIFACTS, BASE, chromium, finish, note, step } from "../helpers.mjs"

const SET_ID = "set_offline"
const CARDS = [
  ["das Haus, Häuser", "дом"],
  ["der Tisch, -e", "стол"],
  ["die Lampe, -n", "лампа"],
]

;(async () => {
  const b = await chromium.launch()
  const ctx = await b.newContext({ viewport: { width: 420, height: 880 } })
  const page = await ctx.newPage()
  const errs = []
  page.on("pageerror", (e) => errs.push("P:" + e.message.slice(0, 200)))

  /** The worker registers on window load and precaches before it takes over. */
  const waitForWorker = async () => {
    await page.waitForFunction(() => navigator.serviceWorker?.controller !== null, null, { timeout: 60000 })
  }

  await step("the service worker installs and takes the page over", async () => {
    await page.goto(BASE, { waitUntil: "load" })
    await waitForWorker()
    const caches = await page.evaluate(() => caches.keys())
    note("caches: " + caches.join(", "))
    if (!caches.some((name) => name.startsWith("quizmaster-shell-"))) throw new Error("the shell was not precached")
    if (!caches.some((name) => name.startsWith("quizmaster-assets-"))) throw new Error("no build assets were precached")
  })

  await step("every precached page is in the cache before it is opened", async () => {
    const missing = await page.evaluate(async () => {
      const wanted = ["/", "/library", "/review", "/settings", "/stats", "/catalog"]
      const out = []
      for (const route of wanted) if (!(await caches.match(route))) out.push(route)
      return out
    })
    if (missing.length) throw new Error("not precached: " + missing.join(", "))
  })

  await step("a module is seeded and opened once while online", async () => {
    await page.evaluate(
      ({ id, cards }) => {
        const key = "quizmaster.state.v1"
        const state = JSON.parse(localStorage.getItem(key))
        state.sets = state.sets.filter((set) => set.id !== id)
        state.sets.unshift({
          id,
          title: "Офлайн · мебель",
          description: "",
          folderId: null,
          createdAt: Date.now(),
          updatedAt: Date.now(),
          termLang: "de-DE",
          defLang: "ru-RU",
          author: "you",
          terms: cards.map(([term, definition], i) => ({ id: "t_off_" + i, term, definition, starred: false })),
        })
        state.settings.learnMode = "written"
        localStorage.setItem(key, JSON.stringify(state))
      },
      { id: SET_ID, cards: CARDS },
    )
    /* Visiting the module once is what puts its pages in the cache. */
    await page.goto(`${BASE}/set/${SET_ID}`, { waitUntil: "networkidle" })
    await page.goto(`${BASE}/set/${SET_ID}/learn`, { waitUntil: "networkidle" })
    await page.waitForSelector("text=Заучивание · раунд 1")
  })

  await ctx.setOffline(true)
  note("network: offline")

  await step("the app opens with no network at all", async () => {
    await page.goto(BASE, { waitUntil: "domcontentloaded" })
    await page.waitForSelector("text=Офлайн · мебель", { timeout: 15000 })
    await page.screenshot({ path: ARTIFACTS + "/offline-home.png" })
  })

  await step("the library and the settings open offline", async () => {
    await page.goto(BASE + "/library", { waitUntil: "domcontentloaded" })
    await page.waitForSelector("text=Офлайн · мебель", { timeout: 15000 })
    await page.goto(BASE + "/settings", { waitUntil: "domcontentloaded" })
    await page.waitForSelector("text=Требовать артикль", { timeout: 15000 })
  })

  await step("a module is learnt offline and the progress is kept", async () => {
    await page.goto(`${BASE}/set/${SET_ID}/learn`, { waitUntil: "domcontentloaded" })
    await page.waitForSelector("text=Заучивание · раунд 1", { timeout: 15000 })

    const answers = new Map(CARDS.map(([term, definition]) => [term, definition]))
    for (let i = 0; i < 3; i++) {
      const prompt = (await page.locator("p.text-2xl").first().innerText()).trim()
      const answer = answers.get(prompt)
      if (!answer) throw new Error("unexpected prompt: " + prompt)
      await page.locator("input").first().fill(answer)
      await page.keyboard.press("Enter")
      await page.waitForSelector("text=/Верно!|Почти|Правильный ответ:/", { timeout: 6000 })
      await page.getByRole("button", { name: /Дальше/ }).click()
      await page.waitForTimeout(250)
    }

    const answered = await page.evaluate((id) => {
      const state = JSON.parse(localStorage.getItem("quizmaster.state.v1"))
      return Object.keys(state.progress?.[id]?.cards ?? {}).length
    }, SET_ID)
    note("cards with progress: " + answered)
    if (answered !== 3) throw new Error("progress for " + answered + " of 3 cards")
    await page.screenshot({ path: ARTIFACTS + "/offline-learn.png" })
  })

  await step("the progress survives a reload with the network still off", async () => {
    await page.goto(`${BASE}/set/${SET_ID}`, { waitUntil: "domcontentloaded" })
    await page.waitForSelector("text=Офлайн · мебель", { timeout: 15000 })
    const answered = await page.evaluate((id) => {
      const state = JSON.parse(localStorage.getItem("quizmaster.state.v1"))
      return Object.keys(state.progress?.[id]?.cards ?? {}).length
    }, SET_ID)
    if (answered !== 3) throw new Error("progress for " + answered + " of 3 cards after a reload")
  })

  await step("the account API is never answered from the cache", async () => {
    const cached = await page.evaluate(async () => {
      const keys = await caches.keys()
      for (const name of keys) {
        const cache = await caches.open(name)
        const requests = await cache.keys()
        const api = requests.find((request) => new URL(request.url).pathname.startsWith("/api/"))
        if (api) return api.url
      }
      return null
    })
    if (cached) throw new Error("an API response was cached: " + cached)

    const reachable = await page.evaluate(() =>
      fetch("/api/health", { cache: "no-store" })
        .then((response) => response.ok)
        .catch(() => false),
    )
    if (reachable) throw new Error("/api/health answered while offline")
  })

  await step("text recognition data is not downloaded up front", async () => {
    const precached = await page.evaluate(async () => {
      const keys = await caches.keys()
      for (const name of keys) {
        const cache = await caches.open(name)
        const requests = await cache.keys()
        const heavy = requests.find((request) => /\/(tessdata|tesseract)\//.test(new URL(request.url).pathname))
        if (heavy) return heavy.url
      }
      return null
    })
    if (precached) throw new Error("megabytes of OCR data were precached: " + precached)
  })

  await ctx.setOffline(false)
  note("network: back")

  await step("a new version clears the caches the old one left", async () => {
    await page.goto(BASE, { waitUntil: "load" })
    await waitForWorker()
    await page.evaluate(async () => {
      const cache = await caches.open("quizmaster-shell-v0")
      await cache.put("/stale", new Response("stale"))
      const registration = await navigator.serviceWorker.getRegistration()
      await registration.unregister()
    })
    await page.goto(BASE, { waitUntil: "load" })
    await waitForWorker()
    await page.waitForFunction(async () => !(await caches.keys()).includes("quizmaster-shell-v0"), null, { timeout: 30000 })
  })

  finish(errs)
  await b.close()
})()
