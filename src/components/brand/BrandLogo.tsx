/**
 * The CuencaConnect logo (same drawing as public/logo.svg), drawn inline so
 * it needs no extra request and works offline. It is decorative: it always
 * sits next to the visible text "CuencaConnect", so it is hidden from
 * assistive technology. On dark bars, `badge` puts it on a white circle so
 * the green marks stay visible.
 */
export function BrandLogo({ size = 28, badge = false }: { size?: number; badge?: boolean }) {
  return (
    <svg
      className={badge ? 'brand-logo brand-logo--badge' : 'brand-logo'}
      width={size}
      height={size}
      viewBox={badge ? '0 0 1024 1024' : '181 181 662 662'}
      aria-hidden="true"
      focusable="false"
    >
      {badge && <circle cx="512" cy="512" r="512" fill="#ffffff" />}
      <g fill="none" strokeLinecap="round">
        <path d="M733.15 328.85A259 259 0 1 0 733.15 695.15" stroke="#344E41" strokeWidth="76" />
        <path d="M448.96 399.79A151 151 0 1 1 448.96 624.21" stroke="#588157" strokeWidth="63" />
      </g>
      <circle cx="550" cy="512" r="41" fill="#A3B18A" />
    </svg>
  )
}
