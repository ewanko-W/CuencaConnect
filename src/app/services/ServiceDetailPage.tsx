import { ArrowLeft, CircleCheck, Clock, Phone } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router-dom'
import { fetchService, formatFee } from '../../lib/civic/services'
import type { CharterOffice } from '../../lib/civic/types'
import { telHref } from '../../lib/directory/api'
import { useAsyncData } from '../../lib/useAsyncData'

/** Office hours, contact numbers, and hotline, each number one tap to call. */
export function OfficeContact({ office }: { office: CharterOffice }) {
  const { t } = useTranslation()
  const numbers = [...new Set([...(office.hotline ? [office.hotline] : []), ...office.contact_numbers])]
  return (
    <section className="card stack" aria-labelledby="office-contact-title">
      <h2 id="office-contact-title">{t('resident.services.officeContact')}</h2>
      <p>
        <strong>{office.name}</strong>
      </p>
      <div>
        <h3 className="small">{t('resident.services.hours')}</h3>
        <p>{office.office_hours ?? t('resident.services.noHours')}</p>
      </div>
      {numbers.length > 0 && (
        <div>
          <h3 className="small">{t('resident.services.contactNumbers')}</h3>
          <ul className="button-row">
            {numbers.map((n) => (
              <li key={n}>
                <a className="button button--small" href={telHref(n)} aria-label={t('resident.services.call', { number: n })}>
                  <Phone size={16} aria-hidden="true" />
                  {n}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

export function ServiceDetailPage() {
  const { t } = useTranslation()
  const { id = '' } = useParams()
  const { data, error, loading, reload } = useAsyncData(() => fetchService(id), [id])
  const fee = formatFee(data?.fee_amount ?? null)

  return (
    <section className="stack">
      <Link to="/app/services" className="back-link with-icon">
        <ArrowLeft size={18} aria-hidden="true" />
        {t('resident.services.back')}
      </Link>
      {loading && !data && <p role="status">{t('resident.services.loading')}</p>}
      {error && (
        <div className="alert alert--error" role="alert">
          <p>{error}</p>
          <button type="button" className="button button--small" onClick={reload}>
            {t('common.tryAgain')}
          </button>
        </div>
      )}
      {!loading && !error && !data && <p className="card">{t('resident.services.notFound')}</p>}
      {data && (
        <>
          <header className="stack-tight">
            <h1>{data.name}</h1>
            <p className="muted">{data.office.name}</p>
          </header>
          <div className="card stack">
            <p>{data.description}</p>
            <dl className="service-facts">
              {data.who_may_avail && (
                <>
                  <dt>{t('resident.services.whoMayAvail')}</dt>
                  <dd>{data.who_may_avail}</dd>
                </>
              )}
              {fee && (
                <>
                  <dt>{t('resident.services.fee')}</dt>
                  <dd>
                    {fee}
                    {data.fee_note && <span className="muted small"> ({data.fee_note})</span>}
                  </dd>
                </>
              )}
              {data.processing_time && (
                <>
                  <dt>{t('resident.services.processingTime')}</dt>
                  <dd className="with-icon">
                    <Clock size={16} aria-hidden="true" />
                    {data.processing_time}
                  </dd>
                </>
              )}
            </dl>
            <p className="muted small">{t('resident.services.feeDisplayOnly')}</p>
          </div>

          <section className="card stack" aria-labelledby="requirements-title">
            <h2 id="requirements-title">{t('resident.services.requirements')}</h2>
            {data.requirements.length === 0 ? (
              <p className="muted">{t('resident.services.noRequirements')}</p>
            ) : (
              <ul className="checklist" aria-label={t('resident.services.requirementsLabel')}>
                {data.requirements.map((r, index) => (
                  <li key={index} className="with-icon checklist__item">
                    <CircleCheck size={18} aria-hidden="true" />
                    <span>
                      {r.requirement}
                      {r.where_to_secure && (
                        <span className="muted small checklist__note">
                          {t('resident.services.whereToSecure', { place: r.where_to_secure })}
                        </span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card stack" aria-labelledby="steps-title">
            <h2 id="steps-title">{t('resident.services.steps')}</h2>
            {data.steps.length === 0 ? (
              <p className="muted">{t('resident.services.noSteps')}</p>
            ) : (
              <ol className="service-steps">
                {data.steps.map((s, index) => (
                  <li key={index} className="service-steps__step">
                    <strong>{s.client_step}</strong>
                    {s.office_action && <span className="small">{t('resident.services.officeAction', { action: s.office_action })}</span>}
                    <span className="muted small service-meta">
                      {s.step_fee !== null && <span>{t('resident.services.stepFee', { fee: formatFee(s.step_fee) })}</span>}
                      {s.duration && <span>{t('resident.services.duration', { duration: s.duration })}</span>}
                      {s.responsible_unit && <span>{t('resident.services.responsible', { unit: s.responsible_unit })}</span>}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </section>

          <OfficeContact office={data.office} />
        </>
      )}
    </section>
  )
}
