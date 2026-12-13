import { describe, expect, it } from 'vitest'
import { validateReply, validateSuggestion } from './suggestions'

describe('suggestion and reply validation', () => {
  it('needs a topic and 10 to 2,000 characters', () => {
    expect(validateSuggestion('', 'Please fix the road near the school.')).toBe('Choose a topic.')
    expect(validateSuggestion('infrastructure', '  Too short ')).toBe('Write your suggestion in 10 to 2,000 characters.')
    expect(validateSuggestion('infrastructure', 'x'.repeat(2001))).toMatch(/10 to 2,000/)
    expect(validateSuggestion('infrastructure', 'Please fix the road near the school.')).toBeNull()
  })

  it('requires a reply before a suggestion is marked answered', () => {
    expect(validateReply('answered', '  ')).toBe('Write a reply before marking the suggestion as answered.')
    expect(validateReply('under_review', '')).toBeNull()
    expect(validateReply('answered', 'Thank you; we will act on it.')).toBeNull()
    expect(validateReply('received', 'x'.repeat(2001))).toMatch(/2,000/)
  })
})
