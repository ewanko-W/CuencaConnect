/**
 * Finds the ids that appear for the first time after a live (Realtime)
 * update. The first list seen is the baseline: what was already there when
 * the page opened is never counted. Ids seen in any earlier list (for
 * example under other filters) are never counted again.
 */
export class NewIdTracker {
  private known = new Set<string>()
  private ready = false

  observe(ids: readonly string[], live: boolean): string[] {
    const fresh = this.ready && live ? ids.filter((id) => !this.known.has(id)) : []
    for (const id of ids) this.known.add(id)
    this.ready = true
    return [...new Set(fresh)]
  }
}

/** Runs after the browser has drawn the current screen. */
export function afterPaint(fn: () => void): void {
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => fn())
  else setTimeout(fn, 0)
}
