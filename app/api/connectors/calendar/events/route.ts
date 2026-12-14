import { authenticateConnector } from "@/lib/connectors/auth"
import { addCalendarEvent, listCalendarEvents } from "@/lib/connectors/calendar"
import { connectorError, connectorJson, readJson } from "@/lib/connectors/http"

export const runtime = "nodejs"

export async function POST(request: Request) {
  try {
    const connection = await authenticateConnector(request)
    const result = await addCalendarEvent(connection, await readJson(request))
    return connectorJson(result, result.created ? 201 : 200)
  } catch (error) { return connectorError(error) }
}

export async function GET(request: Request) {
  try {
    const connection = await authenticateConnector(request)
    const query = new URL(request.url).searchParams
    return connectorJson(await listCalendarEvents(connection, { start: query.get("start"), end: query.get("end") }))
  } catch (error) { return connectorError(error) }
}
