import { describe, expect, it } from 'vitest'
import i18n from '../../i18n'
import {
  emptyService,
  formatFee,
  moveItem,
  parseContactNumbers,
  saveServiceArgs,
  validateOfficeContact,
  validateService,
} from './services'

describe('fees (display only)', () => {
  it('shows "Free" for zero and pesos otherwise', async () => {
    expect(formatFee(0)).toBe('Free')
    expect(formatFee(1500)).toMatch(/1,500\.00/)
    expect(formatFee(1500)).toMatch(/₱|PHP/)
    expect(formatFee(null)).toBe('')
    await i18n.changeLanguage('fil')
    expect(formatFee(0)).toBe('Libre')
  })
})

describe('office contact details', () => {
  it('splits numbers typed one per line or with commas', () => {
    expect(parseContactNumbers('(043) 000-0001\n 0900 000 0001, ,')).toEqual(['(043) 000-0001', '0900 000 0001'])
  })

  it('accepts valid hours and numbers', () => {
    expect(validateOfficeContact('Monday to Friday, 8 AM to 5 PM', ['(043) 000-0001', '+63 900 000 0001'])).toBeNull()
    expect(validateOfficeContact('', [])).toBeNull()
  })

  it('rejects letters, too many numbers, and very short hours', () => {
    expect(validateOfficeContact('', ['call me'])).toMatch(/digits/)
    expect(validateOfficeContact('', ['1111', '2222', '3333', '4444', '5555', '6666'])).toMatch(/at most 5/)
    expect(validateOfficeContact('8a', [])).toMatch(/3 to 200/)
  })
})

describe('service form', () => {
  const valid = {
    ...emptyService(2),
    name: 'Fire safety inspection',
    description: 'Inspection before the business permit.',
    feeAmount: '150.50',
    requirements: [{ requirement: 'Barangay clearance', whereToSecure: '' }],
    steps: [{ clientStep: 'Submit the requirements', officeAction: '', stepFee: '', duration: '', responsibleUnit: '' }],
  }

  it('accepts a complete service', () => {
    expect(validateService(valid)).toBeNull()
  })

  it.each([
    [{ name: 'X' }, /name needs 3 to 150/],
    [{ description: 'Too short' }, /10 to 2,000/],
    [{ feeAmount: '1,500' }, /amounts in pesos/],
    [{ sortOrder: '-1' }, /whole number/],
    [{ requirements: [{ requirement: ' ', whereToSecure: '' }] }, /Every requirement/],
    [{ steps: [{ clientStep: '', officeAction: '', stepFee: '', duration: '', responsibleUnit: '' }] }, /Every step/],
  ])('rejects %o', (change, message) => {
    expect(validateService({ ...valid, ...change })).toMatch(message)
  })

  it('sends trimmed values in the order shown', () => {
    const args = saveServiceArgs({
      ...valid,
      name: '  Fire safety inspection ',
      requirements: [
        { requirement: ' First ', whereToSecure: ' Barangay hall ' },
        { requirement: 'Second', whereToSecure: '' },
      ],
    })
    expect(args.p_service).toMatchObject({ id: '', office_id: '2', name: 'Fire safety inspection', fee_amount: '150.50' })
    expect(args.p_requirements).toEqual([
      { requirement: 'First', where_to_secure: 'Barangay hall' },
      { requirement: 'Second', where_to_secure: '' },
    ])
  })

  it('moves an item up or down, and ignores moves past the ends', () => {
    expect(moveItem(['a', 'b', 'c'], 2, -1)).toEqual(['a', 'c', 'b'])
    expect(moveItem(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c'])
    expect(moveItem(['a', 'b'], 0, -1)).toEqual(['a', 'b'])
  })
})
