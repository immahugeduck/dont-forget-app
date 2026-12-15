import { and, eq } from "drizzle-orm"
import { z } from "zod"
import { getUserId } from "@/lib/auth-helpers"
import { db } from "@/lib/db"
import { events } from "@/lib/db/schema"
import { checkOrigin, ConnectorError, connectorError, connectorJson, readJson } from "@/lib/connectors/http"

// Owner-only removal from the planner. Agent keys have no delete permission.
export async function DELETE(request: Request) {
  try {
    checkOrigin(request)
    const userId = await getUserId()
    if (!userId) throw new ConnectorError(401, "Sign in to remove calendar events")
    const { id } = z.object({ id: z.string().uuid() }).strict().parse(await readJson(request))
    const [removed] = await db.delete(events).where(and(eq(events.id, id), eq(events.userId, userId))).returning({ id: events.id })
    if (!removed) throw new ConnectorError(404, "Event not found")
    return connectorJson({ success: true })
  } catch (error) { return connectorError(error) }
}
