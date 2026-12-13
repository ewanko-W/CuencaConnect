import { describe, expect, it } from 'vitest'

// netlify.toml (Netlify) and public/_headers (Cloudflare Pages) must send
// the same security and cache headers on every host.
const files = import.meta.glob(
  ['../../netlify.toml', '../../wrangler.jsonc', '../../public/_headers', '../../public/_redirects', '../../public/404.html', '../../404.html'],
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>
const read = (path: string): string => {
  const text = files[`../../${path}`]
  if (text === undefined) throw new Error(`${path} is missing`)
  return text
}
const exists = (path: string): boolean => `../../${path}` in files

type HeaderRules = Record<string, Record<string, string>>

function netlifyHeaders(): HeaderRules {
  const rules: HeaderRules = {}
  const blocks = read('netlify.toml').split('[[headers]]').slice(1)
  for (const block of blocks) {
    const path = /for\s*=\s*"([^"]+)"/.exec(block)?.[1]
    if (!path) continue
    const values: Record<string, string> = {}
    const body = block.split('[headers.values]')[1].split(/^\[/m)[0]
    for (const line of body.split('\n')) {
      const match = /^\s*([A-Za-z-]+)\s*=\s*"(.*)"\s*$/.exec(line)
      if (match) values[match[1]] = match[2]
    }
    rules[path] = values
  }
  return rules
}

function cloudflareHeaders(): HeaderRules {
  const rules: HeaderRules = {}
  let current: Record<string, string> | null = null
  for (const line of read('public/_headers').split('\n')) {
    if (line.trim() === '' || line.trimStart().startsWith('#')) continue
    if (!/^\s/.test(line)) {
      current = rules[line.trim()] = {}
      continue
    }
    const index = line.indexOf(':')
    if (current && index > 0) current[line.slice(0, index).trim()] = line.slice(index + 1).trim()
  }
  return rules
}

describe('deployment configuration', () => {
  it('public/_headers sets exactly the headers of netlify.toml', () => {
    const netlify = netlifyHeaders()
    expect(Object.keys(netlify).sort()).toEqual(['/*', '/assets/*', '/manifest.webmanifest', '/service-worker.js'])
    expect(cloudflareHeaders()).toEqual(netlify)
  })

  it('keeps the required headers', () => {
    const all = cloudflareHeaders()
    expect(Object.keys(all['/*']).sort()).toEqual([
      'Content-Security-Policy',
      'Permissions-Policy',
      'Referrer-Policy',
      'Strict-Transport-Security',
      'X-Content-Type-Options',
      'X-Frame-Options',
    ])
    expect(all['/service-worker.js']['Cache-Control']).toBe('no-cache')
    expect(all['/manifest.webmanifest']['Cache-Control']).toBe('no-cache')
    expect(all['/assets/*']['Cache-Control']).toBe('public, max-age=31536000, immutable')
  })

  it('serves index.html for every route on both hosts', () => {
    // Netlify: an explicit rewrite.
    expect(read('netlify.toml')).toMatch(
      /\[\[redirects\]\]\s*from = "\/\*"\s*to = "\/index\.html"\s*status = 200/,
    )
    // Cloudflare Pages: single-page-app mode applies only when the build has
    // no top-level 404.html, and a "/* /index.html" rule would be a loop.
    expect(exists('public/404.html')).toBe(false)
    expect(exists('404.html')).toBe(false)
    expect(exists('public/_redirects')).toBe(false)
  })

  it('configures the Cloudflare Worker as static assets with the single-page-app fallback', () => {
    const json = read('wrangler.jsonc').replace(/^\s*\/\/.*$/gm, '')
    const config = JSON.parse(json) as {
      main?: string
      assets?: { directory?: string; not_found_handling?: string }
      vars?: unknown
    }
    expect(config.main).toBeUndefined()
    expect(config.assets?.directory).toBe('./dist')
    expect(config.assets?.not_found_handling).toBe('single-page-application')
    // Build variables are set in the dashboard, never committed here.
    expect(config.vars).toBeUndefined()
  })
})
