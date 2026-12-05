import { useId, useState } from 'react'

import { FormAlert } from '@/components/form-alert'
import type { Profile } from '@/features/profile/api'
import { useUpdateProfile } from '@/features/profile/use-profile'
import { toUserMessage } from '@/lib/errors'

/** F6-02: switching reminders off cancels every reminder that has not gone out yet. */
export function ReminderToggle({ profile }: { profile: Profile }) {
  const update = useUpdateProfile()
  const id = useId()
  const [status, setStatus] = useState('')
  const [error, setError] = useState<string | null>(null)

  const enabled = update.isPending
    ? (update.variables?.notifications_enabled ?? profile.notifications_enabled)
    : profile.notifications_enabled

  async function toggle(next: boolean) {
    setError(null)
    setStatus('')
    try {
      await update.mutateAsync({ notifications_enabled: next })
      setStatus(next ? 'Reminder emails are on.' : 'Reminder emails are off.')
    } catch (cause) {
      setError(toUserMessage(cause))
    }
  }

  return (
    <div className="grid gap-2">
      {error && <FormAlert>{error}</FormAlert>}
      <div className="flex items-start gap-3">
        <input
          id={id}
          type="checkbox"
          checked={enabled}
          disabled={update.isPending}
          aria-describedby={`${id}-hint`}
          onChange={(event) => void toggle(event.target.checked)}
          className="mt-0.5 size-4 accent-primary"
        />
        <div className="grid gap-0.5">
          <label htmlFor={id} className="text-sm font-medium">
            Email me before my tasks start
          </label>
          <p id={`${id}-hint`} className="text-xs text-muted-foreground">
            Turning this off cancels any reminder that has not been sent yet.
          </p>
        </div>
      </div>
      <output aria-live="polite" className="text-sm text-muted-foreground empty:hidden">
        {status}
      </output>
    </div>
  )
}
