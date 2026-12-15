"use client"

import { useState } from "react"
import { CalendarDays, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import type { CalendarEvent } from "@/lib/calendar"

export function CalendarEvents({ events, onRemove }: { events: CalendarEvent[]; onRemove: (id: string) => Promise<void> }) {
  const [removing, setRemoving] = useState<string | null>(null)
  const [error, setError] = useState("")
  if (!events.length) return null
  return <section aria-label="Calendar events" className="space-y-2 mb-4">
    <h4 className="text-xs font-medium text-muted-foreground flex items-center gap-2"><CalendarDays className="size-4" />Calendar events</h4>
    {events.map(event => <div key={event.id} className="rounded-lg border border-primary/20 bg-primary/5 p-2 flex gap-2 items-start">
      <div className="flex-1 min-w-0">
        <p className="text-xs text-muted-foreground">{event.all_day ? "All day" : `${event.start_time?.slice(0, 5) ?? ""}${event.end_time ? ` – ${event.end_time.slice(0, 5)}` : ""}`}</p>
        <p className="text-sm font-medium break-words">{event.title}</p>
        {event.description && <p className="text-xs text-muted-foreground whitespace-pre-wrap break-words">{event.description}</p>}
      </div>
      <Button variant="ghost" size="icon" className="size-11 shrink-0" disabled={!!removing} aria-label={`Remove event: ${event.title}`} onClick={async () => {
        if (!confirm(`Remove “${event.title}” from your calendar?`)) return
        setRemoving(event.id)
        setError("")
        try { await onRemove(event.id) }
        catch { setError("Could not remove this event. Check your connection and try again.") }
        finally { setRemoving(null) }
      }}><Trash2 className="size-3.5" /></Button>
    </div>)}
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
  </section>
}
