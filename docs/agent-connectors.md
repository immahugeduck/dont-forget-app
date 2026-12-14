# Agent calendar connector

The first connector lets agents add single-day events to the **Don't Forget planner**.
It supports remote MCP (Streamable HTTP), Custom GPT Actions (OpenAPI), and ordinary
HTTP agents. It does not sync Google/Apple/Outlook calendars or grant access to
notes, tasks, reminders, categories, or account settings.

## Deploy

1. Run `scripts/015_agent_connectors.sql` in your Supabase SQL editor, after the
   existing app migrations. It creates one table; existing events are unchanged.
2. Deploy this branch with the existing Supabase auth and PostgreSQL configuration.
3. Set `APP_URL` to the canonical HTTPS app origin (no trailing path). The OpenAPI
   schema uses this as its server URL; otherwise it uses the existing Vercel
   production URL fallback. A development/preview schema will point at production
   unless you explicitly configure `APP_URL` for that instance.
4. Sign in, select **Connect agents**, name your agent, and create a connection.
   Copy the key immediately; it is displayed once and is not recoverable.

No shared agent secret or provider OAuth credentials are needed. Existing app
sign-in manages keys; the agent API only accepts its own bearer keys.

## MCP

Use a client that supports a **remote Streamable HTTP** MCP server with a custom
header:

```text
URL: https://YOUR_APP/api/connectors/mcp
Authorization: Bearer YOUR_CONNECTION_KEY
```

`add_calendar_event` is always available. `list_calendar_events` is advertised
only when the key has optional read permission. The server is stateless and
returns JSON responses; there is no persistent SSE stream or session. It uses the
official MCP SDK. GET and DELETE return 405, as permitted for stateless transport.
Every POST revalidates the key, including subsequent messages from an initialized
client. Browser Origin headers must match the app origin; cross-origin browser
clients and OAuth-only MCP clients are not supported by this first version.

## Custom GPT Action

In the GPT editor, add an Action and import:

```text
https://YOUR_APP/api/connectors/openapi
```

Select **API key → Bearer** authentication and paste the key. Event creation is
marked consequential so the client can apply its normal action confirmation.
Read operations require the optional read permission; a write-only key gets 403.
This is an Action for a custom GPT, not an installable ChatGPT directory app.

## HTTP API

```sh
curl -X POST 'https://YOUR_APP/api/connectors/calendar/events' \
  -H "Authorization: Bearer $DONT_FORGET_AGENT_KEY" \
  -H 'Content-Type: application/json' \
  --data '{
    "requestId": "58769615-ef57-427a-a921-76ce1e29f694",
    "title": "Dentist appointment",
    "description": "Bring insurance card",
    "date": "2028-02-29",
    "startTime": "09:00",
    "endTime": "10:00"
  }'
```

Generate a new UUID as `requestId` for each logical event. Reuse the **same UUID
and input** when retrying after a timeout. Creation returns 201; an identical
retry returns the original event with 200. A reused UUID with different input
returns 409. Ownership is derived from the key; sending `userId` or unknown input
fields is rejected by the HTTP API. Concurrent identical requests create one row.

Dates must be real `YYYY-MM-DD` dates between 2020 and 2040 (the planner's range).
Times must be `HH:MM`, 24-hour **local planner wall time**, not UTC timestamps.
There is no timezone conversion: an event entered as 09:00 displays as 09:00 on
every device. Ask the user when date/time is ambiguous. For an all-day event,
set `allDay: true` and omit both times. Timed events require a start time; the
optional end time must be later on the same day. Recurrence, overnight events,
invitations, and event notifications are not implemented.

With read permission, `GET /api/connectors/calendar/events?start=2028-02-01&end=2028-02-29`
returns `{ events, truncated }`. Ranges are inclusive and limited to 31 days;
responses are limited to 500 events. If `truncated` is true, narrow the range.
Only events belonging to the key owner are returned.

Events appear above notes in both the week cards and focused day view, across
categories. Reopen or refresh the planner to load agent changes (also reloads on
returning from the background). Users can remove events themselves. Agent keys
cannot edit or delete events, or manage other keys.

## Credentials and limits

Each key contains 256 random bits. Only its SHA-256 hash and a display prefix are
stored. Key responses and agent responses use `Cache-Control: no-store`.
Connections expire after 90 days. **Disconnect** revokes the key immediately;
already-created events remain. Create another key to reconnect. Keep the key in
your agent's secret store, never in a URL or public config file.

The migration enables RLS with no browser role grants/policies on key storage.
The server accesses PostgreSQL as the app's existing database owner, so all
management and event queries explicitly scope to the authenticated user/key.
Connector requests allow at most 60 requests per minute **per server instance per
key**; this is a basic limiter, not a distributed quota. JSON bodies are bounded
to 32 KiB. A production-wide quota can be added with shared rate-limit storage.

## Verification

`npm test` includes an embedded PostgreSQL integration suite that runs the real
table migrations and exercises key isolation, hashing, expiry/revocation,
write-only versus read access, concurrent retries, owner-only deletion,
validation, and the official SDK's MCP initialization/discovery/tool calls.

Future provider connectors can reuse key management and add a separately
authorized adapter. External calendar providers require their own OAuth and
provider-specific scopes; this implementation does not imply that access.
