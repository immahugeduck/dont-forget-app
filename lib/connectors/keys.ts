import "server-only"
import { createHash, randomBytes } from "node:crypto"

export function hashConnectorKey(key: string) {
  return createHash("sha256").update(key).digest("hex")
}

export function newConnectorKey() {
  const token = `df_agent_${randomBytes(32).toString("hex")}`
  return { token, tokenHash: hashConnectorKey(token), tokenPrefix: token.slice(0, 17) }
}

export function bearerKey(request: Request): string | null {
  const match = /^Bearer (df_agent_[a-f0-9]{64})$/i.exec(request.headers.get("authorization") ?? "")
  return match?.[1] ?? null
}
