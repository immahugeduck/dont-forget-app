import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { readFile } from "node:fs/promises"
import { randomUUID } from "node:crypto"
import { eq } from "drizzle-orm"
import * as schema from "@/lib/db/schema"

const database = vi.hoisted(() => ({ db: null as unknown }))
const owner = vi.hoisted(() => ({ id: null as string | null }))
vi.mock("@/lib/db", () => ({ get db() { return database.db } }))
vi.mock("@/lib/auth-helpers", () => ({ getUserId: async () => owner.id }))

import { GET as listConnections, POST as createConnection, DELETE as revokeConnection } from "@/app/api/connectors/route"
import { GET as listEvents, POST as createEvent } from "@/app/api/connectors/calendar/events/route"
import { DELETE as deleteEvent } from "@/app/api/calendar/events/route"
import { POST as mcp } from "@/app/api/connectors/mcp/route"
import { newConnectorKey, hashConnectorKey } from "@/lib/connectors/keys"
import { createEventSchema } from "@/lib/connectors/validation"

const sql = new PGlite()
const db = drizzle(sql, { schema })
database.db = db
const userA = randomUUID()
const userB = randomUUID()
const base = "https://planner.example"

function jsonRequest(path: string, body: unknown, token?: string, method = "POST") {
  return new Request(`${base}${path}`, { method, headers: {
    "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}),
  }, body: JSON.stringify(body) })
}
async function connect(canRead = false) {
  const response = await createConnection(jsonRequest("/api/connectors", { name: "Test agent", canRead }))
  expect(response.status).toBe(201)
  return response.json() as Promise<{ token: string; connection: { id: string; expiresAt: string } }>
}
const eventInput = () => ({ requestId: randomUUID(), title: "Dentist", date: "2028-02-29", startTime: "09:00", endTime: "10:00" })

beforeAll(async () => {
  await sql.exec("CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth; CREATE TABLE auth.users (id UUID PRIMARY KEY);")
  await sql.query("INSERT INTO auth.users VALUES ($1), ($2)", [userA, userB])
  await sql.exec("CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT null::uuid $$;")
  await sql.exec(await readFile(new URL("../scripts/001_create_tables.sql", import.meta.url), "utf8"))
  await sql.exec(await readFile(new URL("../scripts/015_agent_connectors.sql", import.meta.url), "utf8"))
}, 30_000)

beforeEach(async () => {
  owner.id = userA
  await sql.exec("TRUNCATE public.agent_connectors, public.events")
})
afterAll(async () => { await sql.close() })

describe("connector keys and ownership", () => {
  it("stores only a hash and exposes the key once", async () => {
    const { token } = await connect()
    const [row] = await db.select().from(schema.agentConnectors)
    expect(row.tokenHash).toBe(hashConnectorKey(token))
    expect(row.tokenHash).not.toContain(token)
    const listed = await listConnections()
    expect(listed.headers.get("cache-control")).toBe("no-store")
    const text = await listed.text()
    expect(text).not.toContain(token)
    expect(text).not.toContain(row.tokenHash)
    owner.id = userB
    expect(await (await listConnections()).json()).toEqual({ connections: [] })
  })

  it("requires sign-in for management and rejects cross-origin writes", async () => {
    owner.id = null
    expect((await createConnection(jsonRequest("/api/connectors", { name: "Agent" }))).status).toBe(401)
    owner.id = userA
    const request = jsonRequest("/api/connectors", { name: "Agent" })
    request.headers.set("origin", "https://other.example")
    expect((await createConnection(request)).status).toBe(403)
  })

  it("rejects missing and invalid keys even with an authenticated owner", async () => {
    for (const key of [undefined, newConnectorKey().token, "wrong"]) {
      const response = await createEvent(jsonRequest("/api/connectors/calendar/events", eventInput(), key))
      expect(response.status).toBe(401)
      expect(response.headers.get("www-authenticate")).toContain("Bearer")
    }
  })

  it("keeps connections private and stops a key after revocation or expiration", async () => {
    const { token, connection } = await connect()
    owner.id = userB
    expect((await revokeConnection(jsonRequest("/api/connectors", { id: connection.id }, undefined, "DELETE"))).status).toBe(404)
    owner.id = userA
    expect((await revokeConnection(jsonRequest("/api/connectors", { id: connection.id }, undefined, "DELETE"))).status).toBe(200)
    expect((await createEvent(jsonRequest("/api/connectors/calendar/events", eventInput(), token))).status).toBe(401)
    const fresh = await connect()
    await db.update(schema.agentConnectors).set({ expiresAt: new Date(0) }).where(eq(schema.agentConnectors.id, fresh.connection.id))
    expect((await createEvent(jsonRequest("/api/connectors/calendar/events", eventInput(), fresh.token))).status).toBe(401)
  })
})

describe("calendar API", () => {
  it("creates one event under the key owner even during concurrent retries", async () => {
    const { token } = await connect()
    owner.id = userB // cookie identity is irrelevant to agent endpoints
    const input = eventInput()
    const responses = await Promise.all([1, 2, 3].map(() => createEvent(jsonRequest("/api/connectors/calendar/events", input, token))))
    expect(responses.map(r => r.status).sort()).toEqual([200, 200, 201])
    const rows = await db.select().from(schema.events)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ id: input.requestId, userId: userA, date: input.date, startTime: "09:00:00" })
    expect((await createEvent(jsonRequest("/api/connectors/calendar/events", { ...input, title: "Changed" }, token))).status).toBe(409)
  })

  it("cannot impersonate another user or reveal their event by retrying its id", async () => {
    const agentA = await connect()
    const input = eventInput()
    await createEvent(jsonRequest("/api/connectors/calendar/events", input, agentA.token))
    owner.id = userB
    const agentB = await connect(true)
    expect((await createEvent(jsonRequest("/api/connectors/calendar/events", input, agentB.token))).status).toBe(409)
    expect((await createEvent(jsonRequest("/api/connectors/calendar/events", { ...eventInput(), userId: userA }, agentB.token))).status).toBe(400)
    const response = await listEvents(new Request(`${base}/api/connectors/calendar/events?start=2028-02-01&end=2028-02-29`, { headers: { Authorization: `Bearer ${agentB.token}` } }))
    expect(await response.json()).toEqual({ events: [], truncated: false })
    expect((await deleteEvent(jsonRequest("/api/calendar/events", { id: input.requestId }, undefined, "DELETE"))).status).toBe(404)
    owner.id = userA
    expect((await deleteEvent(jsonRequest("/api/calendar/events", { id: input.requestId }, undefined, "DELETE"))).status).toBe(200)
  })

  it("requires explicit read permission and validates bounded date ranges", async () => {
    const writeOnly = await connect()
    const read = (token: string, query = "start=2028-02-01&end=2028-02-29") => listEvents(new Request(`${base}/api/connectors/calendar/events?${query}`, { headers: { Authorization: `Bearer ${token}` } }))
    expect((await read(writeOnly.token)).status).toBe(403)
    const allowed = await connect(true)
    await createEvent(jsonRequest("/api/connectors/calendar/events", eventInput(), allowed.token))
    expect((await (await read(allowed.token)).json()).events).toHaveLength(1)
    expect((await read(allowed.token, "start=2028-01-01&end=2028-03-01")).status).toBe(400)
    expect((await read(allowed.token, "start=2028-02-30&end=2028-02-30")).status).toBe(400)
  })

  it("rejects malformed, oversized, and invalid event bodies", async () => {
    const { token } = await connect()
    const malformed = jsonRequest("/api/connectors/calendar/events", null, token)
    const response = await createEvent(new Request(malformed.url, { method: "POST", headers: malformed.headers, body: "{" }))
    expect(response.status).toBe(400)
    expect((await createEvent(jsonRequest("/api/connectors/calendar/events", { ...eventInput(), description: "x".repeat(32768) }, token))).status).toBe(413)
    for (const input of [
      { ...eventInput(), date: "2027-02-29" }, { ...eventInput(), date: "2028-99-99" },
      { ...eventInput(), endTime: "08:00" }, { ...eventInput(), startTime: "24:00" },
      { ...eventInput(), allDay: true }, { title: "Missing UUID", date: "2028-01-01", allDay: true },
    ]) expect((await createEvent(jsonRequest("/api/connectors/calendar/events", input, token))).status).toBe(400)
    expect(createEventSchema.safeParse({ requestId: randomUUID(), title: "Holiday", date: "2028-02-29", allDay: true }).success).toBe(true)
  })
})

describe("stateless MCP transport", () => {
  async function rpc(token: string, method: string, params: unknown, id = 1) {
    const request = jsonRequest("/api/connectors/mcp", { jsonrpc: "2.0", id, method, params }, token)
    request.headers.set("accept", "application/json, text/event-stream")
    request.headers.set("mcp-protocol-version", "2025-03-26")
    return mcp(request)
  }

  it("initializes, discovers only granted tools, and creates through JSON transport", async () => {
    const { token, connection } = await connect()
    const init = await rpc(token, "initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "test", version: "1.0.0" } })
    expect(init.status).toBe(200)
    expect((await init.json()).result.serverInfo.name).toBe("dont-forget-calendar")
    const tools = await (await rpc(token, "tools/list", {})).json()
    expect(tools.result.tools.map((t: { name: string }) => t.name)).toEqual(["add_calendar_event"])
    const result = await (await rpc(token, "tools/call", { name: "add_calendar_event", arguments: eventInput() })).json()
    expect(result.result.isError).not.toBe(true)
    expect(JSON.parse(result.result.content[0].text).event.title).toBe("Dentist")
    // Revocation applies on the very next message, even after initialization.
    await revokeConnection(jsonRequest("/api/connectors", { id: connection.id }, undefined, "DELETE"))
    expect((await rpc(token, "tools/list", {})).status).toBe(401)
    const reader = await connect(true)
    const allowed = await (await rpc(reader.token, "tools/list", {})).json()
    expect(allowed.result.tools.map((t: { name: string }) => t.name)).toContain("list_calendar_events")
  })
})
