import { describe, expect, it } from 'vitest'
// @ts-expect-error: plain ESM build script without type declarations
import { checkProject } from '../../scripts/check-i18n.mjs'
// @ts-expect-error: plain ESM build script without type declarations
import { expectedReview, flatten, renderReview } from '../../scripts/i18n-review.mjs'
import en from './locales/en.json'
import fil from './locales/fil.json'

// Vitest runs from the project root.
const ROOT = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
const enEntries = new Map<string, string>(flatten(en))
const filEntries = new Map<string, string>(flatten(fil))

const placeholders = (text: string) => [...text.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]).sort()
const tags = (text: string) => [...text.matchAll(/<\/?(\w+)>/g)].map((m) => m[0]).sort()

describe('translation files', () => {
  it('have exactly the same keys in English and Filipino', () => {
    expect([...filEntries.keys()].sort()).toEqual([...enEntries.keys()].sort())
  })

  it('have no empty strings', () => {
    const empty = [...enEntries, ...filEntries].filter(([, text]) => text.trim() === '').map(([key]) => key)
    expect(empty).toEqual([])
  })

  it('use the same {{placeholders}} and formatting tags in both languages', () => {
    const mismatched = [...enEntries].filter(([key, english]) => {
      const filipino = filEntries.get(key) ?? ''
      return (
        placeholders(english).join() !== placeholders(filipino).join() || tags(english).join() !== tags(filipino).join()
      )
    })
    expect(mismatched.map(([key]) => key)).toEqual([])
  })
})

describe('check:i18n', () => {
  it('finds no hardcoded UI text in components', () => {
    expect(checkProject(ROOT)).toEqual([])
  })
})

describe('docs/translation-review.md', () => {
  it('is up to date with the translation files (run npm run i18n:review)', () => {
    const { previous, next } = expectedReview(ROOT)
    expect(previous).toBe(next)
  })

  it('keeps the Reviewed marks when the document has Windows (CRLF) line endings', () => {
    const lf = renderReview({ a: 'Hello' }, { a: 'Kumusta' }).replace('| Kumusta |  |', '| Kumusta | yes |')
    const crlf = lf.replace(/\n/g, '\r\n')
    expect(renderReview({ a: 'Hello' }, { a: 'Kumusta' }, crlf)).toContain('| `a` | Hello | Kumusta | yes |')
  })
})
