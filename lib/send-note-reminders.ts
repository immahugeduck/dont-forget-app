import "server-only"
import { createHash } from "node:crypto"
import { and, eq, sql } from "drizzle-orm"
import { db } from "@/lib/db"
import { notes } from "@/lib/db/schema"
import { isNoteReminderDue, type NoteLineReminder } from "@/lib/note-reminders"

export interface JournalAlert { title: string; body: string; url: string; tag: string; dueAt: string }
type Delivery = (userId: string, alert: JournalAlert, changedAt: Date | null, at: Date) => Promise<{ delivered: boolean; terminal: boolean }>

/** Claims are serialized with note saves. Leases retry after a worker crash. */
export async function deliverInlineNoteReminders(now: Date, send: Delivery) {
  const candidates = await db.select().from(notes).where(sql`exists (
    select 1 from jsonb_array_elements(${notes.lineReminders}) as r
    where r->>'sent' = 'false' and r->>'at' <= ${now.toISOString()}
    and (r->>'leaseUntil' is null or r->>'leaseUntil' <= ${now.toISOString()})
  )`).limit(100)
  let sent = 0
  for (const note of candidates) {
    for (const candidate of note.lineReminders.filter(r => isNoteReminderDue(r, now))) {
      const lease = new Date(now.getTime() + 5 * 60_000).toISOString()
      const update = async (change: (current: NoteLineReminder) => NoteLineReminder | null) => db.transaction(async tx => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${note.userId}), hashtext(${note.date}))`)
        const scope = and(eq(notes.id, note.id), eq(notes.userId, note.userId))
        const [current] = await tx.select().from(notes).where(scope).limit(1)
        const reminder = current?.lineReminders.find(r => r.key === candidate.key && r.at === candidate.at)
        if (!current || !reminder) return null
        const next = change(reminder)
        if (!next) return null
        await tx.update(notes).set({ lineReminders: current.lineReminders.map(r => r.key === next.key ? next : r) }).where(scope)
        return { reminder: next, changedAt: current.updatedAt }
      })
      const claim = await update(reminder => isNoteReminderDue(reminder, now) ? { ...reminder, leaseUntil: lease } : null)
      if (!claim) continue
      const day = note.date.slice(0, 10)
      const alert = {
        title: "Journal reminder", body: claim.reminder.text,
        url: `/?date=${encodeURIComponent(day)}&journalCategory=${encodeURIComponent(note.date.slice(11))}`,
        tag: `journal-${note.id}-${createHash("sha256").update(candidate.key).digest("hex").slice(0, 16)}`, dueAt: candidate.at,
      }
      let result: Awaited<ReturnType<Delivery>>
      try { result = await send(note.userId, alert, claim.changedAt, new Date(candidate.at)) }
      catch { continue } // Lease expires and another tick can retry.
      if (result.delivered) sent++
      await update(reminder => reminder.leaseUntil === lease
        ? { ...reminder, sent: result.delivered || result.terminal, leaseUntil: result.delivered || result.terminal ? null : lease }
        : null)
    }
  }
  return sent
}
