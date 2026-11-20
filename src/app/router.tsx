import type { ComponentType } from 'react'
import { createBrowserRouter } from 'react-router'

import { AppLayout } from '@/components/layout/app-layout'
import { AuthLayout } from '@/components/layout/auth-layout'
import { PageFallback } from '@/components/page-fallback'
import { RouteErrorBoundary } from '@/components/route-error-boundary'
import { RedirectIfAuthenticated } from '@/features/auth/redirect-if-authenticated'
import { RequireAuth } from '@/features/auth/require-auth'
import DashboardPage from '@/routes/dashboard-page'
import LoginPage from '@/routes/login-page'
import NotFoundPage from '@/routes/not-found-page'

/** NFR-13: the two entry pages ship in the main bundle; every other page loads on first visit. */
const page = (load: () => Promise<{ default: ComponentType }>) => async () => ({
  Component: (await load()).default,
})

export const router = createBrowserRouter([
  {
    ErrorBoundary: RouteErrorBoundary,
    HydrateFallback: PageFallback,
    children: [
      {
        Component: AuthLayout,
        children: [
          {
            Component: RedirectIfAuthenticated,
            children: [
              { path: '/login', Component: LoginPage },
              { path: '/register', lazy: page(() => import('@/routes/register-page')) },
              {
                path: '/forgot-password',
                lazy: page(() => import('@/routes/forgot-password-page')),
              },
            ],
          },
          // Not guarded: a signed-in user following a reset link should still
          // be able to set a new password.
          { path: '/reset-password', lazy: page(() => import('@/routes/reset-password-page')) },
        ],
      },

      {
        path: '/',
        Component: RequireAuth,
        children: [
          {
            Component: AppLayout,
            children: [
              { index: true, Component: DashboardPage },
              { path: 'tasks', lazy: page(() => import('@/routes/tasks-page')) },
              { path: 'tasks/new', lazy: page(() => import('@/routes/create-task-page')) },
              { path: 'tasks/:taskId/edit', lazy: page(() => import('@/routes/edit-task-page')) },
              { path: 'profile', lazy: page(() => import('@/routes/profile-page')) },
              { path: 'family', lazy: page(() => import('@/routes/family-page')) },
              {
                path: 'family/:memberId',
                lazy: page(() => import('@/routes/member-timeline-page')),
              },
              { path: 'settings', lazy: page(() => import('@/routes/settings-page')) },
              { path: '*', Component: NotFoundPage },
            ],
          },
        ],
      },
    ],
  },
])
