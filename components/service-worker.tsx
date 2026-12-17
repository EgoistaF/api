"use client"

import * as React from "react"

/**
 * Registers the service worker that makes the app open without a network.
 *
 * Only in a production build: in development the dev server hands out chunks
 * that change on every edit, and a cache in front of them breaks hot reload.
 * Registration waits for the page to finish loading, so it never competes
 * with the first render for bandwidth.
 */
export function ServiceWorker() {
  React.useEffect(() => {
    if (process.env.NODE_ENV !== "production") return
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return

    const register = () => {
      void navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
        /* A browser that refuses it simply stays online-only. */
      })
    }

    if (document.readyState === "complete") {
      register()
      return
    }
    window.addEventListener("load", register, { once: true })
    return () => window.removeEventListener("load", register)
  }, [])

  return null
}
