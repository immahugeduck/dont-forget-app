"use client"

import { useState, useCallback, useMemo, useEffect } from "react"
import { OPEN_DATE_EVENT } from "@/lib/native-reminders"
import { WeekNavigator } from "@/components/week-navigator"
import { CategoryTabs } from "@/components/category-tabs"
import { DayCard } from "@/components/day-card"
import { TagFilter } from "@/components/tag-filter"
import { JumpToDateDialog } from "@/components/jump-to-date-dialog"
import { StatsPanel } from "@/components/stats-panel"
import { QuickActions } from "@/components/quick-actions"
import { StatusIndicator } from "@/components/status-indicator"
import { usePlannerData } from "@/hooks/use-planner-data"
import { useWeather } from "@/hooks/use-weather"
import { useNotifications } from "@/hooks/use-notifications"
import { useCategories } from "@/hooks/use-categories"
import { useTags } from "@/hooks/use-tags"
import { TagSearch } from "@/components/tag-search"
import { Calendar, BarChart3, Sparkles, LogIn, LogOut, User, CloudSun, CalendarDays, Bell, Plug } from "lucide-react"
import { Button } from "@/components/ui/button"
import { WeatherTab } from "@/components/weather-tab"
import { FocusedDayView } from "@/components/focused-day-view"
import { NotificationSettings } from "@/components/notification-settings"
import { ConnectorSettings } from "@/components/connector-settings"
import Link from "next/link"

// Default fallback category when user has none loaded yet
const FALLBACK_CATEGORY = { id: "personal", name: "Personal", color: "#8b5cf6", icon: "user" }

const DAYS_OF_WEEK = [
  { id: "monday", label: "Mon", fullLabel: "Monday" },
  { id: "tuesday", label: "Tue", fullLabel: "Tuesday" },
  { id: "wednesday", label: "Wed", fullLabel: "Wednesday" },
  { id: "thursday", label: "Thu", fullLabel: "Thursday" },
  { id: "friday", label: "Fri", fullLabel: "Friday" },
  { id: "saturday", label: "Sat", fullLabel: "Saturday" },
  { id: "sunday", label: "Sun", fullLabel: "Sunday" },
] as const

const GOAL_SLOT = { id: "goals", label: "Goals", fullLabel: "Weekly Goals" }
const ALL_SLOTS = [...DAYS_OF_WEEK, GOAL_SLOT]

// Calendar boundaries
const MIN_DATE = new Date(2020, 0, 1) // January 1, 2020
const MAX_DATE = new Date(2040, 11, 31) // December 31, 2040
// Kept narrower than the planner range: the weather hook builds an entry for every day in it.
const WEATHER_START_DATE = new Date(2020, 0, 1)
const WEATHER_END_DATE = new Date(2030, 11, 31)

function getWeekNumber(date: Date): number {
  const temp = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()))
  const dayNum = temp.getUTCDay() || 7
  temp.setUTCDate(temp.getUTCDate() + 4 - dayNum)
  const yearStart = new Date(Date.UTC(temp.getUTCFullYear(), 0, 1))
  return Math.ceil(((temp.getTime() - yearStart.getTime()) / 86400000 + 1) / 7)
}

function getWeekStartDate(date: Date): Date {
  const d = new Date(date)
  const day = d.getDay()
  const diff = d.getDate() - day + (day === 0 ? -6 : 1)
  d.setDate(diff)
  d.setHours(0, 0, 0, 0)
  return d
}

function getWeekEndDate(weekStart: Date): Date {
  const d = new Date(weekStart)
  d.setDate(d.getDate() + 6)
  return d
}

function getWeekDates(weekStart: Date): Date[] {
  const dates: Date[] = []
  for (let i = 0; i < 7; i++) {
    const d = new Date(weekStart)
    d.setDate(d.getDate() + i)
    dates.push(d)
  }
  return dates
}

function extractTags(text: string): string[] {
  if (!text) return []
  const matches = text.match(/#[a-zA-Z0-9_]+/g)
  return matches ?? []
}

function isSameDay(d1: Date, d2: Date): boolean {
  return (
    d1.getDate() === d2.getDate() &&
    d1.getMonth() === d2.getMonth() &&
    d1.getFullYear() === d2.getFullYear()
  )
}

export function PlannerPage() {
  const [currentWeekStart, setCurrentWeekStart] = useState(() => getWeekStartDate(new Date()))
  const [categoryId, setCategoryId] = useState<string | null>(null)
  const [activeTag, setActiveTag] = useState<string | null>(null)
  const [showJumpToDate, setShowJumpToDate] = useState(false)
  const [showStats, setShowStats] = useState(false)
  const [showWeather, setShowWeather] = useState(false)
  const [showNotifications, setShowNotifications] = useState(false)
  const [showConnectors, setShowConnectors] = useState(false)
  const [focusedDate, setFocusedDate] = useState<Date | null>(null)

  // "Today" must roll over at midnight, including when the app is resumed
  // from the background the next day.
  const [today, setToday] = useState(() => new Date())
  useEffect(() => {
    const refresh = () =>
      setToday((prev) => {
        const now = new Date()
        return isSameDay(prev, now) ? prev : now
      })
    const timer = setInterval(refresh, 60_000)
    document.addEventListener("visibilitychange", refresh)
    window.addEventListener("focus", refresh)
    return () => {
      clearInterval(timer)
      document.removeEventListener("visibilitychange", refresh)
      window.removeEventListener("focus", refresh)
    }
  }, [])

  // Open a specific day from a notification link (/?date=YYYY-MM-DD), either
  // on load or when a notification is tapped while the app is open.
  useEffect(() => {
    const openDate = (value: string | null) => {
      const m = value ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(value) : null
      if (!m) return
      const date = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
      if (isNaN(date.getTime()) || date < MIN_DATE || date > MAX_DATE) return
      setCurrentWeekStart(getWeekStartDate(date))
      setFocusedDate(date)
      setShowJumpToDate(false)
      setShowStats(false)
      setShowWeather(false)
      setShowNotifications(false)
    }
    openDate(new URLSearchParams(window.location.search).get("date"))
    const onOpen = (e: Event) => openDate((e as CustomEvent<{ date?: string }>).detail?.date ?? null)
    window.addEventListener(OPEN_DATE_EVENT, onOpen)
    return () => window.removeEventListener(OPEN_DATE_EVENT, onOpen)
  }, [])

  const {
    categories,
    isLoading: isCategoriesLoading,
    addCategory,
    updateCategory,
    deleteCategory,
  } = useCategories()

  useEffect(() => {
    const url = new URL(window.location.href)
    const name = url.searchParams.get('journalCategory')
    const category = name && categories.find(c => c.name.toLowerCase() === name)
    if (category) {
      setCategoryId(category.id)
      url.searchParams.delete('journalCategory')
      window.history.replaceState(window.history.state, '', url)
    }
    const onOpen = () => {
      const name = new URLSearchParams(window.location.search).get("journalCategory")
      const selected = categories.find(c => c.name.toLowerCase() === name)
      if (selected) setCategoryId(selected.id)
    }
    window.addEventListener(OPEN_DATE_EVENT, onOpen)
    return () => window.removeEventListener(OPEN_DATE_EVENT, onOpen)
  }, [categories])

  // Set default category when categories load
  const activeCategory = categoryId 
    ? categories.find(c => c.id === categoryId) || categories[0] || FALLBACK_CATEGORY
    : categories[0] || FALLBACK_CATEGORY

  const {
    user,
    isLoading,
    status,
    weekData,
    events,
    removeCalendarEvent,
    noteTimes,
    noteReminders,
    checklists,
    reminders,
    saveTask,
    saveGoals,
    saveChecklist,
    saveDueTime,
    saveReminder,
    removeReminder,
    clearWeek,
    signOut,
  } = usePlannerData(currentWeekStart, activeCategory.name.toLowerCase())

  const {
    weatherData,
    location: weatherLocation,
    isLoading: isWeatherLoading,
    error: weatherError,
    useRealWeather,
    requestLocation,
    clearLocation,
    refresh: refreshWeather,
  } = useWeather({
    startDate: WEATHER_START_DATE,
    endDate: WEATHER_END_DATE,
  })

  const { isSubscribed: notificationsEnabled } = useNotifications()

  const {
    tags,
    checklistTags,
    loadChecklistTags,
    assignTagsToChecklist,
  } = useTags()

  // Load tags for visible checklist items
  const allChecklistIds = useMemo(() => {
    return Object.values(checklists).flat().map((item) => item.id)
  }, [checklists])

  // Load checklist tags when checklist items change
  useEffect(() => {
    if (allChecklistIds.length > 0) {
      loadChecklistTags(allChecklistIds)
    }
  }, [allChecklistIds, loadChecklistTags])

  const [activeTagFilter, setActiveTagFilter] = useState<string | null>(null)

  const weekNumber = getWeekNumber(currentWeekStart)
  const weekEndDate = getWeekEndDate(currentWeekStart)
  const weekDates = getWeekDates(currentWeekStart)

  const handleUpdate = useCallback(
    (slotId: string, value: string, date?: Date) => {
      if (slotId === "goals") {
        saveGoals(value)
      } else if (date) {
        saveTask(slotId, value, date)
      }
    },
    [saveTask, saveGoals]
  )

  const handlePrevWeek = useCallback(() => {
    const newStart = new Date(currentWeekStart)
    newStart.setDate(newStart.getDate() - 7)
    if (newStart >= getWeekStartDate(MIN_DATE)) {
      setCurrentWeekStart(newStart)
    }
  }, [currentWeekStart])

  const handleNextWeek = useCallback(() => {
    const newStart = new Date(currentWeekStart)
    newStart.setDate(newStart.getDate() + 7)
    if (newStart <= getWeekStartDate(MAX_DATE)) {
      setCurrentWeekStart(newStart)
    }
  }, [currentWeekStart])

  const handleGoToToday = useCallback(() => {
    setCurrentWeekStart(getWeekStartDate(new Date()))
  }, [])

  const handleJumpToDate = useCallback((date: Date) => {
    setCurrentWeekStart(getWeekStartDate(date))
    setShowJumpToDate(false)
    // Wait for the dialog to close and the new week to render before scrolling.
    setTimeout(() => {
      const dayIndex = date.getDay()
      const dayId = DAYS_OF_WEEK[dayIndex === 0 ? 6 : dayIndex - 1].id
      document.getElementById(`day-${dayId}`)?.scrollIntoView({ behavior: "smooth", block: "center" })
    }, 250)
  }, [])

  const handleOpenJumpToDate = useCallback(() => {
    setShowJumpToDate(true)
    setShowStats(false)
    setShowWeather(false)
    setShowNotifications(false)
  }, [])

  const handleOpenFocusedDay = useCallback(() => {
    setFocusedDate(new Date())
    setShowJumpToDate(false)
    setShowStats(false)
    setShowWeather(false)
    setShowNotifications(false)
  }, [])

  const handleFocusedDayPrev = useCallback(() => {
    if (!focusedDate) return
    const prevDate = new Date(focusedDate)
    prevDate.setDate(prevDate.getDate() - 1)
    if (prevDate >= MIN_DATE) {
      setFocusedDate(prevDate)
      // Update week if needed
      const newWeekStart = getWeekStartDate(prevDate)
      if (newWeekStart.getTime() !== currentWeekStart.getTime()) {
        setCurrentWeekStart(newWeekStart)
      }
    }
  }, [focusedDate, currentWeekStart])

  const handleFocusedDayNext = useCallback(() => {
    if (!focusedDate) return
    const nextDate = new Date(focusedDate)
    nextDate.setDate(nextDate.getDate() + 1)
    if (nextDate <= MAX_DATE) {
      setFocusedDate(nextDate)
      // Update week if needed
      const newWeekStart = getWeekStartDate(nextDate)
      if (newWeekStart.getTime() !== currentWeekStart.getTime()) {
        setCurrentWeekStart(newWeekStart)
      }
    }
  }, [focusedDate, currentWeekStart])

  const canGoPrev = useMemo(() => {
    const prevWeekStart = new Date(currentWeekStart)
    prevWeekStart.setDate(prevWeekStart.getDate() - 7)
    return prevWeekStart >= getWeekStartDate(MIN_DATE)
  }, [currentWeekStart])

  const canGoNext = useMemo(() => {
    const nextWeekStart = new Date(currentWeekStart)
    nextWeekStart.setDate(nextWeekStart.getDate() + 7)
    return nextWeekStart <= getWeekStartDate(MAX_DATE)
  }, [currentWeekStart])

  // Extract all tags from current week data
  const allTags = useMemo(() => {
    const tags = new Set<string>()
    Object.values(weekData).forEach((text) => {
      extractTags(text).forEach((t) => tags.add(t))
    })
    return Array.from(tags)
  }, [weekData])

  // Calculate stats
  const stats = useMemo(() => {
    const filledDays = DAYS_OF_WEEK.filter((d) => weekData[d.id]?.trim()).length
    const totalTags = allTags.length
    const hasGoals = !!weekData.goals?.trim()
    const wordCount = Object.values(weekData).join(" ").split(/\s+/).filter(Boolean).length

    return { filledDays, totalTags, hasGoals, wordCount }
  }, [weekData, allTags])

  if (isLoading || isCategoriesLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <div className="relative">
            <div className="w-12 h-12 rounded-full border-2 border-primary/20 border-t-primary animate-spin" />
            <Sparkles className="w-5 h-5 text-primary absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2" />
          </div>
          <p className="text-muted-foreground text-sm font-medium tracking-wide">Loading your planner...</p>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-background pb-[calc(8rem+env(safe-area-inset-bottom))]">
      {/* Header */}
      <header className="sticky top-0 z-50 bg-background/80 backdrop-blur-xl border-b border-border">
        <div className="max-w-lg md:max-w-3xl lg:max-w-6xl mx-auto py-4 pt-[max(1rem,env(safe-area-inset-top))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))]">
          {/* Top Row */}
          <div className="flex flex-wrap items-center justify-between gap-y-2 mb-4">
            <div className="flex items-center gap-2 sm:gap-3 min-w-0">
              <img src="/icons/icon-192.png" alt="" width={44} height={44} className="w-10 h-10 sm:w-11 sm:h-11 shrink-0 rounded-xl" />
              <div>
                <h1 className="text-lg font-extrabold tracking-tight leading-tight">
                  <span className="text-[#A855F7]">Don&apos;t</span> <span className="text-[#FAFAFF]">Forget</span>
                </h1>
                <p className="text-xs text-muted-foreground">
                  Week {weekNumber} · {currentWeekStart.getFullYear()}
                </p>
              </div>
            </div>

            {/* Phones: tighter icons so the row fits 360-390 px screens without zooming out */}
            {/* Phones: toolbar gets its own full-width row with 44px touch targets */}
            <div className="flex w-full sm:w-auto items-center justify-between sm:justify-end sm:gap-1 [&_button]:size-11">
              <StatusIndicator status={user ? status : "local"} />

              {user ? (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={signOut}
                  title="Sign out"
                aria-label="Sign out"
                >
                  <LogOut className="w-5 h-5" />
                </Button>
              ) : (
                <Link href="/auth/login" aria-label="Sign in to sync">
                  <Button variant="ghost" size="icon" title="Sign in to sync" tabIndex={-1} aria-hidden="true">
                    <LogIn className="w-5 h-5" />
                  </Button>
                </Link>
              )}

              <Button
                variant="ghost"
                size="icon"
                onClick={handleOpenFocusedDay}
                title="Focus on today"
                aria-label="Focus on today"
              >
                <CalendarDays className="w-5 h-5" />
              </Button>

              <Button
                variant="ghost"
                size="icon"
                onClick={() => {
                  setShowNotifications(!showNotifications)
                  if (showNotifications) return
                  setShowWeather(false)
                  setShowStats(false)
                }}
                className={showNotifications ? "bg-secondary" : ""}
                title="Notifications"
                aria-label="Notifications"
              >
                <Bell className="w-5 h-5" />
              </Button>

              <Button
                variant="ghost"
                size="icon"
                onClick={() => {
                  setShowWeather(!showWeather)
                  if (showWeather) return
                  setShowStats(false)
                  setShowNotifications(false)
                }}
                className={showWeather ? "bg-secondary" : ""}
                title="Weather"
                aria-label="Weather"
              >
                <CloudSun className="w-5 h-5" />
              </Button>

              <Button
                variant="ghost"
                size="icon"
                onClick={() => {
                  setShowStats(!showStats)
                  if (showStats) return
                  setShowWeather(false)
                  setShowNotifications(false)
                }}
                className={showStats ? "bg-secondary" : ""}
                title="Stats"
                aria-label="Stats"
              >
                <BarChart3 className="w-5 h-5" />
              </Button>

              <Button
                variant="ghost"
                size="icon"
                onClick={handleOpenJumpToDate}
                className={showJumpToDate ? "bg-secondary" : ""}
                title="Jump to date"
                aria-label="Jump to date"
              >
                <Calendar className="w-5 h-5" />
              </Button>
            </div>
          </div>

          {/* User badge */}
          {user && (
            <div className="flex items-center gap-2 mb-3 px-2 py-1.5 bg-secondary/50 rounded-lg text-sm">
              <User className="w-4 h-4 text-muted-foreground" />
              <span className="text-muted-foreground truncate">{user.email}</span>
            </div>
          )}

          {/* Category Tabs */}
          <div className="mb-3">
            <Button variant="outline" size="sm" className="min-h-11 gap-2" onClick={() => setShowConnectors(true)}><Plug className="size-4" />Connect agents</Button>
          </div>
          <CategoryTabs 
            categories={categories.map(c => ({ id: c.id, name: c.name, color: c.color, icon: c.icon }))} 
            activeCategory={activeCategory.id} 
            onSelect={setCategoryId}
            onAdd={addCategory}
            onUpdate={updateCategory}
            onDelete={deleteCategory}
            isEditable={!!user}
          />
        </div>
      </header>

      <main className="max-w-lg md:max-w-3xl lg:max-w-6xl mx-auto pt-4 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))]">
        {/* Weather Tab */}
        {showWeather && (
          <div className="mb-4 p-4 bg-card rounded-2xl border border-border">
            <WeatherTab
              currentWeekStart={currentWeekStart}
              weatherData={weatherData}
              location={weatherLocation}
              isLoading={isWeatherLoading}
              error={weatherError}
              useRealWeather={useRealWeather}
              onRequestLocation={requestLocation}
              onClearLocation={clearLocation}
              onRefresh={refreshWeather}
            />
          </div>
        )}

        {/* Stats Panel */}
        {showStats && (
          <StatsPanel
            filledDays={stats.filledDays}
            totalTags={stats.totalTags}
            hasGoals={stats.hasGoals}
            wordCount={stats.wordCount}
            categoryColor={activeCategory.color}
          />
        )}

        {/* Notification Settings */}
        {showNotifications && (
          <NotificationSettings onClose={() => setShowNotifications(false)} />
        )}

        {/* Week Navigator */}
        <WeekNavigator
          weekNumber={weekNumber}
          weekStartDate={currentWeekStart}
          weekEndDate={weekEndDate}
          onPrevious={handlePrevWeek}
          onNext={handleNextWeek}
          onToday={handleGoToToday}
          canGoPrev={canGoPrev}
          canGoNext={canGoNext}
        />

        {/* Tag Filter */}
        {allTags.length > 0 && <TagFilter tags={allTags} activeTag={activeTag} onSelectTag={setActiveTag} />}

        {/* Day Cards */}
        {/* Phone: one column. iPad portrait: two. iPad landscape / desktop: three. */}
        <div className="grid gap-3 mt-4 md:grid-cols-2 lg:grid-cols-3">
          {ALL_SLOTS.map((slot, index) => {
            const isGoals = slot.id === "goals"
            const slotDate = isGoals ? undefined : weekDates[index]
            const isToday = slotDate ? isSameDay(slotDate, today) : false
            
            // Get date key for content, checklist and weather
            const dateKey = slotDate 
              ? `${slotDate.getFullYear()}-${String(slotDate.getMonth() + 1).padStart(2, "0")}-${String(slotDate.getDate()).padStart(2, "0")}`
              : ""
            // Use dateKey for day content, slot.id for goals
            const content = isGoals ? (weekData["goals"] ?? "") : (weekData[dateKey] ?? "")
            const tags = extractTags(content)
            const isDimmed = activeTag && !tags.includes(activeTag)
            const dayChecklist = dateKey ? checklists[dateKey] || [] : []
            const dayWeather = dateKey ? weatherData[dateKey] || null : null

            return (
              <div key={slot.id} className={isGoals ? "md:col-span-full" : "min-w-0"}>
              <DayCard
                calendarEvents={events.filter(event => event.date === dateKey)}
                onRemoveEvent={user ? removeCalendarEvent : undefined}
                noteKey={`${dateKey}-${activeCategory.name.toLowerCase()}`}
                noteTime={noteTimes[`${dateKey}-${activeCategory.name.toLowerCase()}`]}
                noteReminders={noteReminders[`${dateKey}-${activeCategory.name.toLowerCase()}`]}
                canScheduleReminders={!!user}
                slot={slot}
                date={slotDate}
                content={content}
                onUpdate={(val) => handleUpdate(isGoals ? "goals" : dateKey, val, slotDate)}
                categoryColor={activeCategory.color}
                isDimmed={!!isDimmed}
                isToday={isToday}
                isGoals={isGoals}
                tags={tags}
                checklist={dayChecklist}
                onChecklistUpdate={(items) => {
                  if (dateKey) {
                    saveChecklist(dateKey, items)
                  }
                }}
                weather={dayWeather}
                reminders={reminders}
                onReminderSet={user ? saveReminder : undefined}
                onReminderRemove={removeReminder}
                notificationsEnabled={notificationsEnabled}
                onDueTimeSet={saveDueTime}
                checklistTags={checklistTags}
                onTagsExtracted={assignTagsToChecklist}
              />
              </div>
            )
          })}
        </div>
      </main>

      {/* Quick Actions FAB */}
      <QuickActions
        onJumpToDate={handleOpenJumpToDate}
        onJumpToToday={() => {
          handleGoToToday()
          setTimeout(() => {
            const dayIndex = today.getDay()
            const dayId = DAYS_OF_WEEK[dayIndex === 0 ? 6 : dayIndex - 1].id
            const todayEl = document.getElementById(`day-${dayId}`)
            todayEl?.scrollIntoView({ behavior: "smooth", block: "center" })
          }, 100)
        }}
        onClearWeek={() => {
          if (confirm("Clear all entries for this week?")) {
            clearWeek()
          }
        }}
      />

      <JumpToDateDialog
        open={showJumpToDate}
        onOpenChange={setShowJumpToDate}
        selectedWeekStart={currentWeekStart}
        today={today}
        minDate={MIN_DATE}
        maxDate={MAX_DATE}
        onSelectDate={handleJumpToDate}
      />

      <ConnectorSettings open={showConnectors} onOpenChange={setShowConnectors} signedIn={!!user} />

      {/* Focused Day View */}
      {focusedDate && (() => {
        // Use date-based key for all content, not slot-based
        const dateKey = `${focusedDate.getFullYear()}-${String(focusedDate.getMonth() + 1).padStart(2, "0")}-${String(focusedDate.getDate()).padStart(2, "0")}`
        const focusedContent = weekData[dateKey] ?? ""
        const focusedChecklist = checklists[dateKey] || []
        const focusedWeather = weatherData[dateKey] || null

        return (
          <FocusedDayView
            noteKey={`${dateKey}-${activeCategory.name.toLowerCase()}`}
            noteReminders={noteReminders[`${dateKey}-${activeCategory.name.toLowerCase()}`]}
            noteTime={noteTimes[`${dateKey}-${activeCategory.name.toLowerCase()}`]}
            canScheduleReminders={!!user}
            calendarEvents={events.filter(event => event.date === dateKey)}
            onRemoveEvent={user ? removeCalendarEvent : undefined}
            date={focusedDate}
            content={focusedContent}
            onUpdate={(val) => saveTask(dateKey, val, focusedDate)}
            categoryColor={activeCategory.color}
            checklist={focusedChecklist}
            onChecklistUpdate={(items) => saveChecklist(dateKey, items)}
            weather={focusedWeather}
            onClose={() => setFocusedDate(null)}
            onPrevDay={handleFocusedDayPrev}
            onNextDay={handleFocusedDayNext}
            canGoPrev={focusedDate > MIN_DATE}
            canGoNext={focusedDate < MAX_DATE}
            reminders={reminders}
            onReminderSet={user ? saveReminder : undefined}
            onReminderRemove={removeReminder}
            notificationsEnabled={notificationsEnabled}
            onDueTimeSet={saveDueTime}
            checklistTags={checklistTags}
            onTagsExtracted={assignTagsToChecklist}
          />
        )
      })()}
    </div>
  )
}
