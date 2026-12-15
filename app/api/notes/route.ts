import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { notes } from "@/lib/db/schema"
import { getUserId } from "@/lib/auth-helpers"
import { and, asc, eq, sql } from "drizzle-orm"
import { z } from "zod"
import { resolveTimeZone } from "@/lib/due-reminders"
import { planNoteReminders, reminderLines } from "@/lib/note-reminders"

const noteInput = z.object({ key: z.string().min(1).max(256), content: z.string().max(100_000).default(""), tz: z.string().max(100).optional() })

// POST /api/notes  { key, content }  -> upsert a note by its (user, key)
export async function POST(request: Request) {
  const userId = await getUserId()
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const parsed = noteInput.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: "Invalid note" }, { status: 400 })
  const { key, content } = parsed.data
  const inline = /^\d{4}-\d{2}-\d{2}-.+/.test(key)
  const lines = inline ? reminderLines(content) : []
  if (lines.length > 100) return NextResponse.json({ error: "Use at most 100 reminder lines per note" }, { status: 400 })
  const tz = lines.length ? await resolveTimeZone(userId, parsed.data.tz) : null
  if (lines.length && !tz) return NextResponse.json({ error: "Your time zone is needed to schedule @ reminders. Reopen the app and try again." }, { status: 400 })

  const saved = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}), hashtext(${key}))`)
    const scope = and(eq(notes.userId, userId), eq(notes.date, key))
    const [previous] = await tx.select().from(notes).where(scope).orderBy(asc(notes.id)).limit(1)
    const lineReminders = inline ? planNoteReminders(content, key.slice(0, 10), tz, previous?.lineReminders ?? []) : []
    const reminderAt = !content.trim() || lines.length ? null : previous?.reminderAt ?? null
    await tx.update(notes).set({ content, lineReminders: [], reminderAt: null, updatedAt: new Date() }).where(scope)
    if (previous) {
      // Old duplicate rows must not create duplicate alerts.
      await tx.update(notes).set({ lineReminders, reminderAt }).where(and(scope, eq(notes.id, previous.id)))
    } else if (content.trim()) {
      await tx.insert(notes).values({ userId, date: key, content, lineReminders })
    }
    return { lineReminders, reminderAt }
  })

  return NextResponse.json({ success: true, ...saved })
}

// DELETE /api/notes  { key }
export async function DELETE(request: Request) {
  const userId = await getUserId()
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  let body: { key?: string }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 })
  }

  const { key } = body
  if (!key) {
    return NextResponse.json({ error: "Missing key" }, { status: 400 })
  }

  await db.delete(notes).where(and(eq(notes.userId, userId), eq(notes.date, key)))

  return NextResponse.json({ success: true })
}
