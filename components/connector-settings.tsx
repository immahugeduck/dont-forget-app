"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { Copy, Loader2, Plug, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"

interface Connection {
  id: string; name: string; tokenPrefix: string; canRead: boolean; expiresAt: string
}

async function responseData(response: Response) {
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || "Could not save your connection. Try again.")
  return data
}

export function ConnectorSettings({ open, onOpenChange, signedIn }: {
  open: boolean; onOpenChange: (open: boolean) => void; signedIn: boolean
}) {
  const [connections, setConnections] = useState<Connection[]>([])
  const [name, setName] = useState("")
  const [canRead, setCanRead] = useState(false)
  const [token, setToken] = useState<string | null>(null)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(false)
  const [copied, setCopied] = useState("")
  const [origin, setOrigin] = useState("")

  useEffect(() => {
    setOrigin(window.location.origin)
    if (!open || !signedIn) {
      setToken(null)
      setConnections([])
      setError("")
      setCopied("")
      return
    }
    let cancelled = false
    setLoading(true)
    fetch("/api/connectors", { cache: "no-store" }).then(responseData).then(data => {
      if (!cancelled) setConnections(data.connections)
    }).catch(err => { if (!cancelled) setError(err.message) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [open, signedIn])

  async function create(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError("")
    setCopied("")
    try {
      const data = await responseData(await fetch("/api/connectors", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, canRead }),
      }))
      setToken(data.token)
      setConnections(current => [data.connection, ...current])
      setName("")
    } catch (err) { setError(err instanceof Error ? err.message : "Could not create connection") }
    finally { setBusy(false) }
  }

  async function revoke(connection: Connection) {
    if (!confirm(`Disconnect ${connection.name}? Its key will stop working immediately.`)) return
    setBusy(true)
    setError("")
    try {
      await responseData(await fetch("/api/connectors", {
        method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: connection.id }),
      }))
      setConnections(current => current.filter(item => item.id !== connection.id))
      if (token?.startsWith(connection.tokenPrefix)) setToken(null)
    } catch (err) { setError(err instanceof Error ? err.message : "Could not disconnect agent") }
    finally { setBusy(false) }
  }

  async function copy(value: string, label: string) {
    try { await navigator.clipboard.writeText(value); setCopied(label) }
    catch { setError("Clipboard unavailable. Select and copy the text instead.") }
  }

  return <Dialog open={open} onOpenChange={value => { if (!busy) onOpenChange(value) }}>
    <DialogContent className="max-h-[85dvh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2"><Plug className="size-5 text-primary" />Connect agents</DialogTitle>
        <DialogDescription>Let your agents add events to your Don&apos;t Forget calendar.</DialogDescription>
      </DialogHeader>
      {!signedIn ? <div className="space-y-3 text-sm">
        <p>Sign in to create a connection and sync events across your devices.</p>
        <Button asChild><Link href="/auth/login">Sign in</Link></Button>
      </div> : <div className="space-y-5 min-w-0">
        <p className="text-xs text-muted-foreground">Each agent gets its own key, valid for 90 days. You can disconnect it at any time. Events appear in every category. Google, Apple, and Outlook sync are not included.</p>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <form onSubmit={create} className="space-y-3">
          <label htmlFor="agent-name" className="text-sm font-medium">Agent name</label>
          <Input id="agent-name" value={name} onChange={event => setName(event.target.value)} placeholder="e.g. My planning agent" maxLength={80} required disabled={busy || !!token} />
          <label className="flex gap-2 items-start text-sm">
            <input type="checkbox" checked={canRead} onChange={event => setCanRead(event.target.checked)} disabled={busy || !!token} className="mt-1" />
            <span>Also allow reading calendar events<span className="block text-xs text-muted-foreground">Optional. Notes and tasks stay private.</span></span>
          </label>
          <Button type="submit" disabled={busy || !name.trim() || !!token}>{busy && <Loader2 className="size-4 animate-spin" />}Create connection</Button>
        </form>

        {token && <div className="rounded-xl border border-primary/40 p-3 space-y-2">
          <p className="font-medium text-sm">Save this key now</p>
          <p className="text-xs text-muted-foreground">Shown only once. Paste it into your agent&apos;s authentication settings. Anyone with this key has the permissions you selected.</p>
          <code className="block break-all rounded bg-secondary p-2 text-xs select-all">{token}</code>
          <div className="flex gap-2 flex-wrap">
            <Button size="sm" variant="secondary" onClick={() => void copy(token, "Key")}><Copy className="size-4" />Copy key</Button>
            <Button size="sm" variant="outline" onClick={() => setToken(null)}>I saved my key</Button>
          </div>
        </div>}

        <div className="space-y-3 text-sm">
          <h3 className="font-medium">Choose how to connect</h3>
          <div className="rounded-xl border p-3 space-y-2">
            <p className="font-medium">MCP agents</p>
            <p className="text-xs text-muted-foreground">Add a remote MCP server using Streamable HTTP and a custom Authorization header:</p>
            <code className="block break-all text-xs select-all">{origin}/api/connectors/mcp</code>
            <code className="block break-all text-xs">Authorization: Bearer YOUR_CONNECTION_KEY</code>
            <Button size="sm" variant="outline" onClick={() => void copy(`${origin}/api/connectors/mcp`, "MCP URL")}><Copy className="size-4" />Copy MCP URL</Button>
            <p className="text-xs text-muted-foreground">Requires a client that supports bearer keys. OAuth-only clients need an adapter.</p>
          </div>
          <div className="rounded-xl border p-3 space-y-2">
            <p className="font-medium">Custom GPT or API agent</p>
            <p className="text-xs text-muted-foreground">Import this schema as a GPT Action, then select API key authentication with Bearer. For your own agent, use the calendar API described in the schema.</p>
            <a href="/api/connectors/openapi" target="_blank" rel="noreferrer" className="block break-all text-xs text-primary underline">{origin}/api/connectors/openapi</a>
            <Button size="sm" variant="outline" onClick={() => void copy(`${origin}/api/connectors/openapi`, "Schema URL")}><Copy className="size-4" />Copy schema URL</Button>
          </div>
          {copied && <p role="status" className="text-xs text-muted-foreground">{copied} copied.</p>}
          <p className="text-xs text-muted-foreground">Use an explicit date and local time, or an all-day event. Event notifications and recurring or overnight events are not supported yet. Reopen the planner to see new events.</p>
        </div>

        <div className="space-y-2">
          <h3 className="text-sm font-medium">Active connections</h3>
          {loading ? <p role="status" className="text-sm text-muted-foreground">Loading connections…</p> : !connections.length && <p className="text-sm text-muted-foreground">No active agents connected.</p>}
          {connections.map(connection => <div key={connection.id} className="flex items-center gap-3 rounded-lg border p-3">
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium break-words">{connection.name}</p>
              <p className="text-xs text-muted-foreground">{connection.canRead ? "Add & read events" : "Add events only"} · Expires {new Date(connection.expiresAt).toLocaleDateString()}</p>
              <code className="text-xs text-muted-foreground">{connection.tokenPrefix}…</code>
            </div>
            <Button variant="ghost" size="icon" disabled={busy} onClick={() => void revoke(connection)} aria-label={`Disconnect ${connection.name}`}><Trash2 className="size-4" /></Button>
          </div>)}
        </div>
      </div>}
    </DialogContent>
  </Dialog>
}
