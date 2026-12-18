"use client"

import { AlertTriangle, Download } from "lucide-react"
import { useStore } from "@/lib/store"
import { downloadText } from "@/lib/download"
import { Button } from "@/components/ui/button"

/**
 * Shown when this device has stopped accepting saves.
 *
 * Until now that failed in silence: the app kept working from memory and the
 * evening's answers went with the tab. A browser runs out of room for reasons
 * that are nothing to do with this app — private mode, a full disk, a quota
 * shared with every other site — so the only thing to do is say so while the
 * work is still on screen, and offer the one action that keeps it.
 */
export function SaveWarning() {
  const { saveFailed, exportState } = useStore()
  if (!saveFailed) return null

  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-3 border-b-2 border-destructive bg-destructive/10 px-4 py-3 text-sm font-semibold"
    >
      <AlertTriangle className="size-5 shrink-0 text-destructive" />
      <p className="min-w-0 flex-1">
        Не удалось сохранить на этом устройстве — кончилось место в браузере. Занятия этой сессии пропадут, если
        закрыть вкладку. Скачайте копию и освободите место.
      </p>
      <Button
        size="sm"
        className="font-bold"
        onClick={() =>
          downloadText(
            `quizmaster-backup-${new Date().toISOString().slice(0, 10)}.json`,
            exportState(),
            "application/json",
          )
        }
      >
        <Download className="size-4" />
        Скачать копию
      </Button>
    </div>
  )
}
