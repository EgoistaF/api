"use client"

import * as React from "react"
import { Copy, Download } from "lucide-react"
import { toast } from "sonner"
import type { StudySet } from "@/lib/types"
import {
  buildExport,
  cardCount,
  exportFilename,
  fileBody,
  FORMAT_LABELS,
  MIME,
  type ColumnOrder,
  type ExportFormat,
} from "@/lib/export"
import { downloadText } from "@/lib/download"
import { plural } from "@/lib/text"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Switch } from "@/components/ui/switch"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"

const FORMATS: ExportFormat[] = ["csv", "tsv", "anki"]

/**
 * Saving cards as a file.
 *
 * The separator and the column order are the same choices the import dialog
 * offers, so that what comes out here goes back in there — which is the point:
 * an export nobody can read back is a dead end.
 */
export function ExportDialog({
  sets,
  trigger,
  description,
}: {
  sets: StudySet[]
  trigger: React.ReactNode
  description?: string
}) {
  const [open, setOpen] = React.useState(false)
  const [format, setFormat] = React.useState<ExportFormat>("csv")
  const [columns, setColumns] = React.useState<ColumnOrder>("term-first")
  /* Off by default: a header row is one junk card when the file is pasted back. */
  const [header, setHeader] = React.useState(false)
  const [setColumn, setSetColumn] = React.useState(sets.length > 1)

  const many = sets.length > 1
  /* Rebuilt from the parts rather than the object: a fresh object every render
     would make the memo pointless. */
  const text = React.useMemo(
    () => buildExport(sets, { format, columns, header, setColumn: setColumn || many }),
    [sets, format, columns, header, setColumn, many],
  )
  const total = cardCount(sets)
  const preview = text.split(/\r?\n/).filter(Boolean).slice(0, 3)

  function save() {
    downloadText(exportFilename(sets, format), fileBody(text, format), MIME[format])
    toast.success(`Файл сохранён: ${total} ${plural(total, "карточка", "карточки", "карточек")}`)
    setOpen(false)
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      toast.success("Скопировано в буфер обмена")
    } catch {
      toast.error("Браузер не дал доступ к буферу обмена")
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Экспорт</DialogTitle>
          <DialogDescription>
            {description ??
              `${total} ${plural(total, "карточка", "карточки", "карточек")} в файл. CSV и TSV читаются обратно импортом в самом приложении.`}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div>
            <Label className="mb-2 block">Формат</Label>
            <RadioGroup value={format} onValueChange={(value) => setFormat(value as ExportFormat)} className="gap-2">
              {FORMATS.map((item) => (
                <label key={item} data-format={item} className="flex items-center gap-2 text-sm">
                  <RadioGroupItem value={item} /> {FORMAT_LABELS[item]}
                </label>
              ))}
            </RadioGroup>
          </div>

          <div>
            <Label className="mb-2 block">Порядок колонок</Label>
            <RadioGroup value={columns} onValueChange={(value) => setColumns(value as ColumnOrder)} className="gap-2">
              <label className="flex items-center gap-2 text-sm">
                <RadioGroupItem value="term-first" /> Термин, затем перевод
              </label>
              <label className="flex items-center gap-2 text-sm">
                <RadioGroupItem value="definition-first" /> Перевод, затем термин
              </label>
            </RadioGroup>
          </div>

          {format !== "anki" && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="export-header" className="text-sm font-normal">
                  Первая строка — названия колонок
                  {(setColumn || many) && <span className="block text-xs text-muted-foreground">Нужна для колонки «Модуль»</span>}
                </Label>
                <Switch
                  id="export-header"
                  checked={header || setColumn || many}
                  disabled={setColumn || many}
                  onCheckedChange={setHeader}
                />
              </div>
              {!many && (
                <div className="flex items-center justify-between gap-3">
                  <Label htmlFor="export-set" className="text-sm font-normal">
                    Колонка с названием модуля
                  </Label>
                  <Switch id="export-set" checked={setColumn} onCheckedChange={setSetColumn} />
                </div>
              )}
            </div>
          )}

          <div className="rounded-lg bg-secondary p-3">
            <p className="text-xs font-bold text-muted-foreground">
              {exportFilename(sets, format)}
              {format === "anki" && " · в Anki: Файл → Импорт"}
            </p>
            <pre className="mt-2 overflow-x-auto whitespace-pre text-xs">{preview.join("\n") || "—"}</pre>
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" onClick={copy} className="font-bold">
            <Copy className="size-4" />
            Копировать
          </Button>
          <Button onClick={save} disabled={!total} className="font-bold">
            <Download className="size-4" />
            Скачать файл
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
