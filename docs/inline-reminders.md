# Inline reminders

Write a task such as `YMCA with Bree @3:18pm` and press Enter or leave the field.
The task and its notification save together. Tap the task text to edit it; changing
the `@time` moves the notification, and removing it cancels the reminder.
Tasks display one small bell and time below the text, with no separate clock or
Remind me controls.

In notes/journal, put one reminder on each logical line:

```text
Call Maya @3pm
Pack the gym bag
Take medicine @16:30
```

Notes save after a short pause or when focus leaves the editor. Each timed line
gets its own notification and a 12px status bell in the right gutter. Plain lines
have no reminder controls. The same editor works in the week and focused-day views.
Times use the planner day's date in the device's IANA time zone. Removing a timed
line cancels that alert. Reordering lines preserves delivered status; saving the
note again does not replay a delivered alert. Duplicate identical lines get
separate reminder identities.

Sign-in and enabled device/browser notifications are required to receive alerts.
Past times are not scheduled as new reminders. Existing manual whole-note alerts
continue working and are replaced when inline times are added.

## Deployment

Apply `scripts/016_inline_note_reminders.sql` before deploying. This adds one JSONB
column to notes. It is independent of the agent connector migration in PR #40.
The existing cron endpoint sends per-line web/FCM alerts; native schedule responses
also include journal reminders. Phones with confirmed local alarms are skipped
by FCM to prevent duplicate alerts. Delivery leases allow retries after failures
or worker crashes, and delivery completion merges by reminder identity so edits
and cancellations are preserved.

The planner checks workflow runs unit/integration tests, TypeScript, and the
production build. Embedded PostgreSQL tests cover scheduling, ownership,
native schedule data, task notification creation, cancellation, duplicate
prevention, delivery retries, and edits during delivery.
