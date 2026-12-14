import { ZodError } from "zod"

export class ConnectorError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

export function connectorJson(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } })
}

export function connectorError(error: unknown) {
  if (error instanceof ZodError) return connectorJson({ error: error.issues.map(i => i.message).join("; ") }, 400)
  if (error instanceof ConnectorError) {
    const response = connectorJson({ error: error.message }, error.status)
    if (error.status === 401) response.headers.set("WWW-Authenticate", 'Bearer realm="dont-forget"')
    if (error.status === 429) response.headers.set("Retry-After", "60")
    return response
  }
  // Never include SQL, credentials, or request bodies in an error response/log.
  return connectorJson({ error: "Connectors are unavailable. Check the database migration and try again." }, 503)
}

export function checkOrigin(request: Request) {
  const origin = request.headers.get("origin")
  if (origin && origin !== new URL(request.url).origin) throw new ConnectorError(403, "Origin not allowed")
}

export async function readJson(request: Request) {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    throw new ConnectorError(415, "Use application/json")
  }
  // Bound actual streamed bytes, including requests without Content-Length.
  const reader = request.body?.getReader()
  if (!reader) throw new ConnectorError(400, "Missing JSON body")
  const decoder = new TextDecoder()
  let text = ""
  let size = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > 32768) {
        await reader.cancel()
        throw new ConnectorError(413, "Request too large")
      }
      text += decoder.decode(value, { stream: true })
    }
    text += decoder.decode()
    try { return JSON.parse(text) as unknown }
    catch { throw new ConnectorError(400, "Invalid JSON") }
  } finally { reader.releaseLock() }
}
