import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { checklists, taskReminders, notes } from "@/lib/db/schema"
import { getUserId } from "@/lib/auth-helpers"
import { and, asc, eq, gte, isNotNull, lte, sql } from "drizzle-orm"

export const dynamic = "force-dynamic"

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/**
 * GET /api/notifications/schedule?from=YYYY-MM-DD&to=YYYY-MM-DD
 * Open (not completed) checklist items in the date range, with their due time
 * and any explicit reminder. The native app uses this to schedule local
 * notifications on the device. Dates are the client's local calendar days.
 */
export async function GET(request: Request) {
  // Taken before reading, so anything changed after this isn't counted as synced.
  const serverTime = new Date().toISOString()
  const userId = await getUserId()
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const { searchParams } = new URL(request.url)
  const from = searchParams.get("from") ?? ""
  const to = searchParams.get("to") ?? ""
  if (!DATE_RE.test(from) || !DATE_RE.test(to) || from > to) {
    return NextResponse.json({ error: "from and to must be YYYY-MM-DD" }, { status: 400 })
  }

  const rows = await db
    .select({
      id: checklists.id,
      text: checklists.text,
      date: checklists.date,
      category: checklists.category,
      dueTime: checklists.dueTime,
      reminderAt: taskReminders.reminderDatetime,
    })
    .from(checklists)
    .leftJoin(taskReminders, eq(taskReminders.checklistId, checklists.id))
    .where(
      and(
        eq(checklists.userId, userId),
        eq(checklists.completed, false),
        gte(checklists.date, from),
        lte(checklists.date, to),
      ),
    )
    .limit(500)

  // Explicit reminders can also point at items outside the range (e.g. a
  // reminder set today for a task next month).
  const now = new Date()
  const extra = await db
    .select({
      id: checklists.id,
      text: checklists.text,
      date: checklists.date,
      category: checklists.category,
      dueTime: checklists.dueTime,
      reminderAt: taskReminders.reminderDatetime,
    })
    .from(taskReminders)
    .innerJoin(checklists, eq(taskReminders.checklistId, checklists.id))
    .where(and(eq(taskReminders.userId, userId), eq(checklists.completed, false), gte(taskReminders.reminderDatetime, now)))
    .limit(200)

  const byId = new Map<string, (typeof rows)[number]>()
  for (const r of [...rows, ...extra]) byId.set(r.id, r)

  // Filter and prioritize in SQL, before limiting rows. Delivered history must
  // never crowd a pending alert out of the phone's local schedule.
  const nextJournalAt = sql<Date | null>`least(
    case when ${notes.reminderAt} > ${now.toISOString()}::timestamptz then ${notes.reminderAt} end,
    (select min((r->>'at')::timestamptz)
      from jsonb_array_elements(${notes.lineReminders}) as r
      where r->>'sent' = 'false' and (r->>'at')::timestamptz > ${now.toISOString()}::timestamptz)
  )`
  const journal = await db.select().from(notes)
    .where(and(eq(notes.userId, userId), isNotNull(nextJournalAt)))
    .orderBy(asc(nextJournalAt), asc(notes.id)).limit(500)
  const journalItems = journal.flatMap(note => {
    const day = note.date.slice(0, 10)
    const category = note.date.slice(11)
    const lines = note.lineReminders.filter(r => !r.sent && new Date(r.at) > now).map(r => ({
      id: `journal:${note.id}:${r.key}`, kind: "journal", text: r.text, date: day, category,
      dueTime: null, reminderAt: r.at,
    }))
    if (note.reminderAt && note.reminderAt > now) lines.push({
      id: `journal:${note.id}:legacy`, kind: "journal", text: "Revisit your journal note", date: day, category,
      dueTime: null, reminderAt: note.reminderAt.toISOString(),
    })
    return lines
  }).sort((a, b) => Date.parse(a.reminderAt) - Date.parse(b.reminderAt) || a.id.localeCompare(b.id)).slice(0, 500)

  return NextResponse.json({
    serverTime,
    items: [...[...byId.values()].map((r) => ({
      id: r.id,
      text: r.text,
      date: r.date,
      category: r.category,
      dueTime: r.dueTime ? String(r.dueTime).slice(0, 5) : null,
      reminderAt: r.reminderAt ? new Date(r.reminderAt).toISOString() : null,
    })), ...journalItems],
  })
}
