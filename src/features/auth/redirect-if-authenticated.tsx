import { Navigate, Outlet } from 'react-router'

import { useAuth } from '@/features/auth/use-auth'

/** Keeps signed-in users off the sign-in and registration pages. */
export function RedirectIfAuthenticated() {
  const { status } = useAuth()

  if (status === 'authenticated') return <Navigate to="/" replace />

  // The form holds its space, hidden, while the session check runs, so nothing jumps when it shows.
  const checking = status === 'loading'
  return (
    <div inert={checking} className={checking ? 'invisible' : undefined}>
      <Outlet />
    </div>
  )
}
