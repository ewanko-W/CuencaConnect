import { Star } from 'lucide-react'
import { useId, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'

/**
 * One rating from 1 to 5 stars. The stars are radio buttons (arrow keys move
 * between them) with a text label each; the choice is saved with the button,
 * so moving through the stars with the keyboard does not save every step.
 */
export function StarRating({
  value,
  busy,
  onRate,
}: {
  /** The resident's saved rating, or null. */
  value: number | null
  busy: boolean
  onRate: (rating: number) => void
}) {
  const { t } = useTranslation()
  const name = useId()
  const [choice, setChoice] = useState<number | null>(value)
  const shown = choice ?? 0

  function submit(event: FormEvent) {
    event.preventDefault()
    if (choice !== null) onRate(choice)
  }

  return (
    <form className="stack-tight" onSubmit={submit}>
      <fieldset className="star-rating" disabled={busy}>
        <legend>{t('resident.projects.starsLegend')}</legend>
        <span className="star-rating__stars">
          {[1, 2, 3, 4, 5].map((n) => (
            <label key={n} className={`star-rating__star${n <= shown ? ' is-on' : ''}`}>
              <input
                type="radio"
                name={name}
                value={n}
                className="visually-hidden"
                checked={choice === n}
                onChange={() => setChoice(n)}
              />
              <Star size={32} aria-hidden="true" />
              <span className="visually-hidden">{t('resident.projects.star', { count: n })}</span>
            </label>
          ))}
        </span>
      </fieldset>
      <p className="small" aria-live="polite">
        {value !== null ? t('resident.projects.yourRating', { rating: value }) : t('resident.projects.notRatedYet')}
      </p>
      <button type="submit" className="button button--primary" disabled={busy || choice === null || choice === value}>
        {busy ? t('resident.projects.saving') : t('resident.projects.saveRating')}
      </button>
    </form>
  )
}
