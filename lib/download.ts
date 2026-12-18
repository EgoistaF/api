"use client"

/** Hands the browser a file to save. The blob URL is let go straight after. */
export function downloadText(filename: string, text: string, mime: string) {
  const url = URL.createObjectURL(new Blob([text], { type: mime }))
  const link = document.createElement("a")
  link.href = url
  link.download = filename
  link.rel = "noopener"
  document.body.appendChild(link)
  link.click()
  link.remove()
  /* Revoked on the next tick: Safari has not started the download yet. */
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
