import "server-only"
import { and, asc, eq, gte, lte } from "drizzle-orm"
import { db } from "@/lib/db"
import { events } from "@/lib/db/schema"
import type { AgentConnection } from "./auth"
import { createEventSchema, listEventsSchema } from "./validation"
import { ConnectorError } from "./http"

export function eventJson(event: typeof events.$inferSelect) {
  return { id: event.id, title: event.title, description: event.description, date: event.date,
    start_time: event.startTime, end_time: event.endTime, all_day: event.allDay }
}

export async function addCalendarEvent(connection: AgentConnection, input: unknown) {
  const value = createEventSchema.parse(input)
  const row = {
    id: value.requestId, userId: connection.userId, title: value.title,
    description: value.description, date: value.date, allDay: value.allDay,
    startTime: value.startTime ?? null, endTime: value.endTime ?? null,
  }
  const [created] = await db.insert(events).values(row).onConflictDoNothing({ target: events.id }).returning()
  if (created) return { event: eventJson(created), created: true }

  // A retry returns the original event only for the same owner and payload.
  // This also handles concurrent retries without adding duplicates.
  const [existing] = await db.select().from(events).where(and(eq(events.id, value.requestId), eq(events.userId, connection.userId)))
  if (!existing || existing.title !== row.title || (existing.description ?? "") !== row.description ||
    existing.date !== row.date || existing.allDay !== row.allDay ||
    (existing.startTime?.slice(0, 5) ?? null) !== row.startTime ||
    (existing.endTime?.slice(0, 5) ?? null) !== row.endTime) {
    throw new ConnectorError(409, "requestId has already been used. Use a new UUID for a different event.")
  }
  return { event: eventJson(existing), created: false }
}

export async function listCalendarEvents(connection: AgentConnection, input: unknown) {
  if (!connection.canRead) throw new ConnectorError(403, "This connection has permission to add events only")
  const { start, end } = listEventsSchema.parse(input)
  const rows = await db.select().from(events).where(and(eq(events.userId, connection.userId), gte(events.date, start), lte(events.date, end)))
    .orderBy(asc(events.date), asc(events.startTime), asc(events.id)).limit(501)
  return { events: rows.slice(0, 500).map(eventJson), truncated: rows.length > 500 }
}
