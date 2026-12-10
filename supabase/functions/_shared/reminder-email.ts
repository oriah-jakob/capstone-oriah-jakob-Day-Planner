export type Reminder = {
  first_name: string
  title: string
  note: string | null
  task_date: string
  start_time: string
  end_time: string
}

export type Email = { subject: string; text: string; html: string }

/** "2026-11-13" to "Friday, November 13, 2026"; UTC so the server's zone cannot shift the day. */
export function formatReminderDate(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number) as [number, number, number]
  return new Intl.DateTimeFormat('en-CA', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, day)))
}

/** "17:30:00" to "5:30 PM", matching the timeline. */
export function formatReminderTime(time: string): string {
  const [hours = 0, minutes = 0] = time.split(':').map(Number)
  return `${hours % 12 || 12}:${String(minutes).padStart(2, '0')} ${hours < 12 ? 'AM' : 'PM'}`
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

/** FR-20.2 and FR-20.3: title, date, start and end time, plus the note when there is one. */
export function reminderEmail(reminder: Reminder, appUrl?: string): Email {
  const title = reminder.title.replace(/\s+/g, ' ').trim()
  const date = formatReminderDate(reminder.task_date)
  const start = formatReminderTime(reminder.start_time)
  const end = formatReminderTime(reminder.end_time)
  const note = reminder.note?.trim() || null

  const text = [
    `Hi ${reminder.first_name},`,
    '',
    'This is a reminder about a task on your timeline.',
    '',
    title,
    date,
    `${start} to ${end}`,
    ...(note ? ['', `Note: ${note}`] : []),
    '',
    appUrl ? `Open Remmi: ${appUrl}` : null,
    'You can change the lead time or turn reminders off under Settings.',
  ]
    .filter((line) => line !== null)
    .join('\n')

  const html = `<!doctype html>
<html lang="en">
  <body style="font-family: Arial, sans-serif; color: #1f2937; line-height: 1.5">
    <p>Hi ${escapeHtml(reminder.first_name)},</p>
    <p>This is a reminder about a task on your timeline.</p>
    <table role="presentation" style="border-collapse: collapse">
      <tr><th align="left" style="padding: 2px 16px 2px 0">Task</th><td>${escapeHtml(title)}</td></tr>
      <tr><th align="left" style="padding: 2px 16px 2px 0">Date</th><td>${escapeHtml(date)}</td></tr>
      <tr><th align="left" style="padding: 2px 16px 2px 0">Time</th><td>${start} to ${end}</td></tr>${
        note
          ? `\n      <tr><th align="left" style="padding: 2px 16px 2px 0">Note</th><td>${escapeHtml(note)}</td></tr>`
          : ''
      }
    </table>${appUrl ? `\n    <p><a href="${escapeHtml(appUrl)}">Open Remmi</a></p>` : ''}
    <p style="color: #6b7280; font-size: 13px">
      You can change the lead time or turn reminders off under Settings.
    </p>
  </body>
</html>`

  return { subject: `Reminder: ${title} at ${start}`, text, html }
}
