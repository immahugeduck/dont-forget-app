"use client"

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react"
import { Bell, BellRing } from "lucide-react"
import { reminderLines, type NoteLineReminder } from "@/lib/note-reminders"
import { parseTaskTime, hasReminderTrigger } from "@/lib/task-time-shortcut"

interface NoteEditorProps {
  value: string
  savedContent: string
  onChange: (value: string) => void
  onSave: (value: string) => void
  reminders?: NoteLineReminder[]
  legacyAt?: string | null
  placeholder: string
  label: string
  minRows?: number
  signedIn: boolean
  notificationsEnabled: boolean
  autoFocus?: boolean
}

export function NoteEditor({ value, savedContent, onChange, onSave, reminders = [], legacyAt, placeholder, label, minRows = 3, signedIn, notificationsEnabled, autoFocus }: NoteEditorProps) {
  const input = useRef<HTMLTextAreaElement>(null)
  const lastSubmitted = useRef(savedContent)
  const latest = useRef({ value, onSave })
  latest.current = { value, onSave }
  const [focused, setFocused] = useState(false)
  const hintId = useId()
  const save = () => {
    const current = latest.current
    if (current.value !== lastSubmitted.current) {
      lastSubmitted.current = current.value
      current.onSave(current.value)
    }
  }
  useEffect(() => { if (value === savedContent) lastSubmitted.current = savedContent }, [savedContent, value])
  useEffect(() => {
    const timer = setTimeout(save, 800)
    return () => clearTimeout(timer)
  }, [value])
  useLayoutEffect(() => {
    const element = input.current
    if (!element) return
    const resize = () => {
      element.style.height = "auto"
      element.style.height = Math.max(element.scrollHeight, minRows * 26) + "px"
    }
    resize()
    let width = element.clientWidth
    const observer = new ResizeObserver(() => {
      if (element.clientWidth !== width) { width = element.clientWidth; resize() }
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [value, minRows])

  const lines = reminderLines(value)
  const typed = value.split(/\r?\n/).some(line => hasReminderTrigger(line) || /(?:^|\s)@\d/.test(line))
  const invalid = value.split(/\r?\n/).some(line => /(?:^|\s)@\d/.test(line) && !parseTaskTime(line))
  const hint = invalid ? "Use @3pm or @15:30 for a reminder."
    : !signedIn && typed ? "Sign in to schedule reminders."
    : typed && !notificationsEnabled ? "Enable notifications in the toolbar to receive alerts."
    : typed && lines.length ? "Reminders save automatically. Remove @time to cancel."
    : hasReminderTrigger(value) ? "Keep typing a time, like @3pm." : ""

  return <div>
    <div className="relative">
      <textarea
        ref={input} value={value} rows={minRows} autoFocus={autoFocus}
        aria-label={label} aria-describedby={hint ? hintId : undefined}
        className="block w-full bg-transparent border-none resize-none focus:outline-none focus:ring-0 text-foreground text-base leading-relaxed placeholder:text-muted-foreground/50 pr-6"
        placeholder={placeholder} spellCheck={false}
        onChange={event => onChange(event.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => { save(); setFocused(false) }}
      />
      <div className="pointer-events-none absolute inset-x-0 top-0 pr-6 text-base leading-relaxed">
        {value.split("\n").map((text, index) => {
          const line = lines.find(item => item.line === index)
          const scheduled = line && reminders.find(item => item.key === line.key)
          const legacy = index === 0 && !lines.length && legacyAt
          const title = legacy ? "Journal reminder: " + new Date(legacy).toLocaleString()
            : !line ? "" : scheduled
              ? (scheduled.sent ? "Reminder delivered: " : "Reminder scheduled: ") + new Date(scheduled.at).toLocaleString()
              : signedIn ? "Reminder not scheduled yet. Check the time and save status." : "Sign in to schedule this reminder"
          return <div key={index} className="relative min-h-[1.625em] whitespace-pre-wrap [overflow-wrap:anywhere]">
            <span aria-hidden="true" className="invisible">{text || "\u200b"}</span>
            {(line || legacy) && <span role="img" aria-label={title} title={title} className={`pointer-events-auto absolute -right-5 top-[7px] ${scheduled || legacy ? "text-primary" : "text-muted-foreground"}`}>
              {scheduled && !scheduled.sent || legacy ? <BellRing className="size-3" aria-hidden="true" /> : <Bell className="size-3" aria-hidden="true" />}
            </span>}
          </div>
        })}
      </div>
    </div>
    {focused && hint && <p id={hintId} role="status" className="mt-1 mb-2 text-xs text-muted-foreground">{hint}</p>}
  </div>
}
