import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { randomUUID } from "node:crypto"
import { readFile } from "node:fs/promises"
import * as schema from "@/lib/db/schema"
import { eq } from "drizzle-orm"

const database = vi.hoisted(() => ({ db: null as unknown }))
const owner = vi.hoisted(() => ({ id: null as string | null }))
vi.mock("@/lib/db", () => ({ get db() { return database.db } }))
vi.mock("@/lib/auth-helpers", () => ({ getUserId: async () => owner.id }))
import { POST as saveNote } from "@/app/api/notes/route"
import { GET as schedule } from "@/app/api/notifications/schedule/route"
import { POST as saveChecklist } from "@/app/api/checklists/route"
import { deliverInlineNoteReminders } from "@/lib/send-note-reminders"

const client = new PGlite()
const db = drizzle(client, { schema })
database.db = db
const userA = randomUUID(), userB = randomUUID()
const now = new Date("2030-01-08T08:00:00Z")
function request(body: unknown) {
  return new Request("https://example.test/api/notes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
}
async function note(content = "Call Maya @3pm\nMedicine @4pm") {
  const response = await saveNote(request({ key: "2030-01-08-personal", content, tz: "UTC" }))
  expect(response.status).toBe(200)
  return response.json()
}
beforeAll(async () => {
  await client.exec(`
    CREATE TABLE notes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL,
      date text NOT NULL, content text NOT NULL, reminder_at timestamptz,
      created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
    CREATE TABLE checklists (id uuid PRIMARY KEY, user_id uuid NOT NULL, date text NOT NULL,
      slot_id text NOT NULL, category text NOT NULL, text text NOT NULL, completed boolean DEFAULT false,
      position integer NOT NULL DEFAULT 0, due_time text, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
    CREATE TABLE task_reminders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL,
      checklist_id uuid NOT NULL UNIQUE REFERENCES checklists(id) ON DELETE CASCADE, reminder_datetime timestamptz NOT NULL,
      sent boolean DEFAULT false, source text NOT NULL DEFAULT 'manual', created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
  `)
  await client.exec(await readFile(new URL("../scripts/016_inline_note_reminders.sql", import.meta.url), "utf8"))
}, 30_000)
beforeEach(async () => {
  owner.id = userA
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(now)
  await client.exec("TRUNCATE notes, checklists, task_reminders CASCADE")
})
afterAll(async () => { vi.useRealTimers(); await client.close() })

describe("inline reminder persistence and delivery", () => {
  it("saves independent note times and exposes them to the native scheduler", async () => {
    const saved = await note()
    expect(saved.lineReminders.map((r: {at: string}) => r.at)).toEqual(["2030-01-08T15:00:00.000Z", "2030-01-08T16:00:00.000Z"])
    const response = await schedule(new Request("https://example.test/api/notifications/schedule?from=2030-01-08&to=2030-01-22"))
    const payload = await response.json()
    expect(payload.items).toHaveLength(2)
    expect(payload.items.map((r: {kind: string}) => r.kind)).toEqual(["journal", "journal"])
  })
  it("scopes note saves and native schedules to the signed-in user", async () => {
    await note()
    owner.id = userB
    const response = await schedule(new Request("https://example.test/api/notifications/schedule?from=2030-01-08&to=2030-01-22"))
    expect((await response.json()).items).toEqual([])
    await note("Other user @5pm")
    expect(await db.select().from(schema.notes)).toHaveLength(2)
    owner.id = null
    expect((await saveNote(request({ key: "2030-01-08-personal", content: "No" }))).status).toBe(401)
  })
  it("does not let delivered history crowd future reminders out of the native schedule", async () => {
    await db.insert(schema.notes).values(Array.from({ length: 501 }, (_, i) => ({
      userId: userA, date: `2029-01-01-archive-${i}`, content: "Delivered history",
      lineReminders: [{ key: `old-${i}`, line: 0, text: "Old", dueTime: "09:00", at: "2029-01-01T09:00:00.000Z", sent: true }],
    })))
    await note("Upcoming @3pm")
    const response = await schedule(new Request("https://example.test/api/notifications/schedule?from=2030-01-08&to=2030-01-22"))
    expect((await response.json()).items.map((item: { text: string }) => item.text)).toEqual(["Upcoming"])
  })
  it("selects the earliest pending notes and sorts all their alerts before capping", async () => {
    const line = (key: string, at: string) => ({ key, line: 0, text: key, dueTime: "09:00", at, sent: false })
    await db.insert(schema.notes).values([
      { userId: userA, date: "2030-01-08-heavy", content: "Many times", lineReminders: [
        line("early", "2030-01-08T09:00:00.000Z"),
        ...Array.from({ length: 99 }, (_, i) => line(`later-${i}`, "2030-01-20T09:00:00.000Z")),
      ] },
      ...Array.from({ length: 501 }, (_, i) => ({
        userId: userA, date: `2030-01-09-other-${i}`, content: "Upcoming",
        lineReminders: [line(`upcoming-${i}`, new Date(Date.parse("2030-01-09T09:00:00Z") + i * 60_000).toISOString())],
      })),
      { userId: userA, date: "2030-01-08-first", content: "Most urgent", lineReminders: [line("first", "2030-01-08T08:30:00.000Z")] },
    ])
    const response = await schedule(new Request("https://example.test/api/notifications/schedule?from=2030-01-08&to=2030-01-22"))
    const items = (await response.json()).items
    expect(items).toHaveLength(500)
    expect(items[0].text).toBe("first")
    expect(items[1].text).toBe("early")
    expect(items.every((item: { reminderAt: string }) => item.reminderAt < "2030-01-10")).toBe(true)
  })
  it("clears cancelled lines and preserves a legacy alert until inline reminders replace it", async () => {
    await note("Existing note")
    await db.update(schema.notes).set({ reminderAt: new Date("2030-01-08T14:00:00Z") })
    const legacy = await note("Changed note")
    expect(legacy.reminderAt).toBe("2030-01-08T14:00:00.000Z")
    expect((await note()).reminderAt).toBeNull()
    expect((await note("No times remain")).lineReminders).toEqual([])
  })
  it("delivers each line once and does not re-arm it on later saves", async () => {
    await note()
    const send = vi.fn(async () => ({ delivered: true, terminal: false }))
    const due = new Date("2030-01-08T16:01:00Z")
    expect(await deliverInlineNoteReminders(due, send)).toBe(2)
    expect(send.mock.calls).toHaveLength(2)
    expect(await deliverInlineNoteReminders(due, send)).toBe(0)
    await note("Medicine @4pm\nCall Maya @3pm")
    expect(await deliverInlineNoteReminders(due, send)).toBe(0)
    expect((await db.select().from(schema.notes))[0].lineReminders.every(r => r.sent)).toBe(true)
  })
  it("preserves delivery status if the note is reordered during delivery", async () => {
    await note("Call Maya @3pm\nNo time")
    const due = new Date("2030-01-08T15:01:00Z")
    const send = vi.fn(async () => { await note("No time\nCall Maya @3pm"); return { delivered: true, terminal: false } })
    expect(await deliverInlineNoteReminders(due, send)).toBe(1)
    const [row] = await db.select().from(schema.notes)
    expect(row.lineReminders[0]).toMatchObject({ line: 1, sent: true, leaseUntil: null })
    expect(await deliverInlineNoteReminders(due, send)).toBe(0)
  })
  it("leases failed sends and retries after expiration", async () => {
    await note("Call @3pm")
    const send = vi.fn(async () => ({ delivered: false, terminal: false }))
    const due = new Date("2030-01-08T15:01:00Z")
    expect(await deliverInlineNoteReminders(due, send)).toBe(0)
    expect(await deliverInlineNoteReminders(due, send)).toBe(0)
    expect(send).toHaveBeenCalledTimes(1)
    send.mockResolvedValue({ delivered: true, terminal: false })
    expect(await deliverInlineNoteReminders(new Date("2030-01-08T15:07:00Z"), send)).toBe(1)
  })
  it("does not restore an alert removed during a send", async () => {
    await note("Call @3pm")
    await deliverInlineNoteReminders(new Date("2030-01-08T15:01:00Z"), async () => {
      await note("Cancelled")
      return { delivered: true, terminal: false }
    })
    expect((await db.select().from(schema.notes))[0].lineReminders).toEqual([])
  })
  it("automatically creates task reminders and replaces an old manual time on @ edits", async () => {
    const id = randomUUID()
    const save = (time: string | null) => saveChecklist(request({ date: "2030-01-08", category: "personal", tz: "UTC",
      items: [{ id, text: "YMCA with Bree", completed: false, order: 0, due_time: time }] }))
    const first = await save("15:18")
    expect(first.status).toBe(200)
    const reminder = (await first.json()).reminders[0]
    expect(reminder).toMatchObject({ checklist_id: id, source: "due", sent: false, reminder_datetime: "2030-01-08T15:18:00.000Z" })
    await db.update(schema.taskReminders).set({ source: "manual" }).where(eq(schema.taskReminders.checklistId, id))
    expect((await (await save("17:00")).json()).reminders[0].source).toBe("due")
    expect((await (await save(null)).json()).reminders).toEqual([])
  })
  it("preserves a manual reminder on another day when a task name is edited", async () => {
    const id = randomUUID()
    await db.insert(schema.checklists).values({ id, userId: userA, date: "2030-01-08", slotId: "2030-01-08", category: "personal", text: "Original task" })
    await db.insert(schema.taskReminders).values({ userId: userA, checklistId: id, reminderDatetime: new Date("2030-01-09T17:00:00Z"), source: "manual" })
    const response = await saveChecklist(request({ date: "2030-01-08", category: "personal", tz: "UTC",
      items: [{ id, text: "Renamed task", completed: false, order: 0, due_time: null }] }))
    expect(response.status).toBe(200)
    expect((await response.json()).reminders[0]).toMatchObject({ source: "manual", reminder_datetime: "2030-01-09T17:00:00.000Z" })
  })
})
