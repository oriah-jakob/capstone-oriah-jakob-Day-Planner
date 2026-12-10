import { z } from 'zod'

// Zod otherwise probes `new Function`, which the CSP blocks and reports. Imported first, before any schema exists.
z.config({ jitless: true })
