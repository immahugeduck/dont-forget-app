"use client"

import { useState, useRef, useEffect } from "react"
import { Check, Trash2, Bell, BellRing, GripVertical } from "lucide-react"
import { cn } from "@/lib/utils"
import { DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core"
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import { type UserTag, extractTags } from "@/hooks/use-tags"
import { TagPill } from "./tag-search"
import { parseTaskTime, hasReminderTrigger } from "@/lib/task-time-shortcut"

export interface ChecklistItem {
  id: string
  text: string
  completed: boolean
  order: number
  due_time?: string | null
}
export interface TaskReminder {
  id: string
  checklist_id: string
  reminder_datetime: string
  sent: boolean
  source?: "due" | "manual"
}
interface DayChecklistProps {
  items: ChecklistItem[]
  onItemsChange: (items: ChecklistItem[]) => void
  isAdding: boolean
  onAddingChange: (adding: boolean) => void
  date?: Date
  reminders?: Record<string, TaskReminder>
  onReminderSet?: (id: string, datetime: string) => void
  onReminderRemove?: (id: string) => void
  notificationsEnabled?: boolean
  onDueTimeSet?: (id: string, time: string | null) => void
  checklistTags?: Record<string, UserTag[]>
  onTagsExtracted?: (id: string, names: string[]) => void
}
function formatTime(time: string) {
  const [h, m] = time.split(":").map(Number)
  const date = new Date()
  date.setHours(h, m, 0, 0)
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
}
function futureTime(time: string, day?: Date) {
  const date = new Date(day ?? new Date())
  const [h, m] = time.split(":").map(Number)
  date.setHours(h, m, 0, 0)
  return date > new Date()
}
function invalidShortcut(text: string) {
  return (hasReminderTrigger(text) || /(?:^|\s)@\d/.test(text)) && !parseTaskTime(text)
}
function TaskRow({ item, reminder, date, tags, save, toggle, remove, removeReminder }: {
  item: ChecklistItem; reminder?: TaskReminder; date?: Date; tags: UserTag[]
  save: (item: ChecklistItem) => void; toggle: () => void; remove: () => void
  removeReminder?: (id: string) => void
}) {
  const sortable = useSortable({ id: item.id })
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(item.text)
  const [error, setError] = useState("")
  const input = useRef<HTMLTextAreaElement>(null)
  const original = useRef("")
  const skipBlur = useRef(false)
  const hasReminder = !!reminder && !reminder.sent
  const legacyTime = hasReminder && !item.due_time
    ? new Date(reminder.reminder_datetime).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }) : null

  function beginEditing() {
    skipBlur.current = false
    const time = item.due_time || legacyTime
    const value = item.text + (time ? " @" + time.slice(0, 5) : "")
    original.current = value
    setDraft(value)
    setError("")
    setEditing(true)
  }

  useEffect(() => {
    const element = input.current
    if (!element) return
    element.style.height = "auto"
    element.style.height = element.scrollHeight + "px"
  }, [draft, item.text, editing])
  function commit() {
    if (skipBlur.current) { skipBlur.current = false; return true }
    if (!editing) return true
    if (draft === original.current) { setEditing(false); return true }
    const parsed = parseTaskTime(draft)
    if (invalidShortcut(draft) || parsed && !parsed.text) { setError("Use a task name and a time like @3pm."); return false }
    const previousTime = item.due_time?.slice(0, 5) ?? legacyTime
    const changesTime = (parsed?.dueTime ?? null) !== previousTime
    if (parsed && changesTime && !futureTime(parsed.dueTime, date)) { setError("Choose a future time on this planner day."); return false }
    if (!draft.trim()) { setError("Enter a task name, or delete the task."); return false }
    if (!parsed && hasReminder) removeReminder?.(item.id)
    // A manual alert may be on another day. Its unchanged clock time is only
    // an editing hint; renaming the task must not turn it into a due-time alert.
    const keepManualDate = !item.due_time && legacyTime && parsed?.dueTime === legacyTime
    save({ ...item, text: parsed?.text ?? draft.trim(), due_time: keepManualDate ? null : parsed?.dueTime ?? null })
    setEditing(false)
    setError("")
    return true
  }
  const at = hasReminder ? new Date(reminder.reminder_datetime) : null
  const status = hasReminder ? "Reminder scheduled: " + at!.toLocaleString()
    : item.due_time ? "Due at " + formatTime(item.due_time) + (reminder?.sent ? " · Reminder delivered" : " · Check reminder save status") : ""

  return <div ref={sortable.setNodeRef} style={{ transform: CSS.Transform.toString(sortable.transform), transition: sortable.transition }}
    className={cn("group flex items-start gap-2 py-2 rounded-md hover:bg-muted/30", sortable.isDragging && "opacity-50 bg-muted")}>
    <button {...sortable.attributes} {...sortable.listeners} aria-label={`Reorder ${item.text}`} className="mt-1 shrink-0 w-3 cursor-grab touch-none text-muted-foreground/40"><GripVertical className="size-3" /></button>
    <button onClick={toggle} aria-label={`${item.completed ? "Mark incomplete" : "Complete"}: ${item.text}`} className={cn("mt-1 shrink-0 size-4 rounded border-2 flex items-center justify-center", item.completed ? "bg-primary border-primary" : "border-muted-foreground/40")}>
      {item.completed && <Check className="size-3 text-primary-foreground" />}
    </button>
    <div className="flex-1 min-w-0">
      {editing ? <textarea ref={input} aria-label={`Edit task: ${item.text}`} rows={1} value={draft} autoFocus
        className={cn("block w-full resize-none overflow-hidden bg-transparent text-base leading-relaxed outline-none", item.completed && "line-through text-muted-foreground")}
        onChange={event => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return
          if (event.key === "Enter") { event.preventDefault(); if (commit()) { skipBlur.current = true; input.current?.blur() } }
          if (event.key === "Escape") { event.preventDefault(); skipBlur.current = true; setEditing(false); setError(""); input.current?.blur() }
        }}
      /> : <button type="button" aria-label={`Edit task: ${item.text}`} onClick={beginEditing}
        className={cn("block w-full text-left break-words text-base leading-relaxed focus-visible:outline-primary", item.completed && "line-through text-muted-foreground")}>
        {item.text}
      </button>}
      {!editing && status && <span role="img" aria-label={status} title={status} className="flex items-center gap-1 text-xs text-muted-foreground">
        {hasReminder ? <BellRing className="size-3 text-primary" aria-hidden="true" /> : <Bell className="size-3" aria-hidden="true" />}
        {item.due_time ? formatTime(item.due_time) : at?.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
      </span>}
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      {tags.length > 0 && <div className="flex flex-wrap gap-1 mt-1">{tags.map(tag => <TagPill key={tag.id} tag={tag} size="xs" />)}</div>}
    </div>
    <button onClick={remove} aria-label={`Delete task: ${item.text}`} className="shrink-0 size-8 flex items-center justify-center text-muted-foreground/50 hover:text-destructive"><Trash2 className="size-3" /></button>
  </div>
}

export function DayChecklist({ items, onItemsChange, isAdding, onAddingChange, date, reminders = {}, onReminderSet, onReminderRemove, notificationsEnabled = false, checklistTags = {}, onTagsExtracted }: DayChecklistProps) {
  const [text, setText] = useState("")
  const [error, setError] = useState("")
  const input = useRef<HTMLInputElement>(null)
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 8 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }))
  useEffect(() => { if (isAdding) input.current?.focus() }, [isAdding])
  function moved(event: DragEndEvent) {
    if (!event.over || event.active.id === event.over.id) return
    onItemsChange(arrayMove(items, items.findIndex(item => item.id === event.active.id), items.findIndex(item => item.id === event.over!.id)).map((item, order) => ({ ...item, order })))
  }
  function add() {
    if (!text.trim()) return true
    const parsed = parseTaskTime(text)
    if (invalidShortcut(text) || parsed && !parsed.text) { setError("Use a task name and a time like @3pm."); return false }
    if (parsed && !futureTime(parsed.dueTime, date)) { setError("Choose a future time on this planner day."); return false }
    const item = { id: crypto.randomUUID(), text: parsed?.text ?? text.trim(), completed: false, order: items.length, due_time: parsed?.dueTime ?? null }
    onItemsChange([...items, item])
    const tags = extractTags(item.text)
    if (tags.length && onTagsExtracted) setTimeout(() => onTagsExtracted(item.id, tags), 100)
    setText(""); setError("")
    return true
  }
  const parsed = parseTaskTime(text)
  const hint = error || (parsed ? `Reminder at ${formatTime(parsed.dueTime)}${!onReminderSet ? " · Sign in to schedule" : !notificationsEnabled ? " · Enable notifications for alerts" : ""}`
    : hasReminderTrigger(text) ? "Keep typing a time, like @3pm." : "")
  const sorted = [...items].sort((a, b) => Number(a.completed) - Number(b.completed) || a.order - b.order)
  if (!items.length && !isAdding) return null
  return <div className="mt-2 space-y-1">
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={moved}>
      <SortableContext items={sorted.map(item => item.id)} strategy={verticalListSortingStrategy}>
        {sorted.map(item => <TaskRow key={item.id} item={item} reminder={reminders[item.id]} date={date} tags={checklistTags[item.id] ?? []}
          save={updated => onItemsChange(items.map(current => current.id === updated.id ? updated : current))}
          toggle={() => onItemsChange(items.map(current => current.id === item.id ? { ...current, completed: !current.completed } : current))}
          remove={() => onItemsChange(items.filter(current => current.id !== item.id))}
          removeReminder={onReminderRemove}
        />)}
      </SortableContext>
    </DndContext>
    {isAdding && <div className="rounded-md border border-input p-2" onBlur={event => {
      if (event.currentTarget.contains(event.relatedTarget)) return
      if (add()) onAddingChange(false)
    }}>
      <input ref={input} type="text" value={text} aria-label="New task" placeholder="Call Maya @3pm"
        className="w-full min-w-0 bg-transparent text-base outline-none"
        onChange={event => { setText(event.target.value); setError("") }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return
          if (event.key === "Enter") { event.preventDefault(); if (text.trim()) add(); else onAddingChange(false) }
          if (event.key === "Escape") { event.preventDefault(); setText(""); setError(""); onAddingChange(false) }
        }}
      />
      {hint && <p role="status" className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>}
  </div>
}
