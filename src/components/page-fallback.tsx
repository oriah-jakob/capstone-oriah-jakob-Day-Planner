/** Shown while a page's code loads on its first visit. */
export function PageFallback() {
  return (
    <output aria-live="polite" className="grid min-h-dvh place-items-center">
      <span className="text-sm text-muted-foreground">Loading…</span>
    </output>
  )
}
