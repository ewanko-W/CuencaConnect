/**
 * Title Case for headings, navigation labels, and button labels (CLAUDE.md),
 * following APA 7th edition:
 *   - capitalize the first word, the first word after a colon, and every
 *     other word except minor words of three letters or fewer
 *     (articles, short conjunctions, and short prepositions);
 *   - capitalize both parts of a hyphenated compound ("Self-Report"), except
 *     minor words inside it ("Farm-to-Market");
 *   - capitalize the particle of a phrasal verb ("Sign In", "Turn On");
 *   - leave words that already contain a capital, a digit, "." or "/"
 *     (ID, PAGASA, 911, Open-Meteo.com, km/h), {{placeholders}}, and <tags>
 *     unchanged;
 *   - leave sentences (text ending in ".", "?" or "!") unchanged.
 * Filipino titles follow the same rule with Filipino function words
 * ("Aking mga Ulat", "Gamitin ang Aking Lokasyon"); the root after an
 * affix hyphen stays lowercase ("I-save", "Mag-ulat").
 */

const MINOR_WORDS: Record<'en' | 'fil', ReadonlySet<string>> = {
  en: new Set([
    'a', 'an', 'the',
    'and', 'as', 'but', 'for', 'if', 'nor', 'or', 'yet',
    'at', 'by', 'in', 'of', 'off', 'on', 'per', 'to', 'up', 'via',
  ]),
  fil: new Set([
    'at', 'ng', 'nang', 'sa', 'ang', 'mga', 'na', 'ay', 'o', 'ni', 'si', 'kay', 'kina', 'sina', 'nina',
    'para', 'bilang', 'kung', 'pero',
  ]),
}

/** Verbs whose particle is part of the verb ("Sign In", "Turn Off"). */
const PHRASAL_VERBS = new Set(['sign', 'log', 'turn', 'set', 'check', 'follow', 'back', 'look', 'pick', 'start', 'opt', 'roll', 'hold'])
const PARTICLES = new Set(['in', 'on', 'off', 'up', 'out'])

const bare = (word: string) => word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').toLowerCase()

export function isSentence(text: string): boolean {
  return /[.?!]["')\]]*\s*$/.test(text.trim())
}

/** One part of a word (between hyphens), with surrounding punctuation kept. */
function casePart(part: string, isFirst: boolean, minor: ReadonlySet<string>): string {
  const match = part.match(/^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/u)
  if (!match) return part
  const [, before, core, after] = match
  if (!core || /[\p{Lu}\p{N}./]/u.test(core)) return part
  if (!isFirst && minor.has(core.toLowerCase())) return part
  return before + core.charAt(0).toUpperCase() + core.slice(1) + after
}

export function titleCase(text: string, lang: 'en' | 'fil' = 'en'): string {
  if (isSentence(text)) return text
  const minor = MINOR_WORDS[lang]
  let first = true
  let previous = ''
  // Keep {{placeholders}}, <tags>, and spaces as separate, untouched tokens.
  return text
    .split(/(\{\{[^}]*\}\}|<[^>]*>|\s+)/)
    .map((token) => {
      if (!token || /^\s+$/.test(token) || token.startsWith('{{') || token.startsWith('<')) return token
      // Web addresses and units (open-meteo.com, km/h) stay as written.
      const particle = PHRASAL_VERBS.has(previous) && PARTICLES.has(bare(token))
      const cased = /[\p{L}\p{N}][./][\p{L}\p{N}]/u.test(token)
        ? token
        : token
            .split('-')
            .map((part, i) =>
              // Filipino affixes: only the first part is capitalized (I-save).
              i > 0 && lang === 'fil' ? part : casePart(part, (first || particle) && i === 0, minor),
            )
            .join('-')
      if (/\p{L}|\p{N}/u.test(token)) {
        first = /[:–—]$/.test(token)
        previous = bare(token)
      }
      return cased
    })
    .join('')
}
