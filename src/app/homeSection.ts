/**
 * Community pages are opened from Home, so the Home tab stays highlighted
 * on them (every navigation bar always shows the current page).
 */
export const COMMUNITY_PATHS = ['/app/news', '/app/services', '/app/projects', '/app/polls', '/app/suggestions']

export function isHomeSection(pathname: string): boolean {
  const path = pathname.replace(/\/+$/, '')
  return path === '/app' || COMMUNITY_PATHS.some((p) => path === p || path.startsWith(`${p}/`))
}
