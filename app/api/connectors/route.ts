import { and, desc, eq, gt, isNull } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/lib/db"
import { agentConnectors } from "@/lib/db/schema"
import { getUserId } from "@/lib/auth-helpers"
import { newConnectorKey } from "@/lib/connectors/keys"
import { connectorSchema } from "@/lib/connectors/validation"
import { checkOrigin, ConnectorError, connectorError, connectorJson, readJson } from "@/lib/connectors/http"

export const runtime = "nodejs"
const publicFields = { id: agentConnectors.id, name: agentConnectors.name, tokenPrefix: agentConnectors.tokenPrefix,
  canRead: agentConnectors.canRead, expiresAt: agentConnectors.expiresAt, createdAt: agentConnectors.createdAt }

async function owner() {
  const id = await getUserId()
  if (!id) throw new ConnectorError(401, "Sign in to manage agent connections")
  return id
}

export async function GET() {
  try {
    const userId = await owner()
    const connections = await db.select(publicFields).from(agentConnectors).where(and(
      eq(agentConnectors.userId, userId), isNull(agentConnectors.revokedAt), gt(agentConnectors.expiresAt, new Date()),
    )).orderBy(desc(agentConnectors.createdAt))
    return connectorJson({ connections })
  } catch (error) { return connectorError(error) }
}

export async function POST(request: Request) {
  try {
    checkOrigin(request)
    const userId = await owner()
    const { name, canRead } = connectorSchema.parse(await readJson(request))
    const { token, tokenHash, tokenPrefix } = newConnectorKey()
    const expiresAt = new Date(Date.now() + 90 * 86400000)
    const [connection] = await db.insert(agentConnectors).values({ userId, name, canRead, tokenHash, tokenPrefix, expiresAt }).returning(publicFields)
    return connectorJson({ connection, token }, 201)
  } catch (error) { return connectorError(error) }
}

export async function DELETE(request: Request) {
  try {
    checkOrigin(request)
    const userId = await owner()
    const { id } = z.object({ id: z.string().uuid() }).strict().parse(await readJson(request))
    const [row] = await db.update(agentConnectors).set({ revokedAt: new Date() })
      .where(and(eq(agentConnectors.userId, userId), eq(agentConnectors.id, id))).returning({ id: agentConnectors.id })
    if (!row) throw new ConnectorError(404, "Connection not found")
    return connectorJson({ success: true })
  } catch (error) { return connectorError(error) }
}
