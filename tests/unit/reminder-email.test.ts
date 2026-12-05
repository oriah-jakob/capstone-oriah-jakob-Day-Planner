import {
  formatReminderDate,
  formatReminderTime,
  reminderEmail,
  type Reminder,
} from '../../supabase/functions/_shared/reminder-email.ts'

const reminder: Reminder = {
  first_name: 'Ori',
  title: 'Gym',
  note: null,
  task_date: '2026-11-13',
  start_time: '17:30:00',
  end_time: '18:45:00',
}

describe('formatReminderDate', () => {
  it('spells out the weekday, month, day and year', () => {
    expect(formatReminderDate('2026-11-13')).toBe('Friday, November 13, 2026')
  })

  it('keeps the calendar day on a daylight saving change', () => {
    expect(formatReminderDate('2027-03-14')).toBe('Sunday, March 14, 2027')
  })
})

describe('formatReminderTime', () => {
  it.each([
    ['00:00:00', '12:00 AM'],
    ['09:05:00', '9:05 AM'],
    ['12:00:00', '12:00 PM'],
    ['23:59', '11:59 PM'],
  ])('formats %s as %s', (time, expected) => {
    expect(formatReminderTime(time)).toBe(expected)
  })
})

describe('reminderEmail (FR-20.2)', () => {
  it('includes the title, date, start time and end time', () => {
    const email = reminderEmail(reminder)

    expect(email.subject).toBe('Reminder: Gym at 5:30 PM')
    for (const part of [email.text, email.html]) {
      expect(part).toContain('Gym')
      expect(part).toContain('Friday, November 13, 2026')
      expect(part).toContain('5:30 PM to 6:45 PM')
    }
  })

  it('includes the note when there is one (FR-20.3)', () => {
    const email = reminderEmail({ ...reminder, note: 'Bring Ch 5' })

    expect(email.text).toContain('Note: Bring Ch 5')
    expect(email.html).toContain('Bring Ch 5')
  })

  it('leaves the note out when there is none', () => {
    const email = reminderEmail(reminder)

    expect(email.text).not.toContain('Note:')
    expect(email.html).not.toContain('>Note<')
  })

  it('escapes user text in the HTML version', () => {
    const email = reminderEmail({
      ...reminder,
      title: '<script>alert(1)</script>',
      note: 'Tom & "Jerry"',
    })

    expect(email.html).not.toContain('<script>')
    expect(email.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(email.html).toContain('Tom &amp; &quot;Jerry&quot;')
  })

  it('keeps the subject on one line', () => {
    const email = reminderEmail({ ...reminder, title: 'Pack\nfor\ttrip' })

    expect(email.subject).toBe('Reminder: Pack for trip at 5:30 PM')
  })

  it('links to the app only when a URL is given', () => {
    expect(reminderEmail(reminder).text).not.toContain('Open Remmi')
    expect(reminderEmail(reminder, 'https://remmi-gamma.vercel.app').html).toContain(
      'href="https://remmi-gamma.vercel.app"',
    )
  })
})
