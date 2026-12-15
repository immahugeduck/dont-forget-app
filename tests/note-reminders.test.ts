import { describe, expect, it } from "vitest"
import { reminderLines, planNoteReminders, isNoteReminderDue } from "@/lib/note-reminders"
const day = "2030-01-08"
const now = new Date("2030-01-08T08:00:00Z")
describe("inline note reminders", () => {
  it("schedules each timed line independently in the user's time zone", () => {
    const result = planNoteReminders("Call Maya @3pm\nNo alert\nTake medicine @16:30", day, "America/New_York", [], now)
    expect(result.map(r => [r.text, r.line, r.at])).toEqual([["Call Maya", 0, "2030-01-08T20:00:00.000Z"], ["Take medicine", 2, "2030-01-08T21:30:00.000Z"]])
  })
  it("leaves emails and invalid times alone and handles midnight", () => {
    expect(reminderLines("me@example.com\nCall @25:00\n@3pm\nCheck @12am").map(r => r.dueTime)).toEqual(["00:00"])
  })
  it("cancels removed lines and reschedules changed times", () => {
    const original = planNoteReminders("Call Maya @3pm\nMedicine @4pm", day, "UTC", [], now)
    const edited = planNoteReminders("Call Maya @5pm", day, "UTC", original, now)
    expect(edited).toHaveLength(1)
    expect(edited[0].at).toBe("2030-01-08T17:00:00.000Z")
    expect(edited[0].key).not.toBe(original[0].key)
  })
  it("keeps delivered state when text is reordered or replayed offline", () => {
    const original = planNoteReminders("Call @3pm\nMedicine @4pm", day, "UTC", [], now).map(r => ({ ...r, sent: true }))
    const reordered = planNoteReminders("Medicine @4pm\nCall @3pm", day, "UTC", original, new Date("2030-01-08T18:00:00Z"))
    expect(reordered.map(r => [r.line, r.sent])).toEqual([[0, true], [1, true]])
    expect(reordered.map(r => r.key)).toEqual([original[1].key, original[0].key])
  })
  it("does not resurrect reminders whose time has already passed", () => {
    expect(planNoteReminders("New @7am", day, "UTC", [], now)).toEqual([])
    expect(planNoteReminders("New @3pm", day, null, [], now)).toEqual([])
  })
  it("keeps separate identities for identical lines", () => {
    const result = planNoteReminders("Call @3pm\nCall @3pm", day, "UTC", [], now)
    expect(new Set(result.map(r => r.key)).size).toBe(2)
  })
  it("handles daylight saving offsets", () => {
    expect(planNoteReminders("Call @3pm", "2030-07-08", "America/New_York", [], now)[0].at).toBe("2030-07-08T19:00:00.000Z")
  })
  it("retries expired delivery leases without claiming active ones", () => {
    const reminder = planNoteReminders("Call @3pm", day, "UTC", [], now)[0]
    const due = new Date("2030-01-08T15:01:00Z")
    expect(isNoteReminderDue(reminder, due)).toBe(true)
    expect(isNoteReminderDue({ ...reminder, sent: true }, due)).toBe(false)
    expect(isNoteReminderDue({ ...reminder, leaseUntil: "2030-01-08T15:05:00Z" }, due)).toBe(false)
    expect(isNoteReminderDue({ ...reminder, leaseUntil: "2030-01-08T15:00:00Z" }, due)).toBe(true)
  })
})
