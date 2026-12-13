import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { BrandLogo } from './BrandLogo'

const colours = (container: HTMLElement) =>
  [...container.querySelectorAll('[stroke], [fill]')]
    .map((el) => el.getAttribute('stroke') ?? el.getAttribute('fill'))
    .filter((c) => c && c !== 'none')

describe('BrandLogo', () => {
  it('is decorative and uses the brand palette on light backgrounds', () => {
    const { container } = render(<BrandLogo />)
    expect(container.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true')
    expect(colours(container)).toEqual(['#344E41', '#588157', '#A3B18A'])
  })

  it('uses the reversed colours on the dark green bars, with no white disc', () => {
    const { container } = render(<BrandLogo tone="light" />)
    expect(colours(container)).toEqual(['#FFFFFF', '#A3B18A', '#DAD7CD'])
    expect(container.querySelectorAll('circle')).toHaveLength(1) // only the centre dot
  })
})
