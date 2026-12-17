"use client"

import { Keyboard } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Kbd, KbdGroup } from "@/components/ui/kbd"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"

export type KeyHintItem = {
  /** The keys that do it, e.g. ["1", "…", "4"] or ["Ctrl", "Space"]. */
  keys: string[]
  label: string
}

/** Every mode can be left with Esc, so no mode spells that out itself. */
export const EXIT_HINT: KeyHintItem = { keys: ["Esc"], label: "Выйти из режима" }

/**
 * The list of shortcuts for the mode you are in. A shortcut nobody is told
 * about is a shortcut nobody uses, and the three modes that had keys never
 * said so anywhere.
 */
export function KeyHint({ items }: { items: KeyHintItem[] }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Горячие клавиши">
          <Keyboard className="size-5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72">
        <p className="text-sm font-bold">Горячие клавиши</p>
        <dl className="mt-3 space-y-2">
          {[...items, EXIT_HINT].map((item) => (
            <div key={item.label} className="flex items-baseline justify-between gap-3">
              <dd className="order-2 min-w-0 flex-1 text-right text-xs text-muted-foreground">{item.label}</dd>
              <dt className="order-1">
                <KbdGroup>
                  {item.keys.map((key, position) => (
                    <Kbd key={`${key}-${position}`}>{key}</Kbd>
                  ))}
                </KbdGroup>
              </dt>
            </div>
          ))}
        </dl>
      </PopoverContent>
    </Popover>
  )
}
