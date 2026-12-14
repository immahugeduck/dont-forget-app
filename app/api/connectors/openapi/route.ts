import { appBaseUrl } from "@/lib/auth-email"

// Import this schema in a custom GPT Action; other agents can use the same API.
export async function GET() {
  return Response.json({
    openapi: "3.1.0",
    info: { title: "Don't Forget Calendar", version: "1.0.0", description: "Add single-day events to Don't Forget. Date/time values are local calendar wall times. No external calendar sync or event notifications." },
    servers: [{ url: appBaseUrl() }],
    security: [{ bearerAuth: [] }],
    components: {
      securitySchemes: { bearerAuth: { type: "http", scheme: "bearer" } },
      schemas: {
        Event: { type: "object", properties: {
          id: { type: "string", format: "uuid" }, title: { type: "string" }, description: { type: ["string", "null"] },
          date: { type: "string", format: "date" }, start_time: { type: ["string", "null"] },
          end_time: { type: ["string", "null"] }, all_day: { type: ["boolean", "null"] },
        } },
        CreateEvent: { type: "object", additionalProperties: false, required: ["requestId", "title", "date"], properties: {
          requestId: { type: "string", format: "uuid", description: "Generate a UUID once for this event; reuse it and the identical payload on retries to prevent duplicates." },
          title: { type: "string", minLength: 1, maxLength: 200 }, description: { type: "string", maxLength: 4000, default: "" },
          date: { type: "string", format: "date", description: "Local planner date, YYYY-MM-DD, 2020 through 2040." },
          allDay: { type: "boolean", default: false },
          startTime: { type: "string", pattern: "^([01]\\d|2[0-3]):[0-5]\\d$", description: "Required for timed events. HH:MM local wall time (24 hour). Omit for all-day events." },
          endTime: { type: "string", pattern: "^([01]\\d|2[0-3]):[0-5]\\d$", description: "Optional; must be later than startTime on the same date. Omit for all-day events." },
        } },
      },
    },
    paths: { "/api/connectors/calendar/events": {
      post: {
        operationId: "addCalendarEvent", summary: "Add an event to Don't Forget", "x-openai-isConsequential": true,
        requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/CreateEvent" } } } },
        responses: {
          "201": { description: "Created", content: { "application/json": { schema: { type: "object", properties: { event: { $ref: "#/components/schemas/Event" }, created: { type: "boolean" } } } } } },
          "200": { description: "Identical retry; original event returned" },
          "400": { description: "Invalid input" }, "401": { description: "Invalid, expired, or revoked key" },
          "409": { description: "requestId already used with different data" }, "429": { description: "Rate limited; retry later" },
        },
      },
      get: {
        operationId: "listCalendarEvents", summary: "Read events (requires optional read permission)",
        parameters: ["start", "end"].map(name => ({ name, in: "query", required: true, description: "YYYY-MM-DD. Inclusive range, maximum 31 days.", schema: { type: "string", format: "date" } })),
        responses: {
          "200": { description: "Up to 500 events. If truncated, narrow the date range.", content: { "application/json": { schema: { type: "object", properties: {
            events: { type: "array", items: { $ref: "#/components/schemas/Event" } }, truncated: { type: "boolean" },
          } } } } }, "403": { description: "Connection does not have read permission" },
        },
      },
    } },
  })
}
