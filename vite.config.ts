import { readFileSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'

import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

import { apiRoutes } from './plugins/api-routes.ts'

type VercelConfig = { headers: { source: string; headers: { key: string; value: string }[] }[] }

const vercel = JSON.parse(
  readFileSync(new URL('./vercel.json', import.meta.url), 'utf8'),
) as VercelConfig

// Preview sends the production headers so the smoke specs check the same thing locally.
const productionHeaders = Object.fromEntries(
  (vercel.headers.find((rule) => rule.source === '/(.*)')?.headers ?? []).map(({ key, value }) => [
    key,
    value,
  ]),
)

/** The local Supabase stack is plain http on its own port, which the production CSP does not allow. */
function previewHeaders(supabaseUrl: string | undefined) {
  const csp = productionHeaders['Content-Security-Policy']
  if (!csp || !supabaseUrl?.startsWith('http:')) return productionHeaders
  return {
    ...productionHeaders,
    'Content-Security-Policy': csp.replace(
      'connect-src ',
      `connect-src ${new URL(supabaseUrl).origin} `,
    ),
  }
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), apiRoutes()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: 5173,
  },
  preview: {
    port: 4173,
    headers: previewHeaders(loadEnv(mode, process.cwd(), 'VITE_').VITE_SUPABASE_URL),
  },
}))
