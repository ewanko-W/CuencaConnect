import { describe, expect, it } from 'vitest'
import { isSentence, titleCase } from './titleCase'

describe('titleCase (APA 7)', () => {
  it.each([
    ['My participation', 'My Participation'],
    ['News and announcements', 'News and Announcements'],
    ['Reports in my barangays', 'Reports in My Barangays'],
    ['Report an incident', 'Report an Incident'],
    ['Next 3 days', 'Next 3 Days'],
    ['Weather in Cuenca', 'Weather in Cuenca'],
    ["Today's high and low", "Today's High and Low"],
    ["Citizen's Charter", "Citizen's Charter"],
    ['Send to offices', 'Send to Offices'],
    ['Rate this project', 'Rate This Project'],
    ['What is new', 'What Is New'],
    ['Office hours and contact numbers', 'Office Hours and Contact Numbers'],
    ['Timeline (as the resident sees it)', 'Timeline (as the Resident Sees It)'],
    ['Photo (optional)', 'Photo (Optional)'],
    ['Critical, open ({{count}})', 'Critical, Open ({{count}})'],
    ['Waiting to send ({{count}})', 'Waiting to Send ({{count}})'],
    ['Privacy notice (version {{version}})', 'Privacy Notice (Version {{version}})'],
    ['Self-report form', 'Self-Report Form'],
    ['Farm-to-market road', 'Farm-to-Market Road'],
    ['Step 1: choose a category', 'Step 1: Choose a Category'],
    ['The latest news', 'The Latest News'],
    ['Resident sign in', 'Resident Sign In'],
    ['Turn on notifications', 'Turn On Notifications'],
    ['Results so far', 'Results So Far'],
    ['Offices working on it', 'Offices Working on It'],
  ])('%s -> %s', (input, expected) => {
    expect(titleCase(input)).toBe(expected)
  })

  it('keeps acronyms, numbers, units, links, placeholders, and tags', () => {
    expect(titleCase('Upload your ID')).toBe('Upload Your ID')
    expect(titleCase('View PAGASA advisories')).toBe('View PAGASA Advisories')
    expect(titleCase('Call 911')).toBe('Call 911')
    expect(titleCase('Wind in km/h')).toBe('Wind in km/h')
    expect(titleCase('Data by <siteLink>open-meteo.com</siteLink>')).toBe('Data by <siteLink>open-meteo.com</siteLink>')
    expect(titleCase('{{count}} unsent reports')).toBe('{{count}} Unsent Reports')
  })

  it('leaves sentences unchanged', () => {
    expect(isSentence('No open reports in your barangays.')).toBe(true)
    expect(isSentence('Where is it?')).toBe(true)
    expect(titleCase('No open reports in your barangays.')).toBe('No open reports in your barangays.')
    expect(titleCase('Loading…')).toBe('Loading…')
  })

  it('is idempotent', () => {
    for (const text of ['My Participation', 'Reports in My Barangays', 'Farm-to-Market Road', 'Resident Sign In']) {
      expect(titleCase(titleCase(text))).toBe(text)
    }
  })

  it('applies Filipino function words and affixes', () => {
    expect(titleCase('Aking mga ulat', 'fil')).toBe('Aking mga Ulat')
    expect(titleCase('Mga balita at anunsiyo', 'fil')).toBe('Mga Balita at Anunsiyo')
    expect(titleCase('Panahon sa Cuenca', 'fil')).toBe('Panahon sa Cuenca')
    expect(titleCase('Gamitin ang aking lokasyon', 'fil')).toBe('Gamitin ang Aking Lokasyon')
    expect(titleCase('Susunod na 3 araw', 'fil')).toBe('Susunod na 3 Araw')
    expect(titleCase('Ang aking pakikilahok', 'fil')).toBe('Ang Aking Pakikilahok')
    expect(titleCase('I-save ang rating', 'fil')).toBe('I-save ang Rating')
    expect(titleCase('mag-ulat ng insidente', 'fil')).toBe('Mag-ulat ng Insidente')
    expect(titleCase('Kailangan ng beripikadong account para makaboto', 'fil')).toBe(
      'Kailangan ng Beripikadong Account para Makaboto',
    )
    expect(titleCase('I-save bilang draft', 'fil')).toBe('I-save bilang Draft')
  })
})
