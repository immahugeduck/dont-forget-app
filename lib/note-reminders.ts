import { parseTaskTime } from "./task-time-shortcut"
import { zonedTimeToUtc } from "./reminder-time"

export interface NoteLineReminder {
  key: string
  line: number
  text: string
  dueTime: string
  at: string
  sent: boolean
  leaseUntil?: string | null
}

/** Identities survive reordering without re-arming reminders already delivered. */
export function reminderLines(content: string) {
  const occurrences = new Map<string, number>()
  return content.split(/\r?\n/).flatMap((line, index) => {
    const parsed = parseTaskTime(line)
    if (!parsed?.text) return []
    const signature = JSON.stringify([parsed.text, parsed.dueTime])
    const occurrence = occurrences.get(signature) ?? 0
    occurrences.set(signature, occurrence + 1)
    return [{ key: JSON.stringify([parsed.text, parsed.dueTime, occurrence]), line: index, ...parsed }]
  })
}

export function planNoteReminders(content: string, day: string, tz: string | null, previous: NoteLineReminder[], now = new Date()): NoteLineReminder[] {
  const old = new Map(previous.map(reminder => [reminder.key, reminder]))
  return reminderLines(content).flatMap(line => {
    const existing = old.get(line.key)
    if (existing) return [{ ...existing, line: line.line }]
    const at = tz ? zonedTimeToUtc(day, line.dueTime, tz) : null
    if (!at || at <= now) return []
    return [{ ...line, at: at.toISOString(), sent: false }]
  })
}

export function isNoteReminderDue(reminder: NoteLineReminder, now = new Date()) {
  const at = Date.parse(reminder.at)
  return !reminder.sent && Number.isFinite(at) && at <= now.getTime() &&
    (!reminder.leaseUntil || Date.parse(reminder.leaseUntil) <= now.getTime())
}
