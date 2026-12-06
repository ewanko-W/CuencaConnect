/**
 * Finds the translation keys shown as titles: headings, navigation labels,
 * and button labels (CLAUDE.md: these use Title Case). Used by
 * title-case.test.ts.
 *
 * A key counts when t('key') (or <Trans i18nKey="key">) is in the visible
 * children of an h1-h6, a button, a NavLink, or a Link/a styled as a button,
 * quick action, or community link. Calls inside attributes (aria-label,
 * title, placeholder) do not count. A template key such as
 * t(`categories.${c}`) counts every key under "categories.".
 */
import { parse } from '@babel/parser'

/** Navigation labels built in arrays (sidebars), which the scan cannot see. */
export const NAVIGATION_KEYS = [
  'resident.nav.home',
  'resident.nav.report',
  'resident.nav.myReports',
  'resident.nav.map',
  'resident.nav.alerts',
  'resident.nav.hotlines',
  'resident.nav.profile',
  'admin.nav.command',
  'admin.nav.alerts',
  'admin.nav.keywords',
  'admin.nav.audit',
  'admin.nav.groupEmergency',
  'admin.nav.groupCivic',
  'admin.nav.groupRecords',
  'admin.nav.announcements',
  'admin.nav.services',
  'admin.nav.projects',
  'admin.nav.polls',
  'admin.nav.suggestions',
  'office.nav.inbox',
]

const STYLED_LINK = /\b(button|quick-action|community-link)\b/
const SKIP = new Set(['loc', 'start', 'end', 'extra', 'leadingComments', 'trailingComments', 'innerComments'])

// A minimal view of Babel's AST: only the fields this scan reads.
interface AstNode {
  type: string
  start?: number | null
  end?: number | null
  [field: string]: unknown
}

const isNode = (value: unknown): value is AstNode =>
  typeof value === 'object' && value !== null && typeof (value as AstNode).type === 'string'

function jsxName(name: AstNode): string {
  if (name.type === 'JSXIdentifier') return name.name as string
  if (name.type === 'JSXMemberExpression') return `${jsxName(name.object as AstNode)}.${jsxName(name.property as AstNode)}`
  return ''
}

function attribute(opening: AstNode, attr: string): AstNode | null {
  for (const prop of opening.attributes as AstNode[]) {
    if (prop.type === 'JSXAttribute' && jsxName(prop.name as AstNode) === attr) return (prop.value as AstNode) ?? null
  }
  return null
}

export interface TitleKeys {
  keys: Set<string>
  /** Template keys: every key under these prefixes counts. */
  prefixes: Set<string>
}

export function collectTitleKeys(sources: Record<string, string>): TitleKeys {
  const keys = new Set<string>(NAVIGATION_KEYS)
  const prefixes = new Set<string>()

  for (const [file, text] of Object.entries(sources)) {
    const ast = parse(text, { sourceType: 'module', plugins: ['typescript', 'jsx'], sourceFilename: file }) as unknown as AstNode
    const source = (node: AstNode) => text.slice(node.start ?? 0, node.end ?? 0)

    const isTitleElement = (opening: AstNode): boolean => {
      const name = jsxName(opening.name as AstNode)
      if (/^h[1-6]$/.test(name) || name === 'button' || name === 'NavLink') return true
      const cls = attribute(opening, 'className')
      return (name === 'Link' || name === 'a') && cls !== null && STYLED_LINK.test(source(cls))
    }

    const addKey = (arg: AstNode | undefined) => {
      if (!arg) return
      if (arg.type === 'StringLiteral') keys.add(arg.value as string)
      else if (arg.type === 'TemplateLiteral') {
        const quasis = arg.quasis as AstNode[]
        const head = (quasis[0].value as { cooked: string }).cooked
        if ((arg.expressions as unknown[]).length === 0) keys.add(head)
        else if (head.includes('.')) prefixes.add(head)
      }
    }

    const visitTrans = (opening: AstNode) => {
      const value = attribute(opening, 'i18nKey')
      if (!value) return
      if (value.type === 'StringLiteral') keys.add(value.value as string)
      else if (value.type === 'JSXExpressionContainer') addKey(value.expression as AstNode)
    }

    const visit = (node: AstNode, inTitle: boolean): void => {
      if (node.type === 'JSXElement') {
        const opening = node.openingElement as AstNode
        const title = inTitle || isTitleElement(opening)
        if (title && jsxName(opening.name as AstNode) === 'Trans') visitTrans(opening)
        // Attributes are not visible labels: only the children are scanned.
        for (const child of node.children as AstNode[]) visit(child, title)
        return
      }
      if (inTitle && node.type === 'CallExpression') {
        const callee = node.callee as AstNode
        const name =
          callee.type === 'Identifier'
            ? callee.name
            : callee.type === 'MemberExpression' && isNode(callee.property)
              ? callee.property.name
              : ''
        if (name === 't') addKey((node.arguments as AstNode[])[0])
      }
      for (const [field, value] of Object.entries(node)) {
        if (SKIP.has(field)) continue
        if (Array.isArray(value)) value.forEach((item) => isNode(item) && visit(item, inTitle))
        else if (isNode(value)) visit(value, inTitle)
      }
    }

    visit(ast, false)
  }
  return { keys, prefixes }
}

type Messages = { [key: string]: string | Messages }

/** Every string key in `messages` that is a title, with its value. */
export function titleEntries(messages: Messages, found: TitleKeys): Map<string, string> {
  const entries = new Map<string, string>()
  const walk = (node: Messages, path: string) => {
    for (const [k, v] of Object.entries(node)) {
      const key = path ? `${path}.${k}` : k
      if (typeof v === 'string') {
        const base = key.replace(/_(zero|one|two|few|many|other)$/, '')
        if (found.keys.has(key) || found.keys.has(base) || [...found.prefixes].some((p) => key.startsWith(p))) {
          entries.set(key, v)
        }
      } else {
        walk(v, key)
      }
    }
  }
  walk(messages, '')
  return entries
}
