import "server-only"
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import type { AgentConnection } from "./auth"
import { addCalendarEvent, listCalendarEvents } from "./calendar"
import { createEventShape, listEventsShape } from "./validation"
import { ConnectorError } from "./http"
import { ZodError } from "zod"

export function calendarMcpServer(connection: AgentConnection) {
  const server = new McpServer({ name: "dont-forget-calendar", version: "1.0.0" })
  const result = async (work: () => Promise<unknown>) => {
    try { return { content: [{ type: "text" as const, text: JSON.stringify(await work()) }] } }
    catch (error) {
      const message = error instanceof ConnectorError || error instanceof ZodError
        ? error.message : "Calendar unavailable. Please try again later."
      return { isError: true, content: [{ type: "text" as const, text: message }] }
    }
  }
  server.registerTool("add_calendar_event", {
    title: "Add an event to Don't Forget",
    description: "Add a single-day event to the user's Don't Forget planner. Dates and HH:MM times are the user's local calendar wall time, not UTC. Ask if the date or time is unclear. Generate requestId as a UUID once and reuse the identical input on retries. Does not sync Google, Apple, or Outlook calendars and does not schedule notifications.",
    inputSchema: createEventShape,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, input => result(() => addCalendarEvent(connection, input)))
  if (connection.canRead) {
    server.registerTool("list_calendar_events", {
      title: "List Don't Forget calendar events",
      description: "Read up to 500 events in an inclusive range of at most 31 days from the user's Don't Forget calendar. Check truncated in the result; use a smaller date range if true. Does not read notes or tasks.",
      inputSchema: listEventsShape,
      annotations: { readOnlyHint: true, openWorldHint: false },
    }, input => result(() => listCalendarEvents(connection, input)))
  }
  return server
}
