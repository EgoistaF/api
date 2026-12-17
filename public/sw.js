/*
 * Offline support for QuizMaster.
 *
 * Cards are learnt on the move — on the metro, in a queue, on a plane — so the
 * app has to open without a network. The library itself already lives in
 * localStorage; what the service worker adds is the shell around it: the HTML
 * of every page, the JavaScript and CSS that run it, and the icons.
 *
 * Nothing about the account is cached. /api/* always goes to the network and
 * fails honestly when there is none, which is what the store already expects.
 *
 * Bump VERSION on any change here: every cache is named after it, and the old
 * ones are deleted on activate, so a deploy can never be served half-stale.
 */
const VERSION = "v1"
const SHELL_CACHE = `quizmaster-shell-${VERSION}`
const ASSET_CACHE = `quizmaster-assets-${VERSION}`
const PAGE_CACHE = `quizmaster-pages-${VERSION}`
const OWN_CACHES = [SHELL_CACHE, ASSET_CACHE, PAGE_CACHE]

/** The pages worth having before they are ever opened. */
const SHELL_ROUTES = [
  "/",
  "/library",
  "/catalog",
  "/review",
  "/search",
  "/settings",
  "/stats",
  "/verbs",
  "/articles",
  "/drills",
  "/create",
]

/** Files served straight from /public that the shell needs. */
const SHELL_FILES = ["/manifest.webmanifest", "/icon.svg", "/icon-192.png", "/icon-512.png", "/apple-touch-icon.png"]

/** Served when a page is asked for that was never visited and there is no network. */
const FALLBACK = "/"

/** Build assets are content-hashed, so their URL only ever means one thing. */
const isBuildAsset = (pathname) => pathname.startsWith("/_next/static/")

/**
 * Text recognition data — several megabytes of it. Worth keeping once it has
 * been downloaded, never worth downloading up front.
 */
const isOnDemandAsset = (pathname) => pathname.startsWith("/tessdata/") || pathname.startsWith("/tesseract/")

/** Only a complete answer from this origin is worth keeping. */
const isStorable = (response) => response && response.ok && response.type === "basic"

async function put(cacheName, request, response) {
  if (!isStorable(response)) return
  const cache = await caches.open(cacheName)
  await cache.put(request, response)
}

/**
 * Precaches the shell.
 *
 * The HTML of a route names the chunks that run it, so each page is fetched,
 * stored, and then read for the "/_next/static/..." URLs it points at. That
 * keeps the precache list in step with every build without a build step of
 * its own. Fonts are named by the stylesheet rather than the HTML and are
 * picked up on first use instead.
 */
async function precache() {
  const shell = await caches.open(SHELL_CACHE)
  const assets = new Set()

  await Promise.allSettled(
    SHELL_ROUTES.map(async (route) => {
      const response = await fetch(route, { cache: "reload", credentials: "same-origin" })
      if (!isStorable(response)) return
      const html = await response.clone().text()
      await shell.put(route, response)
      for (const match of html.matchAll(/\/_next\/static\/[^"'\s()\\]+/g)) assets.add(match[0])
    }),
  )

  await Promise.allSettled(SHELL_FILES.map(async (file) => put(SHELL_CACHE, file, await fetch(file, { cache: "reload" }))))
  await Promise.allSettled(
    Array.from(assets).map(async (asset) => put(ASSET_CACHE, asset, await fetch(asset, { cache: "reload" }))),
  )
}

self.addEventListener("install", (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()))
})

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys()
      await Promise.all(names.filter((name) => name.startsWith("quizmaster-") && !OWN_CACHES.includes(name)).map((name) => caches.delete(name)))
      await self.clients.claim()
    })(),
  )
})

/** Hashed assets never change under their URL: the cache is the fast path. */
async function cacheFirst(request, cacheName) {
  const cached = await caches.match(request)
  if (cached) return cached
  const response = await fetch(request)
  await put(cacheName, request, response.clone())
  return response
}

/**
 * Answers from the cache at once and refreshes it in the background, so a page
 * opens instantly offline and is up to date by the next time it is opened.
 */
async function staleWhileRevalidate(event, request, cacheName, fallback) {
  const cached = await caches.match(request)
  const update = fetch(request)
    .then(async (response) => {
      await put(cacheName, request, response.clone())
      return response
    })
    .catch(() => null)

  /* Keep the worker alive long enough to finish the refresh it started. */
  if (cached) {
    event.waitUntil(update)
    return cached
  }
  const fresh = await update
  if (fresh) return fresh
  if (fallback) {
    const shell = await caches.match(FALLBACK)
    if (shell) return shell
  }
  return Response.error()
}

self.addEventListener("fetch", (event) => {
  const request = event.request
  if (request.method !== "GET") return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  /* The account, the AI import and the health check are never cached. */
  if (url.pathname.startsWith("/api/")) return

  if (isBuildAsset(url.pathname) || isOnDemandAsset(url.pathname)) {
    event.respondWith(cacheFirst(request, ASSET_CACHE))
    return
  }

  if (request.mode === "navigate") {
    event.respondWith(staleWhileRevalidate(event, request, PAGE_CACHE, true))
    return
  }

  event.respondWith(staleWhileRevalidate(event, request, PAGE_CACHE, false))
})
