import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { BrandLogo } from './BrandLogo'

describe('BrandLogo', () => {
  it('is decorative and uses the brand palette', () => {
    const { container } = render(<BrandLogo />)
    const svg = container.querySelector('svg')!
    expect(svg.getAttribute('aria-hidden')).toBe('true')
    const colours = [...container.querySelectorAll('[stroke], [fill]')]
      .map((el) => el.getAttribute('stroke') ?? el.getAttribute('fill'))
      .filter((c) => c && c !== 'none')
    expect(colours).toEqual(['#344E41', '#588157', '#A3B18A'])
  })

  it('adds a white circle behind the logo on dark bars', () => {
    const { container } = render(<BrandLogo badge />)
    expect(container.querySelector('circle[fill="#ffffff"]')).not.toBeNull()
  })
})
