import { reminderEmail, type Email, type Reminder } from '../_shared/reminder-email.ts'

type DueReminder = Reminder & { id: string; claimed_at: string; email: string }

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? ''
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const SENDER_SECRET = Deno.env.get('REMINDER_SENDER_SECRET') ?? ''
const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY')
const MAILPIT_URL = Deno.env.get('MAILPIT_URL')
const EMAIL_FROM = Deno.env.get('EMAIL_FROM') ?? 'Remmi <onboarding@resend.dev>'
const APP_URL = Deno.env.get('APP_URL')

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function sameSecret(given: string, expected: string): boolean {
  const a = new TextEncoder().encode(given)
  const b = new TextEncoder().encode(expected)
  let diff = a.length ^ b.length
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0)
  return diff === 0
}

async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: {
      apikey: SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(args),
  })
  if (!response.ok) throw new Error(`${name} responded ${response.status}`)
  return (response.status === 204 ? undefined : await response.json()) as T
}

async function deliver(to: string, email: Email): Promise<void> {
  if (RESEND_API_KEY) {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: EMAIL_FROM, to: [to], ...email }),
    })
    if (!response.ok) throw new Error(`Resend responded ${response.status}`)
    return
  }

  // Local development and CI: the Supabase stack's Mailpit inbox.
  if (MAILPIT_URL) {
    const response = await fetch(`${MAILPIT_URL}/api/v1/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        From: { Email: 'reminders@remmi.local', Name: 'Remmi' },
        To: [{ Email: to }],
        Subject: email.subject,
        Text: email.text,
        HTML: email.html,
      }),
    })
    if (!response.ok) throw new Error(`Mailpit responded ${response.status}`)
    return
  }

  throw new Error('No email transport is configured')
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405)

  const token = request.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') ?? ''
  if (!SENDER_SECRET || !sameSecret(token, SENDER_SECRET)) {
    return json({ error: 'Not authorised.' }, 401)
  }

  const due = await rpc<DueReminder[]>('claim_due_reminders', { p_limit: 50 })
  let sent = 0

  for (const reminder of due) {
    let error: string | null = null
    try {
      await deliver(reminder.email, reminderEmail(reminder, APP_URL))
      sent++
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Unknown delivery error'
      console.error(`reminder ${reminder.id} failed: ${error}`)
    }
    await rpc('finish_reminder', {
      p_id: reminder.id,
      p_claimed_at: reminder.claimed_at,
      p_error: error,
    })
  }

  return json({ claimed: due.length, sent, failed: due.length - sent })
})
