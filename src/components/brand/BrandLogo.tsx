/**
 * The CuencaConnect logo (same drawing as public/logo.svg), drawn inline so
 * it needs no extra request and works offline. It is decorative: it always
 * sits next to the visible text "CuencaConnect", so it is hidden from
 * assistive technology.
 *
 * - tone "color" (default): the full-colour logo for light backgrounds
 *   (Pine outer C, Fern inner C, Sage dot).
 * - tone "light": the reversed logo for the dark green bars (white outer C,
 *   Sage inner C, Cream dot), drawn straight on the bar.
 */
const TONES = {
  color: { outer: '#344E41', inner: '#588157', dot: '#A3B18A' },
  light: { outer: '#FFFFFF', inner: '#A3B18A', dot: '#DAD7CD' },
} as const

export type BrandLogoTone = keyof typeof TONES

export function BrandLogo({ size = 28, tone = 'color' }: { size?: number; tone?: BrandLogoTone }) {
  const colours = TONES[tone]
  return (
    <svg
      className={`brand-logo brand-logo--${tone}`}
      width={size}
      height={size}
      viewBox="181 181 662 662"
      aria-hidden="true"
      focusable="false"
    >
      <g fill="none" strokeLinecap="round">
        <path d="M733.15 328.85A259 259 0 1 0 733.15 695.15" stroke={colours.outer} strokeWidth="76" />
        <path d="M448.96 399.79A151 151 0 1 1 448.96 624.21" stroke={colours.inner} strokeWidth="63" />
      </g>
      <circle cx="550" cy="512" r="41" fill={colours.dot} />
    </svg>
  )
}
