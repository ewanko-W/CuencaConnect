import { Check, Copy, Flame, HeartPulse, PhoneCall, Phone, ShieldCheck, Siren, Waves, type LucideIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EMERGENCY_CONTACTS,
  EMERGENCY_CONTACTS_VERIFIED_ON,
  type EmergencyContactRole,
} from '../../lib/directory/emergencyContacts'
import { telHref } from '../../lib/directory/api'

/**
 * Generic icons stand in for the office logos on the poster (no permission
 * to reuse the logos); each office keeps its poster colour.
 */
const ROLE_ICONS: Record<EmergencyContactRole, LucideIcon> = {
  fire: Flame,
  police: ShieldCheck,
  disaster: Waves,
  medical: HeartPulse,
}

const TELL_THEM_STEPS = ['where', 'what', 'hurt'] as const

/**
 * The Hotlines page: the four official Cuenca, Batangas emergency contacts
 * (BFP, PNP, LDRRMO, Medicare), each number a one-tap tel: link with a Copy
 * button, what to say when calling, 911 as the backup, and the source with
 * the date the numbers were last checked. The list is fixed in the app, so
 * the page also works offline.
 */
export function DirectoryPage() {
  const { t, i18n } = useTranslation()
  const [copied, setCopied] = useState<string | null>(null)
  const verifiedOn = new Date(`${EMERGENCY_CONTACTS_VERIFIED_ON}T00:00:00+08:00`).toLocaleDateString(
    i18n.language === 'fil' ? 'fil-PH' : 'en-PH',
    { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Asia/Manila' },
  )

  return (
    <section className="stack hotlines-page">
      <header className="hotlines-hero">
        <span className="hotlines-hero__icon" aria-hidden="true">
          <PhoneCall size={28} />
        </span>
        <div>
          <h1>{t('resident.directory.title')}</h1>
          <p>{t('resident.directory.intro')}</p>
        </div>
      </header>

      <ul className="list emergency-contacts" aria-label={t('resident.directory.listLabel')}>
        {EMERGENCY_CONTACTS.map((contact) => {
          const Icon = ROLE_ICONS[contact.role]
          return (
            <li key={contact.id} className={`card emergency-contact emergency-contact--${contact.role}`}>
              <div className="emergency-contact__header">
                <span className="emergency-contact__icon" aria-hidden="true">
                  <Icon size={24} />
                </span>
                <div>
                  <p className="emergency-contact__title">
                    <strong>{contact.code}</strong>
                    <span className="emergency-contact__role">{t(`resident.directory.roles.${contact.role}`)}</span>
                  </p>
                  <p className="muted small">{contact.name}</p>
                </div>
              </div>
              <ul className="emergency-contact__numbers">
                {contact.numbers.map((number) => (
                  <li key={number} className="emergency-number">
                    <a
                      className="button button--primary emergency-number__call"
                      href={telHref(number)}
                      aria-label={t('resident.directory.callNumber', { name: contact.code, number })}
                    >
                      <Phone size={18} aria-hidden="true" />
                      {number}
                    </a>
                    <CopyNumberButton
                      number={number}
                      label={t('resident.directory.copyLabel', { name: contact.code, number })}
                      copied={copied === number}
                      onCopied={setCopied}
                    />
                  </li>
                ))}
              </ul>
            </li>
          )
        })}
      </ul>

      <p className="visually-hidden" role="status">
        {copied ? t('resident.directory.copiedStatus', { number: copied }) : ''}
      </p>

      <div className="card hotlines-backup">
        <Siren size={22} aria-hidden="true" className="hotlines-backup__icon" />
        <p>{t('resident.directory.backup')}</p>
        <a
          className="button button--small hotlines-backup__call"
          href="tel:911"
          aria-label={t('resident.directory.backupCall')}
        >
          <Phone size={16} aria-hidden="true" />
          911
        </a>
      </div>

      <section className="card stack hotlines-tips" aria-labelledby="hotlines-tips-title">
        <h2 id="hotlines-tips-title">{t('resident.directory.tellThem.title')}</h2>
        <ol className="hotlines-tips__steps">
          {TELL_THEM_STEPS.map((step) => (
            <li key={step}>{t(`resident.directory.tellThem.${step}`)}</li>
          ))}
        </ol>
        <p className="muted small">{t('resident.directory.tellThem.stay')}</p>
      </section>

      <footer className="muted small hotlines-source">
        <p>{t('resident.directory.sourceNote')}</p>
        <p>{t('resident.directory.lastVerified', { date: verifiedOn })}</p>
      </footer>
    </section>
  )
}

function CopyNumberButton({
  number,
  label,
  copied,
  onCopied,
}: {
  number: string
  label: string
  copied: boolean
  onCopied: (number: string | null) => void
}) {
  const { t } = useTranslation()
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  // Without the Clipboard API (old browsers, non-HTTPS) the button is hidden;
  // the number stays visible and selectable.
  if (typeof navigator === 'undefined' || !navigator.clipboard) return null

  async function copy() {
    try {
      await navigator.clipboard.writeText(number)
      onCopied(number)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => onCopied(null), 2500)
    } catch {
      onCopied(null)
    }
  }

  return (
    <button type="button" className="button emergency-number__copy" aria-label={label} onClick={copy}>
      {copied ? <Check size={18} aria-hidden="true" /> : <Copy size={18} aria-hidden="true" />}
      <span className="emergency-number__copy-text">
        {copied ? t('resident.directory.copied') : t('resident.directory.copy')}
      </span>
    </button>
  )
}
