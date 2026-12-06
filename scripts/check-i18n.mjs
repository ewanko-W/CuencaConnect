#!/usr/bin/env node
// Heuristic check for UI text that bypasses the translation files.
// Flags literal JSX text and literal aria-label, placeholder, title, and alt
// props in src/**/*.tsx (tests excluded). Run: npm run check:i18n
// It is a safety net, not a parser: review its findings, and add genuine
// non-translatable strings (brand names, codes) to ALLOWED below.
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Text that is the same in every language. */
export const ALLOWED = new Set(['CuencaConnect', 'EN', 'FIL', '911', 'GPS', 'OpenStreetMap'])

const PROP_RE = /\b(aria-label|placeholder|title|alt)="([^"]*)"/g
// Text between a closing ">" of a JSX tag and the next "<" or "{".
const JSX_TEXT_RE = /(?<![=-])>([^<>{}]+?)(?=[<{])/g

function isTranslatableText(raw) {
  const text = raw.replace(/\s+/g, ' ').trim()
  if (!/\p{L}/u.test(text)) return false // punctuation, numbers, separators
  if (ALLOWED.has(text)) return false
  // Code rather than JSX text: operators, statements, or type syntax.
  if (/[;=()`'"&|?]|\b(return|const|let|import|export|function)\b/.test(text)) return false
  if (/^[,.:]/.test(text)) return false // object literal after a self-closing element
  return true
}

export function findHardcodedText(source) {
  const findings = []
  const lineOf = (index) => source.slice(0, index).split('\n').length
  for (const m of source.matchAll(PROP_RE)) {
    if (m[2].trim() && /\p{L}/u.test(m[2]) && !ALLOWED.has(m[2].trim())) {
      findings.push({ line: lineOf(m.index), text: `${m[1]}="${m[2]}"` })
    }
  }
  for (const m of source.matchAll(JSX_TEXT_RE)) {
    if (isTranslatableText(m[1])) findings.push({ line: lineOf(m.index), text: m[1].replace(/\s+/g, ' ').trim() })
  }
  return findings
}

function sourceFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === 'test' ? [] : sourceFiles(path)
    return /\.tsx$/.test(entry.name) && !/\.test\.tsx$/.test(entry.name) ? [path] : []
  })
}

export function checkProject(root) {
  return sourceFiles(join(root, 'src')).flatMap((file) =>
    findHardcodedText(readFileSync(file, 'utf8')).map((f) => `${relative(root, file)}:${f.line}: ${f.text}`),
  )
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const root = join(fileURLToPath(import.meta.url), '..', '..')
  const problems = checkProject(root)
  if (problems.length) {
    console.error('Hardcoded UI text found. Move it to src/i18n/locales/en.json and fil.json:\n')
    for (const p of problems) console.error(`  ${p}`)
    process.exit(1)
  }
  console.log('check:i18n: no hardcoded UI text found.')
}
