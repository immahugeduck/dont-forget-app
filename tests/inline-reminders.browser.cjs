const { chromium } = require("playwright")
const http = require("node:http")
const { spawn } = require("node:child_process")
const { randomUUID } = require("node:crypto")
const assert = require("node:assert/strict")
const user = { id: randomUUID(), email: "demo@example.test", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() }
const jwt = ["eyJhbGciOiJIUzI1NiJ9", Buffer.from(JSON.stringify({ sub: user.id, exp: 4102444800, iat: 1700000000, role: "authenticated" })).toString("base64url"), "test"].join(".")
const session = { access_token: jwt, refresh_token: "demo-refresh", expires_at: 4102444800, expires_in: 3600, token_type: "bearer", user }
const auth = http.createServer((req, res) => { res.writeHead(200, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" }); res.end(JSON.stringify(user)) })
let app, browser
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
async function main() {
  await new Promise(resolve => auth.listen(3001, "0.0.0.0", resolve))
  app = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "--hostname", "0.0.0.0", "--port", "3000"], {
    env: { ...process.env, NEXT_PUBLIC_SUPABASE_URL: "http://localhost:3001", NEXT_PUBLIC_SUPABASE_ANON_KEY: "local-test-key", NEXT_TELEMETRY_DISABLED: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  })
  let serverLog = ""
  app.stdout.on("data", chunk => { serverLog += chunk })
  app.stderr.on("data", chunk => { serverLog += chunk })
  let ready = false
  for (let n = 0; n < 90; n++) {
    try { if ((await fetch("http://localhost:3000")).ok) { ready = true; break } } catch {}
    await sleep(1000)
  }
  assert.ok(ready, serverLog)
  browser = await chromium.launch({ headless: true })
  for (const width of [360, 1280]) {
    const context = await browser.newContext({ viewport: { width, height: 950 }, timezoneId: "UTC" })
    await context.addCookies([{ name: "sb-localhost-auth-token", value: "base64-" + Buffer.from(JSON.stringify(session)).toString("base64url"), url: "http://localhost:3000" }])
    const page = await context.newPage()
    const crashes = []
    page.on("pageerror", error => crashes.push(error.message))
    let noteBody, checklistBody
    let withLegacyTask = false
    const legacyReminder = { id: "manual-reminder", checklist_id: "legacy-task", reminder_datetime: "2030-01-09T17:00:00.000Z", source: "manual", sent: false }
    await page.route("**/api/**", async route => {
      const url = new URL(route.request().url()), method = route.request().method()
      let body = {}
      if (url.pathname === "/api/planner") body = { notes: [],
        reminders: withLegacyTask ? [legacyReminder] : [],
        checklists: withLegacyTask ? [{ id: "legacy-task", date: "2030-01-08", text: "Legacy task", completed: false, position: 0, category: "personal", due_time: null }] : [], events: [{
        id: "calendar-event", title: "Agent calendar appointment", description: "Added through a connector",
        date: "2030-01-08", start_time: "09:00:00", end_time: "09:30:00", all_day: false,
      }] }
      else if (url.pathname === "/api/categories") body = { categories: [{ id: "personal", name: "Personal", color: "#8b5cf6", icon: "user", position: 0 }] }
      else if (url.pathname === "/api/tags") body = { tags: [] }
      else if (url.pathname === "/api/checklist-tags") body = { checklistTags: [] }
      else if (url.pathname === "/api/notifications/config") body = { configured: false }
      else if (url.pathname === "/api/notes" && method === "POST") {
        noteBody = route.request().postDataJSON()
        body = { success: true, reminderAt: null, lineReminders: noteBody.content.split("\n").flatMap((line, index) => {
          const match = /^(.*?) @(3pm|4pm)$/.exec(line)
          if (!match) return []
          const time = match[2] === "3pm" ? "15:00" : "16:00"
          return [{ key: JSON.stringify([match[1], time, 0]), line: index, text: match[1], dueTime: time, at: "2030-01-08T" + time + ":00.000Z", sent: false }]
        }) }
      } else if (url.pathname === "/api/checklists" && method === "POST") {
        checklistBody = route.request().postDataJSON()
        body = { success: true, reminders: checklistBody.items.filter(item => item.due_time).map(item => ({ id: randomUUID(), checklist_id: item.id, reminder_datetime: "2030-01-08T" + item.due_time + ":00.000Z", source: "due", sent: false })) }
        if (withLegacyTask && checklistBody.items.some(item => item.id === "legacy-task" && !item.due_time)) body.reminders.push(legacyReminder)
      } else if (url.pathname === "/api/reminders") body = { success: true }
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) })
    })
    await page.goto("http://localhost:3000/?date=2030-01-08", { waitUntil: "networkidle" })
    const day = page.getByRole("dialog", { name: "Focused day" })
    await day.getByText("Agent calendar appointment", { exact: true }).waitFor()
    assert.equal(await page.locator("#day-tuesday").getByText("Agent calendar appointment", { exact: true }).count(), 1)
    const notes = day.getByRole("textbox", { name: "Notes and plans", exact: true })
    await notes.fill("Call Maya @3pm\nPack the gym bag\nTake medicine @4pm")
    await notes.blur()
    await day.getByRole("img", { name: /Reminder scheduled:/ }).first().waitFor()
    assert.equal(await day.getByRole("img", { name: /Reminder scheduled:/ }).count(), 2)
    assert.equal(noteBody.tz, "UTC")
    const size = await day.getByRole("img", { name: /Reminder scheduled:/ }).first().locator("svg").boundingBox()
    assert.equal(size.width, 12)
    assert.equal(await day.getByRole("button", { name: /Remind me|Set reminder|Set due time/i }).count(), 0)
    await day.getByRole("button", { name: "Add Task", exact: true }).click()
    const task = day.getByRole("textbox", { name: "New task", exact: true })
    await task.fill("YMCA with Bree @3:18pm")
    await Promise.all([
      page.waitForResponse(response => response.url().includes("/api/checklists") && response.request().method() === "POST" && response.request().postDataJSON().items.some(item => item.due_time === "15:18")),
      task.press("Enter"),
    ])
    await day.getByRole("button", { name: "Edit task: YMCA with Bree", exact: true }).waitFor()
    await day.getByRole("img", { name: /Reminder scheduled:/ }).last().waitFor()
    assert.equal(checklistBody.items[0].due_time, "15:18")
    assert.equal(await day.getByRole("button", { name: /Remind me|Set reminder|Set due time/i }).count(), 0)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no horizontal overflow")
    await notes.focus()
    await notes.press("ArrowLeft")
    assert.equal(await day.count(), 1, "arrow keys edit notes without changing day")
    await notes.blur()
    const image = await page.screenshot({ fullPage: false })
    console.log("IMAGE_START_" + width + "\n" + image.toString("base64").match(/.{1,1000}/g).join("\n") + "\nIMAGE_END_" + width)
    const edit = day.getByRole("textbox", { name: "Edit task: YMCA with Bree", exact: true })
    await day.getByRole("button", { name: "Edit task: YMCA with Bree", exact: true }).click()
    await edit.fill("YMCA with Bree @17:00")
    await Promise.all([
      page.waitForResponse(response => response.url().includes("/api/checklists") && response.request().method() === "POST" && response.request().postDataJSON().items.some(item => item.due_time === "17:00")),
      edit.press("Enter"),
    ])
    await day.getByRole("button", { name: "Edit task: YMCA with Bree", exact: true }).waitFor()
    assert.equal(checklistBody.items[0].text, "YMCA with Bree")
    assert.equal(checklistBody.items[0].due_time, "17:00")
    await day.getByRole("button", { name: "Edit task: YMCA with Bree", exact: true }).click()
    await edit.fill("YMCA with Bree")
    await Promise.all([
      page.waitForResponse(response => response.url().includes("/api/checklists") && response.request().method() === "POST" && response.request().postDataJSON().items[0].due_time === null),
      edit.press("Enter"),
    ])
    assert.equal(checklistBody.items[0].due_time, null)
    await notes.fill("Call Maya\nPack the gym bag\nTake medicine @4pm")
    await notes.blur()
    await day.getByRole("img", { name: /Reminder scheduled:/ }).first().waitFor()
    await sleep(100)
    assert.equal(await day.getByRole("img", { name: /Reminder scheduled:/ }).count(), 1)

    // A title edit must preserve tomorrow's manual alert even when that clock
    // time has already passed on the task's planner day.
    withLegacyTask = true
    await page.clock.setFixedTime(new Date("2030-01-08T18:00:00Z"))
    await page.goto("http://localhost:3000/?date=2030-01-08", { waitUntil: "networkidle" })
    await day.getByRole("button", { name: "Edit task: Legacy task", exact: true }).click()
    const legacyEdit = day.getByRole("textbox", { name: "Edit task: Legacy task", exact: true })
    await legacyEdit.fill("Renamed legacy task @17:00")
    await Promise.all([
      page.waitForResponse(response => response.url().includes("/api/checklists") && response.request().method() === "POST" && response.request().postDataJSON().items.some(item => item.text === "Renamed legacy task")),
      legacyEdit.press("Enter"),
    ])
    assert.equal(checklistBody.items.find(item => item.id === "legacy-task").due_time, null)
    await day.getByRole("button", { name: "Edit task: Renamed legacy task", exact: true }).waitFor()
    assert.deepEqual(crashes, [])
    console.log(width + "px calendar/reminder integration, editing/cancellation, manual-date preservation, and layout checks passed")
    await context.close()
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 }).finally(async () => { if (browser) await browser.close(); if (app) app.kill(); auth.close() })
