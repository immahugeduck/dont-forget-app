import { z } from "zod"

export const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
  .refine(value => value >= "2020-01-01" && value <= "2040-12-31" &&
    !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value,
  "Use a real calendar date between 2020 and 2040")
export const calendarTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM (24 hour)")

// These are wall-clock times on the planner, deliberately not UTC timestamps.
export const createEventShape = {
  requestId: z.string().uuid().describe("Generate a UUID for this event. Reuse it unchanged when retrying."),
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(4000).default(""),
  date: calendarDate.describe("Date in the user's local planner calendar."),
  allDay: z.boolean().default(false),
  startTime: calendarTime.optional(),
  endTime: calendarTime.optional(),
}

export const createEventSchema = z.object(createEventShape).strict().superRefine((value, ctx) => {
  if (value.allDay && (value.startTime || value.endTime)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "All-day events cannot have start or end times" })
  } else if (!value.allDay && !value.startTime) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Timed events require startTime" })
  }
  if (value.endTime && value.startTime && value.endTime <= value.startTime) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "endTime must be after startTime on the same day" })
  }
})
export type CreateEvent = z.infer<typeof createEventSchema>

export const listEventsShape = { start: calendarDate, end: calendarDate }
export const listEventsSchema = z.object(listEventsShape).strict().refine(value => {
  const days = (Date.parse(value.end) - Date.parse(value.start)) / 86400000
  return days >= 0 && days <= 30
}, "Choose an inclusive range of at most 31 days")

export const connectorSchema = z.object({
  name: z.string().trim().min(1).max(80),
  canRead: z.boolean().default(false),
}).strict()
