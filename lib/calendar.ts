export interface CalendarEvent {
  id: string
  title: string
  description: string | null
  date: string
  start_time: string | null
  end_time: string | null
  all_day: boolean | null
}
