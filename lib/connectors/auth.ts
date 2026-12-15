import "server-only"
import { and, eq, gt, isNull } from "drizzle-orm"
import { db } from "@/lib/db"
import { agentConnectors } from "@/lib/db/schema"
import { createRateLimiter } from "@/lib/rate-limit"
import { bearerKey, hashConnectorKey } from "./keys"
import { ConnectorError } from "./http"

const limiter = createRateLimiter({ limit: 60, windowMs: 60_000 })
export interface AgentConnection { id: string; userId: string; canRead: boolean }

export async function authenticateConnector(request: Request): Promise<AgentConnection> {
  // This endpoint NEVER falls back to cookies or a caller-supplied user id.
  const key = bearerKey(request)
  if (!key) throw new ConnectorError(401, "A valid connector bearer key is required")
  const [connection] = await db.select({ id: agentConnectors.id, userId: agentConnectors.userId, canRead: agentConnectors.canRead })
    .from(agentConnectors).where(and(
      eq(agentConnectors.tokenHash, hashConnectorKey(key)),
      isNull(agentConnectors.revokedAt),
      gt(agentConnectors.expiresAt, new Date()),
    ))
  if (!connection) throw new ConnectorError(401, "Connector key is invalid, revoked, or expired")
  if (!limiter.take(connection.id)) throw new ConnectorError(429, "Too many connector requests. Try again in a minute.")
  return connection
}
