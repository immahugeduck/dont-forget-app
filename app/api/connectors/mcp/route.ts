import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js"
import { authenticateConnector } from "@/lib/connectors/auth"
import { calendarMcpServer } from "@/lib/connectors/mcp"
import { checkOrigin, connectorError } from "@/lib/connectors/http"

export const runtime = "nodejs"

export async function POST(request: Request) {
  try {
    checkOrigin(request)
    // Authorize every request afresh so revocation also affects existing clients.
    const connection = await authenticateConnector(request)
    const server = calendarMcpServer(connection)
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined, enableJsonResponse: true, maxRequestBodySize: 32768,
    })
    try {
      await server.connect(transport)
      const response = await transport.handleRequest(request)
      response.headers.set("Cache-Control", "no-store")
      return response
    } finally { await server.close() }
  } catch (error) { return connectorError(error) }
}

// Stateless JSON transport: there is no persistent SSE stream or session.
export async function GET() {
  return new Response(null, { status: 405, headers: { Allow: "POST", "Cache-Control": "no-store" } })
}
export const DELETE = GET
